import type { Db } from "../../infrastructure/prisma";
import type { NovoRefreshTokenModelo, RefreshTokenComUtilizador, RefreshTokenModelo, UtilizadorAuthModelo } from "./auth.model";

/** Acesso a dados de autenticação: utilizadores (credenciais/bloqueio) e refresh tokens. */
export class AuthRepository {
  constructor(private readonly db: Db) {}

  obterUtilizadorPorEmail(email: string): Promise<UtilizadorAuthModelo | null> {
    return this.db.user.findUnique({ where: { email } });
  }

  obterUtilizador(id: string): Promise<UtilizadorAuthModelo | null> {
    return this.db.user.findUnique({ where: { id } });
  }

  obterUtilizadorOuFalhar(id: string): Promise<UtilizadorAuthModelo> {
    return this.db.user.findUniqueOrThrow({ where: { id } });
  }

  async registarFalhaLogin(id: string, falhas: number, bloqueadoAte: Date | null): Promise<void> {
    await this.db.user.update({ where: { id }, data: { failedLogins: falhas, lockedUntil: bloqueadoAte } });
  }

  async registarLoginSucesso(id: string): Promise<void> {
    await this.db.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  }

  async definirPasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.db.user.update({ where: { id }, data: { passwordHash } });
  }

  // ---------------------------------------------------------------- Refresh tokens
  criarRefreshToken(d: NovoRefreshTokenModelo): Promise<RefreshTokenModelo> {
    return this.db.refreshToken.create({ data: d });
  }

  obterRefreshPorHash(tokenHash: string): Promise<RefreshTokenComUtilizador | null> {
    return this.db.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
  }

  async revogarESubstituir(id: string, substituidoPor: string): Promise<void> {
    await this.db.refreshToken.update({ where: { id }, data: { revokedAt: new Date(), replacedById: substituidoPor } });
  }

  async marcarSubstituto(id: string, substituidoPor: string): Promise<void> {
    await this.db.refreshToken.update({ where: { id }, data: { replacedById: substituidoPor } });
  }

  /** Reivindicação atómica: devolve true só para UM pedido concorrente. */
  async reivindicarRefresh(id: string): Promise<boolean> {
    const r = await this.db.refreshToken.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    return r.count === 1;
  }

  async revogarFamilia(familyId: string): Promise<void> {
    await this.db.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revogarTodosDoUtilizador(userId: string): Promise<void> {
    await this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
