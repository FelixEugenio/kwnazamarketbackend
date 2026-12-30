import type { Db, Tx } from "../../infrastructure/prisma";
import { r2 } from "../../shared/money";
import type { MovimentoCaixaModelo, NovoMovCaixa, SessaoCaixaModelo } from "./cash.model";

/** Acesso a dados da caixa (sessões e movimentos). */
export class CashRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): CashRepository {
    return new CashRepository(tx);
  }

  sessaoAberta(storeId: string): Promise<SessaoCaixaModelo | null> {
    return this.db.cashSession.findFirst({ where: { storeId, status: "ABERTA" } });
  }

  /** `openKey = storeId` + @unique: a base de dados impede duas caixas abertas na mesma loja, mesmo com pedidos simultâneos. */
  criarSessao(d: { companyId: string; storeId: string; userId: string; fundo: string }): Promise<SessaoCaixaModelo> {
    return this.db.cashSession.create({ data: { companyId: d.companyId, storeId: d.storeId, userId: d.userId, openingFloat: r2(d.fundo).toString(), openKey: d.storeId } });
  }

  fecharSessao(id: string, d: { contado: string; esperado: string; diferenca: string; obs: string }): Promise<SessaoCaixaModelo> {
    return this.db.cashSession.update({
      where: { id },
      data: { status: "FECHADA", openKey: null, closedAt: new Date(), counted: d.contado, expected: d.esperado, difference: d.diferenca, closeNote: d.obs },
    });
  }

  listarSessoes(companyId: string, storeId: string, limite = 60): Promise<SessaoCaixaModelo[]> {
    return this.db.cashSession.findMany({ where: { companyId, storeId }, orderBy: { openedAt: "desc" }, take: limite });
  }

  obterSessao(companyId: string, id: string): Promise<SessaoCaixaModelo | null> {
    return this.db.cashSession.findFirst({ where: { id, companyId } });
  }

  async criarMovimento(m: NovoMovCaixa): Promise<void> {
    await this.db.cashMovement.create({
      data: { companyId: m.companyId, storeId: m.storeId, sessionId: m.sessionId, type: m.type, method: m.method, amount: r2(m.amount).toString(), description: m.description, userId: m.userId, saleId: m.saleId, expenseId: m.expenseId },
    });
  }

  listarMovimentos(sessionId: string): Promise<MovimentoCaixaModelo[]> {
    return this.db.cashMovement.findMany({ where: { sessionId }, orderBy: { occurredAt: "asc" } });
  }

  /** Valores dos movimentos em DINHEIRO de uma sessão (base do numerário esperado). */
  async valoresEmDinheiro(sessionId: string): Promise<{ amount: MovimentoCaixaModelo["amount"] }[]> {
    return this.db.cashMovement.findMany({ where: { sessionId, method: "DINHEIRO" }, select: { amount: true } });
  }
}
