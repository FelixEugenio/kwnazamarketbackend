import type { PrismaClient } from "@prisma/client";
import crypto from "node:crypto";
import { env } from "../../config/env";
import { UnauthorizedException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { formatarDataHoraAO } from "../../shared/labels";
import { assinarAcesso, gerarRefreshToken, hashRefresh, hashSegredo, verificarSegredo } from "../../shared/security";
import { auditar } from "../audit/audit.service";
import { publico, type Origem, type ParSessao, type UtilizadorPublico } from "./auth.dto";
import { AuthRepository } from "./auth.repository";

// Compatibilidade: estes tipos/funções vivem agora em auth.dto.ts.
export { publico } from "./auth.dto";
export type { ParSessao, UtilizadorPublico } from "./auth.dto";

// Hash "falso" para gastar tempo igual quando o email não existe (evita enumeração por tempo de resposta).
let hashFalso: Promise<string> | null = null;
const obterHashFalso = () => (hashFalso ??= hashSegredo("palavra-passe-inexistente"));

export class AuthService {
  constructor(private readonly db: PrismaClient, private readonly repo: AuthRepository = new AuthRepository(db)) {}

  async login(email: string, password: string, o: Origem): Promise<{ sessao: ParSessao; utilizador: UtilizadorPublico }> {
    const e = env();
    const user = await this.repo.obterUtilizadorPorEmail(email.toLowerCase());
    const msg = "Email ou palavra-passe incorretos.";
    if (!user) {
      await verificarSegredo(await obterHashFalso(), password);
      throw new UnauthorizedException(msg);
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedException("Conta temporariamente bloqueada por tentativas falhadas. Tente mais tarde.");
    }
    const ok = await verificarSegredo(user.passwordHash, password);
    if (!ok || !user.active) {
      if (!ok) {
        const falhas = user.failedLogins + 1;
        const bloquear = falhas >= e.LOGIN_MAX_FAILURES;
        await this.repo.registarFalhaLogin(user.id, bloquear ? 0 : falhas, bloquear ? new Date(Date.now() + e.LOGIN_LOCK_MINUTES * 60_000) : null);
        await auditar(this.db, { companyId: user.companyId, userId: user.id, correlationId: o.correlationId, ip: o.ip }, { acao: "auth.login_falhou", entidade: "User", entidadeId: user.id });
        if (bloquear) {
          // Avisa o próprio utilizador (e fica registado): pode ser alguém a tentar adivinhar a palavra-passe.
          await publicarEvento(this.db, { companyId: user.companyId, tipo: "auth.account_locked", payload: { userId: user.id, minutos: e.LOGIN_LOCK_MINUTES }, dedupeKey: `auth.account_locked:${user.id}:${Math.floor(Date.now() / 60_000)}` });
        }
      }
      throw new UnauthorizedException(msg);
    }
    await this.repo.registarLoginSucesso(user.id);
    const sessao = await this.criarSessao(user.id, user.companyId, user.storeId, crypto.randomUUID(), o);
    await auditar(this.db, { companyId: user.companyId, userId: user.id, correlationId: o.correlationId, ip: o.ip }, { acao: "auth.login", entidade: "User", entidadeId: user.id });
    return { sessao, utilizador: publico(user) };
  }

  /** Perfil do utilizador autenticado (GET /auth/me). */
  async perfil(userId: string): Promise<UtilizadorPublico> {
    return publico(await this.repo.obterUtilizadorOuFalhar(userId));
  }

  private async criarSessao(userId: string, companyId: string, storeId: string, familyId: string, o: Origem, substituiId?: string): Promise<ParSessao> {
    const e = env();
    const { token, hash } = gerarRefreshToken();
    const expira = new Date(Date.now() + e.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const novo = await this.repo.criarRefreshToken({ userId, familyId, tokenHash: hash, expiresAt: expira, userAgent: o.userAgent?.slice(0, 250), ip: o.ip });
    if (substituiId) await this.repo.revogarESubstituir(substituiId, novo.id);
    return { accessToken: assinarAcesso({ sub: userId, cid: companyId, sid: storeId, fam: familyId }), refreshToken: token, expiraEm: expira.toISOString() };
  }

  /**
   * Rotação do refresh token. Cada token só pode ser usado UMA vez.
   * Se um token já usado/revogado reaparecer, assume-se roubo: revoga-se a família inteira.
   */
  async renovar(refreshToken: string, o: Origem): Promise<ParSessao> {
    const atual = await this.repo.obterRefreshPorHash(hashRefresh(refreshToken));
    if (!atual) throw new UnauthorizedException("Sessão inválida.");
    if (atual.revokedAt) {
      await this.repo.revogarFamilia(atual.familyId);
      await auditar(this.db, { companyId: atual.user.companyId, userId: atual.userId, correlationId: o.correlationId, ip: o.ip }, { acao: "auth.reutilizacao_refresh", entidade: "User", entidadeId: atual.userId });
      throw new UnauthorizedException("Sessão inválida. Inicie sessão novamente.");
    }
    if (atual.expiresAt < new Date() || !atual.user.active) throw new UnauthorizedException("Sessão expirada.");
    // Reivindicação atómica: só um pedido concorrente consegue revogar este token.
    if (!(await this.repo.reivindicarRefresh(atual.id))) throw new UnauthorizedException("Sessão inválida.");
    const { token, hash } = gerarRefreshToken();
    const expira = new Date(Date.now() + env().REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const novo = await this.repo.criarRefreshToken({ userId: atual.userId, familyId: atual.familyId, tokenHash: hash, expiresAt: expira, userAgent: o.userAgent?.slice(0, 250), ip: o.ip });
    await this.repo.marcarSubstituto(atual.id, novo.id);
    return {
      accessToken: assinarAcesso({ sub: atual.userId, cid: atual.user.companyId, sid: atual.user.storeId, fam: atual.familyId }),
      refreshToken: token,
      expiraEm: expira.toISOString(),
    };
  }

  async terminar(familyId: string): Promise<void> {
    await this.repo.revogarFamilia(familyId);
  }

  async terminarTodas(userId: string): Promise<void> {
    await this.repo.revogarTodosDoUtilizador(userId);
  }

  async alterarPalavraPasse(userId: string, atual: string, nova: string, o: Origem): Promise<void> {
    const user = await this.repo.obterUtilizador(userId);
    if (!user || !(await verificarSegredo(user.passwordHash, atual))) throw new UnauthorizedException("Palavra-passe atual incorreta.");
    await this.repo.definirPasswordHash(userId, await hashSegredo(nova));
    await this.terminarTodas(userId); // obriga a novo login em todos os dispositivos
    await auditar(this.db, { companyId: user.companyId, userId, correlationId: o.correlationId, ip: o.ip }, { acao: "auth.palavra_passe_alterada", entidade: "User", entidadeId: userId });
    await publicarEvento(this.db, { companyId: user.companyId, tipo: "auth.password_changed", payload: { userId, quando: formatarDataHoraAO(new Date()) } });
  }
}
