import { z } from "zod";

export const ENTIDADES = ["venda", "recibo", "despesa", "cliente", "produto", "notificacao", "preferencia"] as const;
export const OPERACOES = ["criar", "atualizar", "marcar_lida", "arquivar", "definir"] as const;

export const operacaoSchema = z.object({
  // Identificador único da operação, gerado no dispositivo (UUID recomendado). Nunca se reutiliza.
  opId: z.string().trim().min(8).max(100),
  entidade: z.enum(ENTIDADES),
  operacao: z.enum(OPERACOES),
  entidadeId: z.string().max(100).optional(),
  // Versão da entidade que o dispositivo conhecia (controlo de concorrência otimista).
  versao: z.number().int().positive().optional(),
  // Hora do dispositivo: informativa. A ordem e a data oficiais são do servidor.
  criadoNoDispositivoEm: z.string().datetime(),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
  // Quem criou a operação no dispositivo (tem de ser o utilizador autenticado no momento do envio).
  utilizadorId: z.string().uuid().optional(),
  payload: z.record(z.unknown()).default({}),
});
export type OperacaoSync = z.infer<typeof operacaoSchema>;

export const pushSchema = z.object({
  deviceId: z.string().trim().min(8).max(100),
  operacoes: z.array(operacaoSchema).min(1).max(100),
});

export const pullSchema = z.object({
  cursor: z.string().max(200).optional(),
  limite: z.coerce.number().int().min(1).max(1000).default(500),
  entidades: z.string().max(200).optional(),
});

export const statusSchema = z.object({ deviceId: z.string().trim().min(8).max(100).optional() });

export const resolverSchema = z.object({
  acao: z.enum(["APLICAR", "DESCARTAR"]),
  // Venda com preço divergente: o gerente indica como o cliente realmente pagou.
  pagamentos: z.array(z.object({ metodo: z.string(), valor: z.union([z.string(), z.number()]).transform(String), cobrancaId: z.string().optional() })).optional(),
});

export type PushDto = z.infer<typeof pushSchema>;
export type PullDto = z.infer<typeof pullSchema>;
export type ResolverDto = z.infer<typeof resolverSchema>;

export type EstadoSyncResposta = "APLICADA" | "DUPLICADA" | "CONFLITO" | "REJEITADA" | "ERRO_TEMPORARIO";

export interface ResultadoOperacao {
  opId: string;
  estado: EstadoSyncResposta;
  entidade: string;
  entidadeId?: string | null;
  resultado?: unknown;
  avisos?: string[];
  erro?: { codigo: string; mensagem: string; detalhes?: unknown };
  /** true = o dispositivo pode reenviar a mesma operação mais tarde (falha transitória). */
  repetivel: boolean;
}

export interface ConflitoResposta {
  id: string;
  opId: string;
  tipo: string;
  dispositivo: string;
  utilizadorId: string;
  criadaNoDispositivoEm: string | null;
  recebidaEm: string;
  detalhe: unknown;
}
