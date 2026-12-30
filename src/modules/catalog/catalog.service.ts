import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { BusinessRuleException, ConflictException, ForbiddenException, NotFoundException, BadRequestException } from "../../exceptions";
import { NS, type Cache } from "../../infrastructure/cache";
import type { ImageStorage } from "../../infrastructure/imageStorage";
import { emTransacao, eViolacaoUnica } from "../../infrastructure/prisma";
import { D, money, qty, r2, r3 } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import { pode, type Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { aplicarMovimento } from "../stock/stock.core";
import type { AtualizarProdutoDto, CategoriaDto, CategoriaResposta, CriarProdutoDto, ListarProdutosDto, ProdutoResposta, TaxaResposta } from "./catalog.dto";
import type { NivelStockModelo, ProdutoModelo } from "./catalog.model";
import type { CatalogRepository } from "./catalog.repository";

/**
 * Regras de negócio do catálogo. Não escreve SQL/Prisma diretamente (isso é do repository);
 * orquestra: validações, permissões, transações, auditoria, cache e armazenamento de imagens.
 */
export class CatalogService {
  constructor(
    private readonly db: PrismaClient,
    private readonly repo: CatalogRepository,
    private readonly cache: Cache,
    private readonly imagens: ImageStorage,
  ) {}

  // ---------------------------------------------------------------- Produtos
  /** Mapeia para o contrato da API. O CUSTO só é visível a quem pode editar produtos. */
  private vista(p: ProdutoModelo, nivel: NivelStockModelo | null | undefined, ctx: Contexto): ProdutoResposta {
    const primario = p.barcodes.find((b) => b.isPrimary) ?? p.barcodes[0];
    return {
      id: p.id,
      codigo: p.code,
      nome: p.name,
      barras: primario?.barcode ?? "",
      codigosBarras: p.barcodes.map((b) => b.barcode),
      categoriaId: p.categoryId,
      marca: p.brand,
      unidade: p.unit,
      ...(pode(ctx, "produtos.editar") ? { custo: money(p.cost) } : {}),
      preco: money(p.price),
      stockLoja: qty(nivel?.qtyStore ?? 0),
      stockReserva: qty(nivel?.qtyReserve ?? 0),
      stockMinimo: qty(p.minStock),
      fornecedorId: p.supplierId,
      taxaId: p.taxRateId,
      taxaPct: p.taxRate.percentage.toString(),
      ativo: p.active,
      imagemUrl: p.imageUrl,
      versao: p.version,
      atualizadoEm: p.updatedAt.toISOString(),
    };
  }

  async listarProdutos(ctx: Contexto, q: ListarProdutosDto) {
    const where: Prisma.ProductWhereInput = {
      companyId: ctx.companyId,
      ...(q.categoriaId ? { categoryId: q.categoriaId } : {}),
      ...(q.ativo === undefined ? {} : { active: q.ativo }),
      ...(q.pesquisa
        ? { OR: [{ name: { contains: q.pesquisa, mode: "insensitive" } }, { code: { contains: q.pesquisa, mode: "insensitive" } }, { barcodes: { some: { barcode: { contains: q.pesquisa } } } }] }
        : {}),
    };
    const { itens: prods, total } = await this.repo.listarProdutos(where, q);
    const niveis = await this.repo.niveisDeStock(ctx.storeId, prods.map((p) => p.id));
    let itens = prods.map((p) => this.vista(p, niveis.get(p.id), ctx));
    if (q.stockBaixo) itens = itens.filter((i) => D(i.stockLoja).lte(D(i.stockMinimo)));
    return paginado(itens, total, q);
  }

  async obterProduto(ctx: Contexto, id: string): Promise<ProdutoResposta> {
    const p = await this.repo.obterProduto(ctx.companyId, id);
    if (!p) throw new NotFoundException("Produto não encontrado.");
    return this.vista(p, await this.repo.nivelDeStock(ctx.storeId, id), ctx);
  }

  async obterPorCodigoBarras(ctx: Contexto, codigo: string): Promise<ProdutoResposta> {
    const id = await this.repo.obterProdutoIdPorCodigoBarras(ctx.companyId, codigo);
    if (!id) throw new NotFoundException("Nenhum produto com este código de barras.");
    return this.obterProduto(ctx, id);
  }

  /** Valida que categoria, fornecedor e taxa pertencem à empresa autenticada (isolamento multi-tenant). */
  private async validarReferencias(repo: CatalogRepository, ctx: Contexto, d: { categoriaId?: string | null; fornecedorId?: string | null; taxaId?: string }) {
    if (d.categoriaId && !(await repo.categoriaExiste(ctx.companyId, d.categoriaId))) throw new BadRequestException("Categoria inválida.");
    if (d.fornecedorId && !(await repo.fornecedorExiste(ctx.companyId, d.fornecedorId))) throw new BadRequestException("Fornecedor inválido.");
    if (d.taxaId && !(await repo.taxaExiste(ctx.companyId, d.taxaId))) throw new BadRequestException("Taxa de imposto inválida.");
  }

  /**
   * Cria o produto, opcionalmente com imagem.
   * Ordem deliberada: (1) envia a imagem ao Cloudinary (rede lenta, fora da transação); (2) grava tudo numa transação.
   * Se o envio falhar, nada é criado; se a transação falhar, a imagem enviada é apagada (compensação).
   * O id é gerado antes para a imagem já ficar associada ao produto certo.
   */
  async criarProduto(ctx: Contexto, d: CriarProdutoDto, imagem?: Buffer) {
    const id = randomUUID();
    const enviada = imagem ? await this.imagens.guardar(imagem, { empresaId: ctx.companyId, produtoId: id }) : null;
    try {
      return await emTransacao(this.db, async (tx) => {
        const repo = this.repo.withTx(tx);
        await this.validarReferencias(repo, ctx, d);
        const p = await repo.criarProduto({
          id,
          companyId: ctx.companyId,
          code: d.codigo,
          name: d.nome,
          categoryId: d.categoriaId ?? null,
          brand: d.marca ?? "",
          unit: d.unidade ?? "un",
          cost: r2(d.custo).toString(),
          price: r2(d.preco).toString(),
          minStock: r3(d.stockMinimo ?? "0").toString(),
          supplierId: d.fornecedorId ?? null,
          taxRateId: d.taxaId,
          active: d.ativo ?? true,
          imageUrl: enviada?.url ?? null,
          imagePublicId: enviada?.publicId ?? null,
          barcodes: d.codigosBarras ?? [],
        });
        if (d.stockInicial && r3(d.stockInicial).gt(0)) {
          await aplicarMovimento(tx, {
            companyId: ctx.companyId, storeId: ctx.storeId, productId: p.id, type: "ENTRADA", location: "LOJA", quantity: d.stockInicial,
            reason: "Stock inicial", userId: ctx.userId, allowNegative: await repo.lojaPermiteStockNegativo(ctx.storeId),
          });
        }
        await auditar(tx, ctx, { acao: "produto.criado", entidade: "Product", entidadeId: p.id, depois: { codigo: p.code, nome: p.name, preco: money(p.price), comImagem: Boolean(enviada) } });
        return this.vista(p, await repo.nivelDeStock(ctx.storeId, p.id), ctx);
      });
    } catch (e) {
      if (enviada) await this.imagens.remover(enviada.publicId); // compensação: não deixar imagem órfã
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe um produto com este código ou código de barras.");
      throw e;
    }
  }

  /**
   * Atualização com controlo de concorrência otimista: o cliente envia a `versao` que viu.
   * Se entretanto mudou no servidor devolve 409 com a versão atual (conflito explícito, nunca silencioso).
   */
  async atualizarProduto(ctx: Contexto, id: string, d: AtualizarProdutoDto): Promise<ProdutoResposta> {
    try {
      return await emTransacao(this.db, async (tx) => {
        const repo = this.repo.withTx(tx);
        const antes = await repo.obterProduto(ctx.companyId, id);
        if (!antes) throw new NotFoundException("Produto não encontrado.");
        if (antes.version !== d.versao) {
          throw new ConflictException("O produto foi alterado por outro utilizador/dispositivo.", { versaoServidor: antes.version, preco: money(antes.price), custo: pode(ctx, "produtos.editar") ? money(antes.cost) : undefined });
        }
        // Alterar preço/custo exige a permissão específica (a edição geral não basta).
        const mudaPreco = (d.preco !== undefined && !r2(d.preco).eq(antes.price)) || (d.custo !== undefined && !r2(d.custo).eq(antes.cost));
        if (mudaPreco && !pode(ctx, "precos.alterar")) throw new ForbiddenException("Não tem permissão para alterar preços.");
        await this.validarReferencias(repo, ctx, d);
        const alteradas = await repo.atualizarProdutoSeVersao(id, d.versao, {
          code: d.codigo,
          name: d.nome,
          categoryId: d.categoriaId,
          brand: d.marca,
          unit: d.unidade,
          cost: d.custo === undefined ? undefined : r2(d.custo).toString(),
          price: d.preco === undefined ? undefined : r2(d.preco).toString(),
          minStock: d.stockMinimo === undefined ? undefined : r3(d.stockMinimo).toString(),
          supplierId: d.fornecedorId,
          taxRateId: d.taxaId,
          active: d.ativo,
        });
        if (alteradas !== 1) throw new ConflictException("O produto foi alterado por outro utilizador/dispositivo.");
        if (d.codigosBarras) await repo.substituirCodigosBarras(ctx.companyId, id, d.codigosBarras);
        const p = await repo.obterProdutoOuFalhar(id);
        await auditar(tx, ctx, {
          acao: mudaPreco ? "produto.preco_alterado" : "produto.atualizado", entidade: "Product", entidadeId: id,
          antes: { nome: antes.name, preco: money(antes.price), custo: money(antes.cost), ativo: antes.active },
          depois: { nome: p.name, preco: money(p.price), custo: money(p.cost), ativo: p.active },
        });
        return this.vista(p, await repo.nivelDeStock(ctx.storeId, id), ctx);
      });
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe um produto com este código ou código de barras.");
      throw e;
    }
  }

  // ---------------------------------------------------------------- Imagem do produto
  /** Define ou substitui a imagem de um produto já existente. */
  async definirImagem(ctx: Contexto, id: string, imagem: Buffer): Promise<ProdutoResposta> {
    const atual = await this.repo.obterProduto(ctx.companyId, id);
    if (!atual) throw new NotFoundException("Produto não encontrado.");
    const nova = await this.imagens.guardar(imagem, { empresaId: ctx.companyId, produtoId: id });
    try {
      await emTransacao(this.db, async (tx) => {
        await this.repo.withTx(tx).definirImagem(id, nova);
        await auditar(tx, ctx, { acao: "produto.imagem_definida", entidade: "Product", entidadeId: id, depois: { publicId: nova.publicId } });
      });
    } catch (e) {
      // Se o public_id é novo (não sobrepôs a imagem anterior) apaga-o; se é o mesmo, a anterior já foi substituída.
      if (nova.publicId !== atual.imagePublicId) await this.imagens.remover(nova.publicId);
      throw e;
    }
    // Se a imagem antiga tinha outro public_id (ex.: mudança de pasta), apaga-a para não deixar lixo.
    if (atual.imagePublicId && atual.imagePublicId !== nova.publicId) await this.imagens.remover(atual.imagePublicId);
    return this.obterProduto(ctx, id);
  }

  async removerImagem(ctx: Contexto, id: string): Promise<ProdutoResposta> {
    const atual = await this.repo.obterProduto(ctx.companyId, id);
    if (!atual) throw new NotFoundException("Produto não encontrado.");
    if (!atual.imagePublicId && !atual.imageUrl) return this.vista(atual, await this.repo.nivelDeStock(ctx.storeId, id), ctx); // idempotente
    await emTransacao(this.db, async (tx) => {
      await this.repo.withTx(tx).definirImagem(id, null);
      await auditar(tx, ctx, { acao: "produto.imagem_removida", entidade: "Product", entidadeId: id, antes: { publicId: atual.imagePublicId } });
    });
    if (atual.imagePublicId) await this.imagens.remover(atual.imagePublicId);
    return this.obterProduto(ctx, id);
  }

  // ---------------------------------------------------------------- Categorias (listas em cache)
  async listarCategorias(ctx: Contexto): Promise<CategoriaResposta[]> {
    return this.cache.obterOuCalcular(ctx.companyId, NS.catalogo, "categorias", env().CACHE_TTL_SECONDS, async () => {
      const cs = await this.repo.listarCategorias(ctx.companyId);
      return cs.map((c) => ({ id: c.id, nome: c.name, cor: c.color, atualizadoEm: c.updatedAt.toISOString() }));
    });
  }

  async guardarCategoria(ctx: Contexto, id: string | null, d: CategoriaDto): Promise<CategoriaResposta> {
    try {
      const c = await emTransacao(this.db, async (tx) => {
        const repo = this.repo.withTx(tx);
        if (id && !(await repo.categoriaExiste(ctx.companyId, id))) throw new NotFoundException("Categoria não encontrada.");
        const c = id ? await repo.atualizarCategoria(id, d.nome, d.cor) : await repo.criarCategoria(ctx.companyId, d.nome, d.cor);
        await auditar(tx, ctx, { acao: id ? "categoria.atualizada" : "categoria.criada", entidade: "Category", entidadeId: c.id, depois: { nome: c.name } });
        return c;
      });
      await this.cache.invalidar(ctx.companyId, NS.catalogo);
      return { id: c.id, nome: c.name, cor: c.color };
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe uma categoria com este nome.");
      throw e;
    }
  }

  async removerCategoria(ctx: Contexto, id: string): Promise<void> {
    const c = await this.repo.obterCategoria(ctx.companyId, id);
    if (!c) throw new NotFoundException("Categoria não encontrada.");
    const emUso = await this.repo.contarProdutosDaCategoria(ctx.companyId, id);
    if (emUso > 0) throw new BusinessRuleException(`A categoria tem ${emUso} produto(s) associado(s).`);
    await emTransacao(this.db, async (tx) => {
      await this.repo.withTx(tx).removerCategoria(id);
      await auditar(tx, ctx, { acao: "categoria.removida", entidade: "Category", entidadeId: id, antes: { nome: c.name } });
    });
    await this.cache.invalidar(ctx.companyId, NS.catalogo);
  }

  // ---------------------------------------------------------------- Taxas (lista em cache)
  async listarTaxas(ctx: Contexto): Promise<TaxaResposta[]> {
    return this.cache.obterOuCalcular(ctx.companyId, NS.catalogo, "taxas", env().CACHE_TTL_SECONDS, async () => {
      const ts = await this.repo.listarTaxas(ctx.companyId);
      return ts.map((t) => ({ id: t.id, nome: t.name, percentagem: t.percentage.toString(), motivoIsencao: t.exemptionReason ?? null }));
    });
  }
}
