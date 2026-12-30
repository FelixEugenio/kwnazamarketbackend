import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { paramId, parse } from "../../shared/http";
import { atualizarUtilizadorSchema, criarUtilizadorSchema, definirPermissoesSchema, papelSchema, redefinirPasswordSchema } from "./users.dto";
import type { UsersService } from "./users.service";

export class UsersController {
  constructor(private readonly s: UsersService) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.listar(ctxDe(req)));
  };

  criar = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(await this.s.criar(ctxDe(req), parse(criarUtilizadorSchema, req.body)));
  };

  atualizar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.atualizar(ctxDe(req), paramId(req), parse(atualizarUtilizadorSchema, req.body)));
  };

  redefinirPassword = async (req: Request, res: Response): Promise<void> => {
    await this.s.redefinirPassword(ctxDe(req), paramId(req), parse(redefinirPasswordSchema, req.body).password);
    res.status(204).end();
  };

  permissoes = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.s.permissoes(ctxDe(req)));
  };

  definirPermissoes = async (req: Request, res: Response): Promise<void> => {
    await this.s.definirPermissoes(ctxDe(req), parse(papelSchema, req.params.papel), parse(definirPermissoesSchema, req.body).permissoes);
    res.status(204).end();
  };
}
