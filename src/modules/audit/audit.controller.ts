import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { listarAuditoriaSchema } from "./audit.dto";
import type { AuditService } from "./audit.service";

// Controller: valida o pedido, chama a lógica e devolve a resposta HTTP. Sem regras de negócio.
export class AuditController {
  constructor(private readonly s: AuditService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listar(ctxDe(req), parse(listarAuditoriaSchema, req.query)));
  };
}
