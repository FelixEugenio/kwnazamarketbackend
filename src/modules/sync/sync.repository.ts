import type { Customer, EstadoSync, Prisma, Product, User } from "@prisma/client";
import type { Db } from "../../infrastructure/prisma";
import type { NotificacaoDoUtilizador, NovaOperacaoModelo, NovoClienteOfflineModelo, OperacaoPersistida, ProdutoParaPull } from "./sync.model";

/** Acesso a dados da sincronização: registo de operações (idempotência) e leitura incremental para o pull. */
export class SyncRepository {
  constructor(private readonly db: Db) {}

  // ---------------------------------------------------------------- Operações (idempotência)
  obterOperacao(companyId: string, deviceId: string, opId: string): Promise<OperacaoPersistida | null> {
    return this.db.syncOperation.findUnique({ where: { companyId_deviceId_opId: { companyId, deviceId, opId } } });
  }

  obterOperacaoOuFalhar(companyId: string, deviceId: string, opId: string): Promise<OperacaoPersistida> {
    return this.db.syncOperation.findUniqueOrThrow({ where: { companyId_deviceId_opId: { companyId, deviceId, opId } } });
  }

  async criarOperacao(d: NovaOperacaoModelo): Promise<void> {
    await this.db.syncOperation.create({ data: d });
  }

  obterConflito(companyId: string, id: string): Promise<OperacaoPersistida | null> {
    return this.db.syncOperation.findFirst({ where: { id, companyId, status: "CONFLITO" } });
  }

  listarConflitos(companyId: string, limite = 200): Promise<OperacaoPersistida[]> {
    return this.db.syncOperation.findMany({ where: { companyId, status: "CONFLITO" }, orderBy: { serverTime: "asc" }, take: limite });
  }

  contarConflitos(companyId: string): Promise<number> {
    return this.db.syncOperation.count({ where: { companyId, status: "CONFLITO" } });
  }

  async atualizarEstadoOperacao(id: string, status: EstadoSync, result?: Prisma.InputJsonValue): Promise<void> {
    await this.db.syncOperation.update({ where: { id }, data: { status, ...(result === undefined ? {} : { result }) } });
  }

  async contagemPorEstado(companyId: string, storeId: string, desde: Date, deviceId?: string): Promise<{ status: EstadoSync; _count: number }[]> {
    const l = await this.db.syncOperation.groupBy({ by: ["status"], where: { companyId, storeId, serverTime: { gte: desde }, ...(deviceId ? { deviceId } : {}) }, _count: true });
    return l.map((g) => ({ status: g.status, _count: g._count }));
  }

  async ultimaOperacaoDoDispositivo(companyId: string, deviceId: string): Promise<Date | null> {
    return (await this.db.syncOperation.findFirst({ where: { companyId, deviceId }, orderBy: { serverTime: "desc" }, select: { serverTime: true } }))?.serverTime ?? null;
  }

  // ---------------------------------------------------------------- Apoio às operações
  obterUtilizadorAtivo(companyId: string, id: string): Promise<User | null> {
    return this.db.user.findFirst({ where: { id, companyId, active: true } });
  }

  obterProdutoOuFalhar(companyId: string, id: string): Promise<Product> {
    return this.db.product.findFirstOrThrow({ where: { id, companyId } });
  }

  obterClientePorId(id: string): Promise<Customer | null> {
    return this.db.customer.findUnique({ where: { id } });
  }

  criarClienteOffline(d: NovoClienteOfflineModelo): Promise<Customer> {
    return this.db.customer.create({ data: d });
  }

  async produtosDaVenda(saleId: string): Promise<string[]> {
    return (await this.db.saleLine.findMany({ where: { saleId }, select: { productId: true } })).map((l) => l.productId);
  }

  async produtosComStockNegativo(storeId: string, productIds: string[]): Promise<string[]> {
    return (await this.db.stockLevel.findMany({ where: { storeId, productId: { in: productIds }, qtyStore: { lt: 0 } }, select: { productId: true } })).map((n) => n.productId);
  }

  // ---------------------------------------------------------------- Pull incremental
  produtosAlterados(companyId: string, storeId: string, desde: Date, limite: number): Promise<ProdutoParaPull[]> {
    return this.db.product.findMany({ where: { companyId, updatedAt: { gte: desde } }, include: { barcodes: true, taxRate: true, levels: { where: { storeId } } }, orderBy: { updatedAt: "asc" }, take: limite });
  }

  clientesAlterados(companyId: string, desde: Date, limite: number): Promise<Customer[]> {
    return this.db.customer.findMany({ where: { companyId, updatedAt: { gte: desde } }, orderBy: { updatedAt: "asc" }, take: limite });
  }

  notificacoesAlteradas(companyId: string, userId: string, desde: Date, limite: number): Promise<NotificacaoDoUtilizador[]> {
    return this.db.notificationRecipient.findMany({ where: { userId, updatedAt: { gte: desde }, notification: { companyId } }, include: { notification: true }, orderBy: { updatedAt: "asc" }, take: limite });
  }
}
