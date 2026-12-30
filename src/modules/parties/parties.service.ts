import type { PrismaClient } from "@prisma/client";
import { NotFoundException } from "../../exceptions";
import { emTransacao } from "../../infrastructure/prisma";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { clienteApi, fornecedorApi, type ClienteResposta, type DadosParte, type FornecedorResposta, type ListarClientesDto } from "./parties.dto";
import { PartiesRepository } from "./parties.repository";

// Clientes e fornecedores partilham a mesma lógica (listar/criar/atualizar com isolamento por empresa).
export class PartiesService {
  constructor(private readonly db: PrismaClient, private readonly repo: PartiesRepository = new PartiesRepository(db)) {}

  async listarClientes(ctx: Contexto, q: ListarClientesDto) {
    const { itens, total } = await this.repo.listarClientes(ctx.companyId, q.pesquisa, q);
    return paginado(itens.map(clienteApi), total, q);
  }

  async guardarCliente(ctx: Contexto, id: string | null, d: DadosParte): Promise<ClienteResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      if (id && !(await repo.clienteExiste(ctx.companyId, id))) throw new NotFoundException("Cliente não encontrado.");
      const dados = { name: d.nome, nif: d.nif ?? "", phone: d.telefone ?? "", email: d.email ?? "", address: d.endereco ?? "", notes: d.obs ?? "" };
      const c = id ? await repo.atualizarCliente(id, dados) : await repo.criarCliente(ctx.companyId, dados);
      await auditar(tx, ctx, { acao: id ? "cliente.atualizado" : "cliente.criado", entidade: "Customer", entidadeId: c.id, depois: { nome: c.name } });
      return clienteApi(c);
    });
  }

  async listarFornecedores(ctx: Contexto): Promise<FornecedorResposta[]> {
    return (await this.repo.listarFornecedores(ctx.companyId)).map(fornecedorApi);
  }

  async guardarFornecedor(ctx: Contexto, id: string | null, d: DadosParte): Promise<FornecedorResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      if (id && !(await repo.fornecedorExiste(ctx.companyId, id))) throw new NotFoundException("Fornecedor não encontrado.");
      const dados = { name: d.nome, nif: d.nif ?? "", phone: d.telefone ?? "", email: d.email ?? "", address: d.endereco ?? "", contact: d.contacto ?? "" };
      const f = id ? await repo.atualizarFornecedor(id, dados) : await repo.criarFornecedor(ctx.companyId, dados);
      await auditar(tx, ctx, { acao: id ? "fornecedor.atualizado" : "fornecedor.criado", entidade: "Supplier", entidadeId: f.id, depois: { nome: f.name } });
      return fornecedorApi(f);
    });
  }
}
