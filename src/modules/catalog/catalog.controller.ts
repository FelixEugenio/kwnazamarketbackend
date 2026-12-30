import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { atualizarProdutoSchema, categoriaSchema, codigoBarrasParamSchema, criarProdutoSchema, listarProdutosSchema } from "./catalog.dto";
import type { CatalogService } from "./catalog.service";

// Controllers: só traduzem HTTP ⇄ service (validar entrada com o DTO, chamar o service, escolher o status).
// Produtos, categorias e taxas partilham o serviço de catálogo; cada grupo tem o seu controller.
export class ProductsController {
  constructor(private readonly s: CatalogService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarProdutos(ctxDe(req), parse(listarProdutosSchema, req.query)));
  };

  porCodigoBarras = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obterPorCodigoBarras(ctxDe(req), parse(codigoBarrasParamSchema, req.params.codigo)));
  };

  obter = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obterProduto(ctxDe(req), paramId(req)));
  };

  /** JSON ou multipart/form-data com o ficheiro no campo "imagem" (já lido pelo middleware `receberImagem`). */
  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.criarProduto(ctxDe(req), parse(criarProdutoSchema, req.body), req.file?.buffer));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.atualizarProduto(ctxDe(req), paramId(req), parse(atualizarProdutoSchema, req.body)));
  };

  definirImagem = async (req: Request, res: Response): Promise<void> => {
    // `exigirImagem` já garantiu que o ficheiro existe.
    res.json(await this.s.definirImagem(ctxDe(req), paramId(req), req.file!.buffer));
  };

  removerImagem = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.removerImagem(ctxDe(req), paramId(req)));
  };
}

export class CategoriesController {
  constructor(private readonly s: CatalogService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarCategorias(ctxDe(req)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.guardarCategoria(ctxDe(req), null, parse(categoriaSchema, req.body)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.guardarCategoria(ctxDe(req), paramId(req), parse(categoriaSchema, req.body)));
  };

  remover = async (req: Request, res: Response): Promise<void> => {
    await this.s.removerCategoria(ctxDe(req), paramId(req));
    res.status(204).end();
  };
}

export class TaxRatesController {
  constructor(private readonly s: CatalogService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarTaxas(ctxDe(req)));
  };
}
