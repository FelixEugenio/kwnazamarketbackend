import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { criarCobrancaSchema, webhookPagamentoSchema } from "./payments.dto";
import type { PaymentsService } from "./payments.service";

export class PaymentsController {
  constructor(private readonly s: PaymentsService) {}

  criarCobranca = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.criar(ctxDe(req), parse(criarCobrancaSchema, req.body)));
  };

  obterCobranca = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.obter(ctxDe(req), paramId(req)));
  };

  // O webhook recebe o corpo BRUTO (express.raw) para validar a assinatura HMAC antes de o interpretar.
  webhook = async (req: Request, res: Response): Promise<void> => {
    const bruto = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    let json: unknown;
    try {
      json = JSON.parse(bruto);
    } catch {
      res.status(400).json({ erro: { codigo: "JSON_INVALIDO", mensagem: "Corpo inválido.", correlationId: req.correlationId } });
      return;
    }
    res.json(await this.s.webhook(bruto, req.header("x-signature") ?? undefined, parse(webhookPagamentoSchema, json)));
  };
}
