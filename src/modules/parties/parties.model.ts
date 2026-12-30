import type { Customer, Supplier } from "@prisma/client";

// Models: a forma dos dados na base de dados (derivada do Prisma).
export type ClienteModelo = Customer;
export type FornecedorModelo = Supplier;

/** Campos de um cliente já com os nomes das colunas. */
export interface DadosClienteModelo {
  name: string;
  nif: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

export interface DadosFornecedorModelo {
  name: string;
  nif: string;
  phone: string;
  email: string;
  address: string;
  contact: string;
}
