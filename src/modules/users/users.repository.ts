import type { Papel } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import type { AlteracaoUtilizadorModelo, NovoUtilizadorModelo, PermissaoPapelModelo, UtilizadorModelo } from "./users.model";

/** Acesso a dados de utilizadores e permissões por papel. */
export class UsersRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): UsersRepository {
    return new UsersRepository(tx);
  }

  listar(companyId: string): Promise<UtilizadorModelo[]> {
    return this.db.user.findMany({ where: { companyId }, orderBy: { name: "asc" } });
  }

  /** O email é único em toda a plataforma (não apenas por empresa). */
  obterPorEmail(email: string): Promise<UtilizadorModelo | null> {
    return this.db.user.findUnique({ where: { email } });
  }

  obter(companyId: string, id: string): Promise<UtilizadorModelo | null> {
    return this.db.user.findFirst({ where: { id, companyId } });
  }

  criar(d: NovoUtilizadorModelo): Promise<UtilizadorModelo> {
    return this.db.user.create({ data: d });
  }

  atualizar(id: string, d: AlteracaoUtilizadorModelo): Promise<UtilizadorModelo> {
    return this.db.user.update({ where: { id }, data: d });
  }

  contarAdministradoresAtivos(companyId: string, excetoId: string): Promise<number> {
    return this.db.user.count({ where: { companyId, role: "administrador", active: true, id: { not: excetoId } } });
  }

  async redefinirPassword(id: string, passwordHash: string): Promise<void> {
    await this.db.user.update({ where: { id }, data: { passwordHash, failedLogins: 0, lockedUntil: null } });
  }

  async revogarSessoes(userId: string): Promise<void> {
    await this.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async nomeDaEmpresa(companyId: string): Promise<string> {
    return (await this.db.company.findUnique({ where: { id: companyId }, select: { name: true } }))?.name ?? "";
  }

  // ---------------------------------------------------------------- Permissões por papel
  listarPermissoes(companyId: string): Promise<PermissaoPapelModelo[]> {
    return this.db.rolePermission.findMany({ where: { companyId } });
  }

  async substituirPermissoes(companyId: string, papel: Papel, permissoes: string[]): Promise<void> {
    await this.db.rolePermission.deleteMany({ where: { companyId, role: papel } });
    if (permissoes.length) await this.db.rolePermission.createMany({ data: permissoes.map((permission) => ({ companyId, role: papel, permission })) });
  }

  async semearPermissoes(companyId: string, pares: { role: Papel; permission: string }[]): Promise<void> {
    await this.db.rolePermission.createMany({ data: pares.map((p) => ({ companyId, ...p })), skipDuplicates: true });
  }
}
