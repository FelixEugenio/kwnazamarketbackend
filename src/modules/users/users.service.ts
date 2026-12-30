import type { Papel, PrismaClient } from "@prisma/client";
import { BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao } from "../../infrastructure/prisma";
import { limparCachePermissoes } from "../../middlewares/auth";
import { formatarDataHoraAO, PERMISSOES, PERMISSOES_PREDEFINIDAS } from "../../shared/labels";
import { hashSegredo } from "../../shared/security";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { utilizadorApi, type AtualizarUtilizadorDto, type CriarUtilizadorDto, type UtilizadorResposta } from "./users.dto";
import { UsersRepository } from "./users.repository";

export class UsersService {
  constructor(private readonly db: PrismaClient, private readonly repo: UsersRepository = new UsersRepository(db)) {}

  async listar(ctx: Contexto): Promise<UtilizadorResposta[]> {
    return (await this.repo.listar(ctx.companyId)).map(utilizadorApi);
  }

  async criar(ctx: Contexto, d: CriarUtilizadorDto): Promise<UtilizadorResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      if (await repo.obterPorEmail(d.email.toLowerCase())) throw new ConflictException("Já existe um utilizador com este email.");
      const u = await repo.criar({
        companyId: ctx.companyId, storeId: ctx.storeId, name: d.nome, email: d.email.toLowerCase(), phone: d.telefone?.replace(/\s/g, ""), role: d.papel,
        passwordHash: await hashSegredo(d.password),
      });
      await auditar(tx, ctx, { acao: "user.criado", entidade: "User", entidadeId: u.id, depois: { nome: u.name, email: u.email, papel: u.role } });
      // Email de boas-vindas (transacional). Nunca inclui a palavra-passe.
      await publicarEvento(tx, {
        companyId: ctx.companyId, tipo: "user.invited", dedupeKey: `user.invited:${u.id}`,
        payload: { userId: u.id, nome: u.name, email: u.email, papel: u.role, empresa: await repo.nomeDaEmpresa(ctx.companyId) },
      });
      return utilizadorApi(u);
    });
  }

  async atualizar(ctx: Contexto, id: string, d: AtualizarUtilizadorDto): Promise<UtilizadorResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      const antes = await repo.obter(ctx.companyId, id);
      if (!antes) throw new NotFoundException("Utilizador não encontrado.");
      // Proteção: nunca ficar sem administradores ativos.
      if ((d.papel && d.papel !== "administrador" && antes.role === "administrador") || (d.ativo === false && antes.role === "administrador")) {
        if ((await repo.contarAdministradoresAtivos(ctx.companyId, id)) === 0) throw new BusinessRuleException("Tem de existir pelo menos um administrador ativo.");
      }
      const u = await repo.atualizar(id, { name: d.nome, phone: d.telefone === undefined ? undefined : d.telefone?.replace(/\s/g, "") ?? null, role: d.papel, active: d.ativo });
      if (d.ativo === false) await repo.revogarSessoes(id);
      await auditar(tx, ctx, { acao: "user.atualizado", entidade: "User", entidadeId: id, antes: { papel: antes.role, ativo: antes.active }, depois: { papel: u.role, ativo: u.active } });
      return utilizadorApi(u);
    });
  }

  async redefinirPassword(ctx: Contexto, id: string, nova: string): Promise<void> {
    if (!(await this.repo.obter(ctx.companyId, id))) throw new NotFoundException("Utilizador não encontrado.");
    await emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      await repo.redefinirPassword(id, await hashSegredo(nova));
      await repo.revogarSessoes(id);
      await auditar(tx, ctx, { acao: "user.password_redefinida", entidade: "User", entidadeId: id });
      await publicarEvento(tx, { companyId: ctx.companyId, tipo: "auth.password_changed", payload: { userId: id, quando: formatarDataHoraAO(new Date()) } });
    });
  }

  async permissoes(ctx: Contexto): Promise<Record<string, string[]>> {
    const linhas = await this.repo.listarPermissoes(ctx.companyId);
    const res: Record<string, string[]> = { administrador: [...PERMISSOES], gerente: [], operador: [], stock: [] };
    for (const l of linhas) if (l.role !== "administrador") res[l.role]!.push(l.permission);
    return res;
  }

  async definirPermissoes(ctx: Contexto, papel: Papel, permissoes: string[]): Promise<void> {
    if (papel === "administrador") throw new BusinessRuleException("As permissões do administrador não podem ser alteradas.");
    const validas = permissoes.filter((p) => (PERMISSOES as readonly string[]).includes(p));
    await emTransacao(this.db, async (tx) => {
      await this.repo.withTx(tx).substituirPermissoes(ctx.companyId, papel, validas);
      await auditar(tx, ctx, { acao: "permissoes.alteradas", entidade: "RolePermission", entidadeId: papel, depois: { permissoes: validas } });
    });
    limparCachePermissoes();
  }

  /** Cria as permissões predefinidas de uma empresa nova. */
  static async semear(db: PrismaClient, companyId: string): Promise<void> {
    const pares = (Object.entries(PERMISSOES_PREDEFINIDAS) as [Papel, string[]][])
      .filter(([papel]) => papel !== "administrador")
      .flatMap(([role, ps]) => ps.map((permission) => ({ role, permission })));
    await new UsersRepository(db).semearPermissoes(companyId, pares);
  }
}
