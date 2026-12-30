import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import { INCLUIR_PRODUTO, type AlteracaoProdutoModelo, type CategoriaModelo, type NivelStockModelo, type NovoProdutoModelo, type ProdutoModelo, type TaxaModelo } from "./catalog.model";

/**
 * Repository do catálogo: é o ÚNICO sítio deste módulo que fala com o Prisma.
 * Sem regras de negócio: só consultas e gravações. Todas as consultas filtram por `companyId`
 * (isolamento multi-tenant), por isso o service não pode "esquecer-se" do filtro.
 * Recebe um `Db` (cliente normal ou transação); `withTx` devolve uma cópia ligada a uma transação.
 */
export class CatalogRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): CatalogRepository {
    return new CatalogRepository(tx);
  }

  // ---------------------------------------------------------------- Produtos
  async listarProdutos(where: Prisma.ProductWhereInput, pag: { pagina: number; limite: number }): Promise<{ itens: ProdutoModelo[]; total: number }> {
    const [itens, total] = await Promise.all([
      this.db.product.findMany({ where, include: INCLUIR_PRODUTO, orderBy: { name: "asc" }, ...skipTake(pag) }),
      this.db.product.count({ where }),
    ]);
    return { itens, total };
  }

  obterProduto(companyId: string, id: string): Promise<ProdutoModelo | null> {
    return this.db.product.findFirst({ where: { id, companyId }, include: INCLUIR_PRODUTO });
  }

  obterProdutoOuFalhar(id: string): Promise<ProdutoModelo> {
    return this.db.product.findUniqueOrThrow({ where: { id }, include: INCLUIR_PRODUTO });
  }

  async obterProdutoIdPorCodigoBarras(companyId: string, barcode: string): Promise<string | null> {
    const b = await this.db.productBarcode.findUnique({ where: { companyId_barcode: { companyId, barcode } } });
    return b?.productId ?? null;
  }

  criarProduto(d: NovoProdutoModelo): Promise<ProdutoModelo> {
    const { barcodes, ...resto } = d;
    return this.db.product.create({
      data: { ...resto, barcodes: { create: barcodes.map((barcode, i) => ({ companyId: d.companyId, barcode, isPrimary: i === 0 })) } },
      include: INCLUIR_PRODUTO,
    });
  }

  /** Atualização condicionada à versão (concorrência otimista). Devolve quantas linhas mudaram (0 = conflito). */
  async atualizarProdutoSeVersao(id: string, versao: number, d: AlteracaoProdutoModelo): Promise<number> {
    const r = await this.db.product.updateMany({ where: { id, version: versao }, data: { ...d, version: { increment: 1 }, updatedAt: new Date() } });
    return r.count;
  }

  async substituirCodigosBarras(companyId: string, productId: string, codigos: string[]): Promise<void> {
    await this.db.productBarcode.deleteMany({ where: { productId } });
    await this.db.productBarcode.createMany({ data: codigos.map((barcode, i) => ({ companyId, productId, barcode, isPrimary: i === 0 })) });
  }

  /** Grava (ou limpa) a imagem. Incrementa a versão para os dispositivos offline a verem na próxima sincronização. */
  async definirImagem(id: string, imagem: { url: string; publicId: string } | null): Promise<void> {
    await this.db.product.update({
      where: { id },
      data: { imageUrl: imagem?.url ?? null, imagePublicId: imagem?.publicId ?? null, version: { increment: 1 }, updatedAt: new Date() },
    });
  }

  async niveisDeStock(storeId: string, productIds: string[]): Promise<Map<string, NivelStockModelo>> {
    const niveis = await this.db.stockLevel.findMany({ where: { storeId, productId: { in: productIds } } });
    return new Map(niveis.map((n) => [n.productId, n]));
  }

  nivelDeStock(storeId: string, productId: string): Promise<NivelStockModelo | null> {
    return this.db.stockLevel.findUnique({ where: { storeId_productId: { storeId, productId } } });
  }

  async lojaPermiteStockNegativo(storeId: string): Promise<boolean> {
    const l = await this.db.store.findUniqueOrThrow({ where: { id: storeId }, select: { allowNegativeStock: true } });
    return l.allowNegativeStock;
  }

  // ---------------------------------------------------------------- Referências (validação multi-tenant)
  async categoriaExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.category.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }
  async fornecedorExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.supplier.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }
  async taxaExiste(companyId: string, id: string): Promise<boolean> {
    return (await this.db.taxRate.findFirst({ where: { id, companyId }, select: { id: true } })) !== null;
  }

  // ---------------------------------------------------------------- Categorias
  listarCategorias(companyId: string): Promise<CategoriaModelo[]> {
    return this.db.category.findMany({ where: { companyId }, orderBy: { name: "asc" } });
  }
  obterCategoria(companyId: string, id: string): Promise<CategoriaModelo | null> {
    return this.db.category.findFirst({ where: { id, companyId } });
  }
  criarCategoria(companyId: string, nome: string, cor: string): Promise<CategoriaModelo> {
    return this.db.category.create({ data: { companyId, name: nome, color: cor } });
  }
  atualizarCategoria(id: string, nome: string, cor: string): Promise<CategoriaModelo> {
    return this.db.category.update({ where: { id }, data: { name: nome, color: cor } });
  }
  contarProdutosDaCategoria(companyId: string, categoryId: string): Promise<number> {
    return this.db.product.count({ where: { companyId, categoryId } });
  }
  async removerCategoria(id: string): Promise<void> {
    await this.db.category.delete({ where: { id } });
  }

  // ---------------------------------------------------------------- Taxas
  listarTaxas(companyId: string): Promise<TaxaModelo[]> {
    return this.db.taxRate.findMany({ where: { companyId }, orderBy: { percentage: "asc" } });
  }
}
