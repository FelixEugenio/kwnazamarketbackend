import type { Request, Response } from "express";
import { ctxDe } from "../../middlewares/auth";
import { parse } from "../../shared/http";
import { loginSchema, mudarSchema, refreshSchema } from "./auth.dto";
import type { AuthService } from "./auth.service";

export class AuthController {
  constructor(private readonly service: AuthService) {}

  // Dados do pedido que interessam à segurança/auditoria (IP, browser, correlation id).
  private origem(req: Request) {
    return { ip: req.ip, userAgent: req.header("user-agent") ?? undefined, correlationId: req.correlationId };
  }

  login = async (req: Request, res: Response): Promise<void> => {
    const b = parse(loginSchema, req.body);
    res.json(await this.service.login(b.email, b.password, this.origem(req)));
  };

  renovar = async (req: Request, res: Response): Promise<void> => {
    const b = parse(refreshSchema, req.body);
    res.json({ sessao: await this.service.renovar(b.refreshToken, this.origem(req)) });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    await this.service.terminar(ctxDe(req).sessionFamilyId);
    res.status(204).end();
  };

  logoutTodas = async (req: Request, res: Response): Promise<void> => {
    await this.service.terminarTodas(ctxDe(req).userId);
    res.status(204).end();
  };

  alterarPalavraPasse = async (req: Request, res: Response): Promise<void> => {
    const b = parse(mudarSchema, req.body);
    await this.service.alterarPalavraPasse(ctxDe(req).userId, b.passwordAtual, b.passwordNova, this.origem(req));
    res.status(204).end();
  };

  eu = async (req: Request, res: Response): Promise<void> => {
    const ctx = ctxDe(req);
    res.json({ utilizador: await this.service.perfil(ctx.userId), permissoes: ctx.papel === "administrador" ? ["*"] : Array.from(ctx.permissoes) });
  };
}
