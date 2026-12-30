import type { Prisma, RefreshToken, User } from "@prisma/client";

export type UtilizadorAuthModelo = User;
export type RefreshTokenModelo = RefreshToken;
export type RefreshTokenComUtilizador = Prisma.RefreshTokenGetPayload<{ include: { user: true } }>;

export interface NovoRefreshTokenModelo {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string;
  ip?: string;
}
