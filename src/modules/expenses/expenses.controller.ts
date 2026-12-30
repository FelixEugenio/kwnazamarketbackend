import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { despesaSchema, listarDespesasSchema } from "./expenses.dto";
import type { ExpensesService } from "./expenses.service";

export class ExpensesController {
  constructor(private readonly s: ExpensesService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listar(ctxDe(req), parse(listarDespesasSchema, req.query)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.criar(ctxDe(req), parse(despesaSchema, req.body)));
  };
}
