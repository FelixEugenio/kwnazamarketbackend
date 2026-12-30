import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { abrirCaixaSchema, fecharCaixaSchema, movimentoManualSchema } from "./cash.dto";
import type { CashService } from "./cash.service";

export class CashController {
  constructor(private readonly s: CashService) {}

  atual = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.atual(ctxDe(req)));
  };

  listarSessoes = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listarSessoes(ctxDe(req)));
  };

  movimentos = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.movimentos(ctxDe(req), paramId(req)));
  };

  abrir = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.abrir(ctxDe(req), parse(abrirCaixaSchema, req.body).fundoInicial));
  };

  fechar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.fechar(ctxDe(req), parse(fecharCaixaSchema, req.body)));
  };

  movimentoManual = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.movimentoManual(ctxDe(req), parse(movimentoManualSchema, req.body)));
  };
}
