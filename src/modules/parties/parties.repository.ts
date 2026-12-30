import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import type { ClienteModelo, DadosClienteModelo, DadosFornecedorModelo, FornecedorModelo } from "./parties.model";

/** Acesso a dados de clientes e fornecedores. Todas as consultas filtram por empresa (multi-tenant). */
export class PartiesRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): PartiesRepository {
    return new PartiesRepository(tx);
  }

  // ---------------------------------------------------------------- Clientes
  async listarClientes(companyId: string, pesquisa: string | undefined, pag: { pagina: number; limite: number }): Promise<{ itens: ClienteModelo[]; total: number }> {
    const where: Prisma.CustomerWhereInput = {
      companyId,
      ...(pesquisa ? { OR: [{ name: { contains: pesquisa, mode: "insensitive" } }, { nif: { contains: pesquisa } }, { phone: { contains: pesquisa } }] } : {}),
    };
    const [itens, total] = await Promise.all([this.db.customer.findMany({ where, orderBy: { name: "asc" }, ...skipTake(pag) }), this.db.customer.count({ where })]);
    return { itens, total };
  }

  async clienteExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.customer.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  criarCliente(companyId: string, d: DadosClienteModelo): Promise<ClienteModelo> {
    return this.db.customer.create({ data: { companyId, ...d } });
  }

  atualizarCliente(id: string, d: DadosClienteModelo): Promise<ClienteModelo> {
    return this.db.customer.update({ where: { id }, data: d });
  }

  // ---------------------------------------------------------------- Fornecedores
  listarFornecedores(companyId: string): Promise<FornecedorModelo[]> {
    return this.db.supplier.findMany({ where: { companyId }, orderBy: { name: "asc" } });
  }

  async fornecedorExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.supplier.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  criarFornecedor(companyId: string, d: DadosFornecedorModelo): Promise<FornecedorModelo> {
    return this.db.supplier.create({ data: { companyId, ...d } });
  }

  atualizarFornecedor(id: string, d: DadosFornecedorModelo): Promise<FornecedorModelo> {
    return this.db.supplier.update({ where: { id }, data: d });
  }
}
