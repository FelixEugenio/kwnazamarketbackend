import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { configuracoesSchema } from "./store.dto";
import type { StoreService } from "./store.service";

export class StoreController {
  constructor(private readonly s: StoreService) {}

  obter = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obter(ctxDe(req)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    await this.s.atualizar(ctxDe(req), parse(configuracoesSchema, req.body));
    res.status(204).end();
  };
}
