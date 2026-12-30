import type { Company, Prisma, Store } from "@prisma/client";

export type LojaModelo = Store;
export type EmpresaModelo = Company;
export type DadosEmpresaModelo = Prisma.CompanyUpdateInput;
export type DadosLojaModelo = Prisma.StoreUpdateInput;
