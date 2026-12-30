import { env } from "../../config/env";
import { erros } from "../../shared/errors";

// Adapter Pattern: o resto do sistema só conhece esta interface. A integração com a Multicaixa Express/Referências
// exige contrato comercial, credenciais e documentação oficial do fornecedor, que ainda não existem neste projeto.
// Por isso NÃO há adaptador: MULTICAIXA_MODE só aceita "desativado" (pagamentos Multicaixa Express recusados).
export interface CobrancaGateway {
  readonly origem: "real";
  criarCobranca(p: { metodo: "MULTICAIXA_QR" | "MULTICAIXA_REFERENCIA"; valor: string; correlacao: string; expiraEm: Date }): Promise<{
    providerChargeId: string;
    entidade: string;
    referencia?: string;
    qrPayload?: string;
  }>;
}

export function criarGateway(): CobrancaGateway | null {
  const e = env();
  if (e.MULTICAIXA_MODE === "desativado") return null;
  throw erros.interno("MULTICAIXA_MODE=real não está implementado: ainda não existe adaptador para o fornecedor.");
}
