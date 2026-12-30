import { z } from "zod";
import { metodoSchema, ROTULO_METODO } from "../../shared/labels";
import { money, qty } from "../../shared/money";
import { paginacaoSchema } from "../../shared/pagination";
import type { VendaCompleta } from "./sales.model";

// ---------------------------------------------------------------- Entrada
// Dinheiro e quantidades chegam como TEXTO decimal (nunca float): "1250.50".
const dinheiro = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Valor monetário inválido (texto, ex.: "1250.50").');
const quantidade = z.string().regex(/^\d{1,11}(\.\d{1,3})?$/, "Quantidade inválida.");

export const pagamentoSchema = z.object({
  metodo: metodoSchema,
  valor: dinheiro,
  /** Obrigatório para Multicaixa Express (QR/Referência): id da cobrança já CONFIRMADA pelo fornecedor. */
  cobrancaId: z.string().min(6).max(100).optional(),
});

// Atenção: não existem campos de preço, total, imposto, stock nem tenantId — o servidor calcula tudo.
export const vendaSchema = z.object({
  /** Chave de idempotência: repetir o mesmo pedido devolve a mesma venda (nunca duplica). */
  idempotencyKey: z.string().min(8).max(100),
  deviceId: z.string().max(100).optional(),
  /** Referência local do dispositivo, para reconciliação. */
  clientRef: z.string().max(100).optional(),
  /** Hora no dispositivo (informativa; a data oficial é a do servidor). */
  clientCreatedAt: z.coerce.date().optional(),
  tipo: z.enum(["FATURA", "FATURA_RECIBO"]).default("FATURA_RECIBO"),
  clienteId: z.string().uuid().nullable().optional(),
  itens: z
    .array(z.object({ produtoId: z.string().uuid(), qtd: quantidade, /** preço que o dispositivo mostrou (deteta alterações de preço) */ precoVisto: dinheiro.optional() }))
    .min(1, "A venda precisa de pelo menos um item.")
    .max(200),
  desconto: dinheiro.default("0"),
  /** PIN do gerente: autoriza desconto a quem não tem 'descontos.aplicar'. Validado no servidor. */
  pinGerente: z.string().regex(/^\d{4,8}$/).optional(),
  pagamentos: z.array(pagamentoSchema).max(6).default([]),
});

export const reciboSchema = z.object({ idempotencyKey: z.string().min(8).max(100), pagamentos: z.array(pagamentoSchema).min(1).max(6) });
export const anularSchema = z.object({ motivo: z.string().trim().min(3).max(200) });

export const listarVendasSchema = paginacaoSchema.extend({
  tipo: z.enum(["FATURA", "FATURA_RECIBO", "RECIBO", "NOTA_CREDITO"]).optional(),
  estado: z.enum(["PAGA", "PENDENTE", "ANULADA"]).optional(),
  clienteId: z.string().uuid().optional(),
  de: z.coerce.date().optional(),
  ate: z.coerce.date().optional(),
  q: z.string().trim().max(40).optional(),
});
/** Nome histórico. */
export const listaVendasSchema = listarVendasSchema;

export type PagamentoEntrada = z.infer<typeof pagamentoSchema>;
export type EntradaVenda = z.infer<typeof vendaSchema>;
/** Nome histórico. */
export type EntradaVendaApi = EntradaVenda;
export type EntradaRecibo = z.infer<typeof reciboSchema>;
export type ListarVendasDto = z.infer<typeof listarVendasSchema>;

// ---------------------------------------------------------------- Resposta
export interface VendaResposta {
  id: string;
  numero: string;
  tipo: string;
  data: string;
  clienteId: string | null;
  linhas: { produtoId: string; nome: string; codigo: string; qtd: string; preco: string; custo: string; taxaPct: string; desconto: string }[];
  subtotal: string;
  desconto: string;
  total: string;
  imposto: string;
  pagamentos: {
    id: string;
    metodo: string;
    rotuloMetodo: string;
    valor: string;
    estado: string;
    cobrancaId: string | null;
    entidade: string | null;
    referencia: string | null;
    origemGateway: string | null;
    expiraEm: string | null;
  }[];
  recebido: string;
  troco: string;
  estado: string;
  utilizadorId: string;
  referenciaId: string | null;
  motivo: string | null;
  dispositivoId: string | null;
  chaveIdempotencia: string | null;
  /** Aviso permanente: sem certificação AGT estes documentos não têm validade fiscal. */
  aviso?: string;
}

/** Contrato da API para documentos (compatível em nomes com o front-end: Documento). */
export function vendaParaApi(v: VendaCompleta): VendaResposta {
  return {
    id: v.id,
    numero: v.number,
    tipo: v.type,
    data: v.issuedAt.toISOString(),
    clienteId: v.customerId,
    linhas: v.lines.map((l) => ({
      produtoId: l.productId, nome: l.name, codigo: l.code, qtd: qty(l.qty), preco: money(l.unitPrice), custo: money(l.unitCost), taxaPct: String(l.taxPct), desconto: money(l.discount),
    })),
    subtotal: money(v.subtotal),
    desconto: money(v.discount),
    total: money(v.total),
    imposto: money(v.tax),
    pagamentos: v.payments.map((p) => ({
      id: p.id, metodo: p.method, rotuloMetodo: ROTULO_METODO[p.method], valor: money(p.amount), estado: p.status,
      cobrancaId: p.chargeId, entidade: p.entity, referencia: p.reference, origemGateway: p.gatewayOrigin, expiraEm: p.expiresAt?.toISOString() ?? null,
    })),
    recebido: money(v.received),
    troco: money(v.change),
    estado: v.status,
    utilizadorId: v.userId,
    referenciaId: v.referenceSaleId,
    motivo: v.reason,
    dispositivoId: v.deviceId,
    chaveIdempotencia: v.idempotencyKey,
    aviso: "Documento sem certificação fiscal AGT.",
  };
}
