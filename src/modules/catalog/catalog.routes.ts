import { Router, type NextFunction, type Request, type RequestHandler, type Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { limiteUploads } from "../../middlewares/rateLimit";
import { exigirImagem, receberImagem } from "../../middlewares/upload";
import { asyncHandler } from "../../shared/http";
import { CategoriesController, ProductsController, TaxRatesController } from "./catalog.controller";
import type { CatalogService } from "./catalog.service";

/** Aplica o middleware só a pedidos multipart (uploads); criar produto em JSON não gasta a quota de uploads. */
function soSeMultipart(mw: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => (req.is("multipart/form-data") ? mw(req, res, next) : next());
}

// Devolve um router por recurso; o app.ts monta cada um no seu prefixo (/products, /categories, /tax-rates).
export function catalogRoutes(db: PrismaClient, s: CatalogService): { produtos: Router; categorias: Router; taxas: Router } {
  const produtos = Router();
  const p = new ProductsController(s);
  const editar = exigirPermissao("produtos.editar");
  produtos.use(autenticar(db));
  produtos.get("/", asyncHandler(p.listar));
  produtos.get("/by-barcode/:codigo", asyncHandler(p.porCodigoBarras));
  produtos.get("/:id", asyncHandler(p.obter));
  // Criar produto: JSON ou multipart (campos + ficheiro "imagem").
  produtos.post("/", editar, soSeMultipart(limiteUploads()), receberImagem(), asyncHandler(p.criar));
  produtos.patch("/:id", editar, asyncHandler(p.atualizar));
  produtos.put("/:id/image", editar, limiteUploads(), receberImagem(), exigirImagem, asyncHandler(p.definirImagem));
  produtos.delete("/:id/image", editar, asyncHandler(p.removerImagem));

  const categorias = Router();
  const c = new CategoriesController(s);
  categorias.use(autenticar(db));
  categorias.get("/", asyncHandler(c.listar));
  categorias.post("/", editar, asyncHandler(c.criar));
  categorias.put("/:id", editar, asyncHandler(c.atualizar));
  categorias.delete("/:id", editar, asyncHandler(c.remover));

  const taxas = Router();
  const t = new TaxRatesController(s);
  taxas.use(autenticar(db));
  taxas.get("/", asyncHandler(t.listar));
  return { produtos, categorias, taxas };
}
