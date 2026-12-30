import type { Prisma } from "@prisma/client";

// Modelos (tipos derivados do Prisma) usados pelo módulo de notificações.

export type DestinatarioComNotificacao = Prisma.NotificationRecipientGetPayload<{ include: { notification: true } }>;
export type EntregaCompleta = Prisma.NotificationDeliveryGetPayload<{ include: { notification: true; recipient: true } }>;
export type EntregaAdmin = Prisma.NotificationDeliveryGetPayload<{ include: { notification: { select: { type: true; title: true; priority: true } } } }>;
export type NotificacaoCritica = Prisma.NotificationGetPayload<{ include: { recipients: { include: { deliveries: true } } } }>;

export interface ReivindicadaModelo {
  id: string;
  attempts: number;
}

export interface LinhaOutbox {
  id: string;
  companyId: string;
  kind: string;
  payload: unknown;
  dedupeKey: string | null;
  attempts: number;
}

export interface UtilizadorDestino {
  id: string;
  email: string | null;
  phone: string | null;
}
