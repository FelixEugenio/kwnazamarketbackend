import type { EstadoSync, Prisma, SyncOperation } from "@prisma/client";

export type OperacaoPersistida = SyncOperation;
export type NotificacaoDoUtilizador = Prisma.NotificationRecipientGetPayload<{ include: { notification: true } }>;
export type ProdutoParaPull = Prisma.ProductGetPayload<{ include: { barcodes: true; taxRate: true; levels: true } }>;

export interface NovaOperacaoModelo {
  companyId: string;
  storeId: string;
  userId: string;
  deviceId: string;
  opId: string;
  type: string;
  entityId: string | null;
  status: EstadoSync;
  payload: Prisma.InputJsonValue | undefined;
  result: Prisma.InputJsonValue;
  clientTime: Date;
}

export interface NovoClienteOfflineModelo {
  id: string;
  companyId: string;
  name: string;
  nif?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
}
