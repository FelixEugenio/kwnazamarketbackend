import { erros } from "./errors";

// Máquina de estados mínima: define as transições VÁLIDAS e rejeita todas as outras.
export class MaquinaEstados<E extends string> {
  constructor(private readonly nome: string, private readonly transicoes: Readonly<Record<E, readonly E[]>>) {}

  pode(de: E, para: E): boolean {
    return this.transicoes[de]?.includes(para) ?? false;
  }

  garantir(de: E, para: E): void {
    if (!this.pode(de, para)) throw erros.regraNegocio(`Transição inválida em ${this.nome}: ${de} → ${para}.`);
  }
}

export const maquinaDocumento = new MaquinaEstados<"PAGA" | "PENDENTE" | "ANULADA">("documento", {
  PENDENTE: ["PAGA", "ANULADA"],
  PAGA: ["ANULADA"],
  ANULADA: [],
});

export const maquinaCompra = new MaquinaEstados<"RASCUNHO" | "PENDENTE" | "RECEBIDA">("compra", {
  RASCUNHO: ["PENDENTE", "RECEBIDA"],
  PENDENTE: ["RECEBIDA"],
  RECEBIDA: [],
});

export type EstadoEntregaT = "PENDING" | "PROCESSING" | "SENT" | "DELIVERED" | "FAILED" | "CANCELLED";
export const maquinaEntrega = new MaquinaEstados<EstadoEntregaT>("entrega de notificação", {
  PENDING: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SENT", "DELIVERED", "FAILED", "PENDING", "CANCELLED"], // PENDING = reagendada para nova tentativa
  SENT: ["DELIVERED", "FAILED"],
  DELIVERED: [],
  FAILED: ["PENDING"], // reprocessamento administrativo
  CANCELLED: [],
});
