import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { paginacaoSchema } from "../../shared/pagination";
import { CATALOGO } from "./notification.catalog";

// DTOs de entrada (Zod) e de saída das notificações.

const prioridadeEnum = z.enum(["LOW", "NORMAL", "HIGH", "CRITICAL"]);

export const listaNotificacoesSchema = paginacaoSchema.extend({
  estado: z.enum(["lidas", "nao_lidas", "arquivadas", "todas"]).default("todas"),
  categoria: z.string().max(40).optional(),
  prioridade: prioridadeEnum.optional(),
  de: z.string().date().optional(),
  ate: z.string().date().optional(),
});
export type ListaNotificacoesDto = z.infer<typeof listaNotificacoesSchema>;

export const lidaSchema = z.object({ lida: z.boolean().default(true) });
export const arquivarSchema = z.object({ arquivar: z.boolean().default(true) });

export const comunicadoSchema = z.object({
  titulo: z.string().trim().min(3).max(120),
  mensagem: z.string().trim().min(3).max(500),
  prioridade: prioridadeEnum.default("NORMAL"),
});
export type ComunicadoDto = z.infer<typeof comunicadoSchema>;

export const preferenciasSchema = z.object({
  preferencias: z
    .array(z.object({
      tipo: z.string().min(1).max(60).refine((t) => t === "*" || t in CATALOGO, "Tipo de notificação desconhecido."),
      canal: z.enum(["INTERNAL", "EMAIL", "SMS"]),
      ativo: z.boolean(),
      prioridadeMinima: prioridadeEnum.default("LOW"),
    }))
    .max(100),
});
export type PreferenciasDto = z.infer<typeof preferenciasSchema>;

export const entregasListaSchema = paginacaoSchema.extend({
  estado: z.enum(["PENDING", "PROCESSING", "SENT", "DELIVERED", "FAILED", "CANCELLED"]).optional(),
  canal: z.enum(["INTERNAL", "EMAIL", "SMS"]).optional(),
  de: z.string().date().optional(),
  ate: z.string().date().optional(),
});
export type EntregasListaDto = z.infer<typeof entregasListaSchema>;

export const webhookEntregaSchema = z.object({
  providerMessageId: z.string().min(3).max(200),
  estado: z.enum(["DELIVERED", "FAILED", "BOUNCED"]),
  motivo: z.string().max(200).optional(),
});
export type WebhookEntregaDto = z.infer<typeof webhookEntregaSchema>;

/** Evento da outbox tal como chega ao serviço que cria as notificações. */
export interface EventoOutbox {
  id: string;
  companyId: string;
  kind: string;
  payload: Prisma.JsonValue;
}
