import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { AppException } from "../exceptions";
import type { Logger } from "../shared/logger";
import { capturarErro } from "../infrastructure/sentry";

export const naoEncontrado: RequestHandler = (req, res) => {
  res.status(404).json({ erro: { codigo: "ROTA_INEXISTENTE", mensagem: `Rota não encontrada: ${req.method} ${req.path}`, correlationId: req.correlationId } });
};

// Tratamento central: erros esperados (AppException) → resposta limpa; inesperados → 500 genérico,
// registados nos logs e no Sentry SEM expor detalhes internos ao cliente.
export function errorHandler(log: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const correlationId = req.correlationId;
    if (err instanceof AppException) {
      res.status(err.status).json({ erro: { codigo: err.code, mensagem: err.message, detalhes: err.details, correlationId } });
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      res.status(409).json({ erro: { codigo: "CONFLITO", mensagem: "Já existe um registo com estes dados.", correlationId } });
      return;
    }
    // Pool de ligações esgotado (P2024) ou transação sem ligação a tempo (P2028): o servidor está sobrecarregado,
    // não avariado. 503 + Retry-After diz ao cliente (e ao sync offline) para tentar mais tarde.
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2024" || err.code === "P2028")) {
      log.warn({ err: err.code, correlationId, path: req.path, method: req.method }, "base de dados sobrecarregada (pool esgotado)");
      res.setHeader("Retry-After", "2");
      res.status(503).json({ erro: { codigo: "SERVICO_INDISPONIVEL", mensagem: "Servidor ocupado. Tente novamente dentro de instantes.", correlationId } });
      return;
    }
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ erro: { codigo: "JSON_INVALIDO", mensagem: "Corpo do pedido não é JSON válido.", correlationId } });
      return;
    }
    if (err?.type === "entity.too.large") {
      res.status(413).json({ erro: { codigo: "PEDIDO_GRANDE", mensagem: "Corpo do pedido demasiado grande.", correlationId } });
      return;
    }
    log.error({ err, correlationId, path: req.path, method: req.method }, "erro não tratado");
    capturarErro(err, { correlationId, userId: req.ctx?.userId, companyId: req.ctx?.companyId });
    res.status(500).json({ erro: { codigo: "ERRO_INTERNO", mensagem: "Erro interno do servidor.", correlationId } });
  };
}
