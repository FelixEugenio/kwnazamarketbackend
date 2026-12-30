import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { compraSchema, listarComprasSchema } from "./purchases.dto";
import type { PurchasesService } from "./purchases.service";

export class PurchasesController {
  constructor(private readonly s: PurchasesService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listar(ctxDe(req), parse(listarComprasSchema, req.query)));
  };

  obter = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obter(ctxDe(req), paramId(req)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.criar(ctxDe(req), parse(compraSchema, req.body)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.atualizar(ctxDe(req), paramId(req), parse(compraSchema, req.body)));
  };

  receber = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.receber(ctxDe(req), paramId(req)));
  };
}
