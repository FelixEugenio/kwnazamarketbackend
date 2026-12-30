import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { anularSchema, listarVendasSchema, reciboSchema, vendaSchema } from "./sales.dto";
import type { SalesService } from "./sales.service";

export class SalesController {
  constructor(private readonly s: SalesService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listar(ctxDe(req), parse(listarVendasSchema, req.query)));
  };

  obter = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obter(ctxDe(req), paramId(req)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    const venda = await this.s.criar(ctxDe(req), parse(vendaSchema, req.body));
    // 201 na primeira vez; 200 se foi um pedido repetido (idempotência).
    res.status(venda.repetida ? 200 : 201).json(venda);
  };

  registarRecibo = async (req: Request, res: Response): Promise<void> => {
    const recibo = await this.s.registarRecibo(ctxDe(req), paramId(req), parse(reciboSchema, req.body));
    res.status(recibo.repetida ? 200 : 201).json(recibo);
  };

  anular = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.anular(ctxDe(req), paramId(req), parse(anularSchema, req.body).motivo));
  };
}
