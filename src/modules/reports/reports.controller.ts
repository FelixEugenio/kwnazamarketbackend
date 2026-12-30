import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { periodoSchema } from "./reports.dto";
import type { ReportsService } from "./reports.service";

export class ReportsController {
  constructor(private readonly s: ReportsService) {}

  resumo = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.resumo(ctxDe(req), parse(periodoSchema, req.query)));
  };

  maisVendidos = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.maisVendidos(ctxDe(req), parse(periodoSchema, req.query)));
  };

  vendasPorDia = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.vendasPorDia(ctxDe(req), parse(periodoSchema, req.query)));
  };

  stockBaixo = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.stockBaixo(ctxDe(req)));
  };
}
