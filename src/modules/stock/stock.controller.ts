import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { inventarioSchema, listarMovimentosSchema, movimentoStockSchema, transferenciaStockSchema } from "./stock.dto";
import type { StockService } from "./stock.service";

export class StockController {
  constructor(private readonly s: StockService) {}

  listarMovimentos = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarMovimentos(ctxDe(req), parse(listarMovimentosSchema, req.query)));
  };

  movimentar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.movimentar(ctxDe(req), parse(movimentoStockSchema, req.body)));
  };

  transferir = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.transferir(ctxDe(req), parse(transferenciaStockSchema, req.body)));
  };

  inventario = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.inventario(ctxDe(req), parse(inventarioSchema, req.body)));
  };
}
