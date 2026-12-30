import { Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import { CustomersController, SuppliersController } from "./parties.controller";
import type { PartiesService } from "./parties.service";

export function partiesRoutes(db: PrismaClient, s: PartiesService): { clientes: Router; fornecedores: Router } {
  // Qualquer utilizador autenticado cria/edita clientes (o operador precisa de os associar a vendas).
  const clientes = Router();
  const c = new CustomersController(s);
  clientes.use(autenticar(db));
  clientes.get("/", asyncHandler(c.listar));
  clientes.post("/", asyncHandler(c.criar));
  clientes.put("/:id", asyncHandler(c.atualizar));

  // Fornecedores: só quem gere produtos/compras.
  const fornecedores = Router();
  const f = new SuppliersController(s);
  fornecedores.use(autenticar(db), exigirPermissao("produtos.editar"));
  fornecedores.get("/", asyncHandler(f.listar));
  fornecedores.post("/", asyncHandler(f.criar));
  fornecedores.put("/:id", asyncHandler(f.atualizar));
  return { clientes, fornecedores };
}
