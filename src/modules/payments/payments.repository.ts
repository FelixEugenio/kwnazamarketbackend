import type { Db, Tx } from "../../infrastructure/prisma";
import type { CobrancaModelo, NovaCobrancaModelo } from "./payments.model";

/** Acesso a dados das cobranças (QR/Referência). As transições de estado são sempre condicionais (atómicas). */
export class PaymentsRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): PaymentsRepository {
    return new PaymentsRepository(tx);
  }

  criar(d: NovaCobrancaModelo): Promise<CobrancaModelo> {
    return this.db.paymentCharge.create({ data: d });
  }

  obter(companyId: string, id: string): Promise<CobrancaModelo | null> {
    return this.db.paymentCharge.findFirst({ where: { id, companyId } });
  }

  obterOuFalhar(id: string): Promise<CobrancaModelo> {
    return this.db.paymentCharge.findUniqueOrThrow({ where: { id } });
  }

  obterPorIdDoFornecedor(providerChargeId: string): Promise<CobrancaModelo | null> {
    return this.db.paymentCharge.findUnique({ where: { providerChargeId } });
  }

  marcarExpirada(id: string): Promise<CobrancaModelo> {
    return this.db.paymentCharge.update({ where: { id }, data: { status: "EXPIRADO" } });
  }

  /** PENDENTE → FALHADO. Devolve true só se esta chamada fez a transição. */
  async falharSePendente(id: string): Promise<boolean> {
    const r = await this.db.paymentCharge.updateMany({ where: { id, status: "PENDENTE" }, data: { status: "FALHADO" } });
    return r.count === 1;
  }

  /** PENDENTE (e dentro do prazo) → CONFIRMADO. Webhooks duplicados não duplicam efeitos. */
  async confirmarSePendente(id: string, companyId: string): Promise<boolean> {
    const r = await this.db.paymentCharge.updateMany({ where: { id, companyId, status: "PENDENTE", expiresAt: { gt: new Date() } }, data: { status: "CONFIRMADO", confirmedAt: new Date() } });
    return r.count === 1;
  }
}
