import { z } from "zod";

// O front-end usa rótulos em português ("Multicaixa Express (QR)"); a base de dados usa códigos estáveis.
// A API aceita AMBOS na entrada e devolve o código + o rótulo.

export const METODOS = ["DINHEIRO", "TRANSFERENCIA", "MULTICAIXA", "MULTICAIXA_QR", "MULTICAIXA_REFERENCIA"] as const;
export type Metodo = (typeof METODOS)[number];

export const ROTULO_METODO: Record<Metodo, string> = {
  DINHEIRO: "Dinheiro",
  TRANSFERENCIA: "Transferência bancária",
  MULTICAIXA: "Multicaixa",
  MULTICAIXA_QR: "Multicaixa Express (QR)",
  MULTICAIXA_REFERENCIA: "Multicaixa Express (Referência)",
};

const DO_ROTULO = Object.fromEntries(Object.entries(ROTULO_METODO).map(([k, v]) => [v, k])) as Record<string, Metodo>;

export const metodoSchema = z.preprocess(
  (v) => (typeof v === "string" && DO_ROTULO[v] ? DO_ROTULO[v] : v),
  z.enum(METODOS),
);

export const TIPOS_DOC = ["FATURA", "FATURA_RECIBO", "RECIBO", "NOTA_CREDITO"] as const;
export const PREFIXO_DOC: Record<(typeof TIPOS_DOC)[number], string> = {
  FATURA: "FT",
  FATURA_RECIBO: "FR",
  RECIBO: "RC",
  NOTA_CREDITO: "NC",
};

export const PERMISSOES = [
  "produtos.editar",
  "precos.alterar",
  "descontos.aplicar",
  "vendas.cancelar",
  "despesas.registar",
  "relatorios.ver",
  "caixa.gerir",
  "utilizadores.gerir",
  "configuracoes.aceder",
  "rh.ver",
  "rh.gerir",
  "rh.salarios",
] as const;
export type PermissaoId = (typeof PERMISSOES)[number];

export const PERMISSOES_PREDEFINIDAS: Record<"administrador" | "gerente" | "operador" | "stock", PermissaoId[]> = {
  administrador: [...PERMISSOES],
  gerente: ["produtos.editar", "precos.alterar", "descontos.aplicar", "vendas.cancelar", "despesas.registar", "relatorios.ver", "caixa.gerir", "rh.ver"],
  operador: ["caixa.gerir"],
  stock: ["produtos.editar", "relatorios.ver"],
};

/** Telefone angolano em formato internacional: +244 seguido de 9 dígitos começados por 9. */
export const telefoneAngolaSchema = z
  .string()
  .trim()
  .regex(/^\+244 ?9\d{8}$/, "Telefone inválido: use o formato +244 9XXXXXXXX");

/** NIF angolano: 9 a 14 caracteres alfanuméricos (validação leve; não consulta a AGT). */
export const nifSchema = z
  .string()
  .trim()
  .regex(/^[0-9A-Za-z]{9,14}$/, "NIF inválido");

export function mascararTelefone(t: string): string {
  const limpo = t.replace(/\s/g, "");
  return `${limpo.slice(0, 4)} ${limpo.slice(4, 5)}** *** ${limpo.slice(-3)}`;
}

export function mascararEmail(e: string): string {
  const [u, d] = e.split("@");
  if (!u || !d) return "***";
  return `${u.slice(0, 1)}***@${d}`;
}

/** Data e hora legíveis no fuso de Angola (ex.: "28/10/2026 20:15"). */
export function formatarDataHoraAO(d: Date): string {
  return new Intl.DateTimeFormat("pt-AO", { timeZone: "Africa/Luanda", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).replace(",", "");
}
