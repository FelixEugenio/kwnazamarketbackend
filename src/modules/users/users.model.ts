import type { Papel, RolePermission, User } from "@prisma/client";

export type UtilizadorModelo = User;
export type PermissaoPapelModelo = RolePermission;

export interface NovoUtilizadorModelo {
  companyId: string;
  storeId: string;
  name: string;
  email: string;
  phone: string | undefined;
  role: Papel;
  passwordHash: string;
}

export interface AlteracaoUtilizadorModelo {
  name?: string;
  phone?: string | null;
  role?: Papel;
  active?: boolean;
}
