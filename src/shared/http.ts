import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodTypeAny, z } from "zod";
import { ValidationException } from "../exceptions";
import { erros } from "./errors";

/** Express 4 não captura promessas rejeitadas: este wrapper encaminha-as para o error handler. */
export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

/** Valida dados com Zod; em caso de erro devolve 400 com os problemas campo a campo. */
export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new ValidationException(r.error.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message })));
  }
  return r.data;
}

export function paramId(req: Request, nome = "id"): string {
  const v = req.params[nome];
  if (!v || !/^[0-9a-fA-F-]{36}$/.test(v)) throw erros.pedidoInvalido(`Parâmetro '${nome}' inválido.`);
  return v;
}

export function ipDe(req: Request): string | undefined {
  return req.ip || undefined;
}
