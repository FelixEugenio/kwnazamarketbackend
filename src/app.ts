import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";
import * as Sentry from "@sentry/node";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env";
import type { Container } from "./container";
import { autenticar, ctxDe } from "./middlewares/auth";
import { correlationId } from "./middlewares/context";
import { errorHandler, naoEncontrado } from "./middlewares/errorHandler";
import { configurarRateLimit, limiteGeral } from "./middlewares/rateLimit";
import { sentryAtivo } from "./infrastructure/sentry";
import { openApiDocument } from "./docs/openapi";
import { auditRoutes } from "./modules/audit/audit.routes";
import { authRoutes } from "./modules/auth/auth.routes";
import { cashRoutes } from "./modules/cash/cash.routes";
import { catalogRoutes } from "./modules/catalog/catalog.routes";
import { expensesRoutes } from "./modules/expenses/expenses.routes";
import { hrRoutes } from "./modules/hr/hr.routes";
import { healthRoutes } from "./modules/health/health.routes";
import { notificationAdminRoutes, notificationPreferenceRoutes, notificationUserRoutes, notificationWebhookRoutes } from "./modules/notifications/notification.routes";
import { partiesRoutes } from "./modules/parties/parties.routes";
import { paymentsRoutes } from "./modules/payments/payments.routes";
import { purchasesRoutes } from "./modules/purchases/purchases.routes";
import { reportsRoutes } from "./modules/reports/reports.routes";
import { salesRoutes } from "./modules/sales/sales.routes";
import { storeRoutes } from "./modules/store/store.routes";
import { stockRoutes } from "./modules/stock/stock.routes";
import { syncRoutes } from "./modules/sync/sync.routes";
import { usersRoutes } from "./modules/users/users.routes";
import { asyncHandler } from "./shared/http";

export function criarApp(c: Container): Express {
  const e = env();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", e.TRUST_PROXY);

  // Correlation id primeiro: todos os logs e erros do pedido partilham o mesmo identificador.
  app.use(correlationId);
  app.use(pinoHttp({ logger: c.log, genReqId: (req) => (req as express.Request).correlationId, autoLogging: { ignore: (req) => req.url === "/health" || req.url === "/ready" }, serializers: { req: (r) => ({ id: r.id, method: r.method, url: String(r.url).split("?")[0] }) } }));

  // Cabeçalhos de segurança + CORS por ambiente (lista explícita de origens).
  app.use(helmet());
  const origens = e.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
  app.use(cors({ origin: (origin, cb) => cb(null, !origin || origens.includes(origin)), credentials: false, maxAge: 600 }));

  // O corpo bruto é guardado porque os webhooks assinam os bytes exatos recebidos.
  app.use(express.json({ limit: "1mb", verify: (req, _res, buf) => { (req as express.Request).rawBody = buf; } }));
  app.use(healthRoutes(c.db));

  // O rate limit usa o Redis (se existir) para partilhar contadores entre instâncias.
  configurarRateLimit(c.redis);
  const api = express.Router();
  api.use(limiteGeral());
  api.use("/auth", authRoutes(c.db, c.auth));
  api.use("/users", usersRoutes(c.db, c.users));
  api.use("/payments", paymentsRoutes(c.db, c.pagamentos));
  api.use("/stock", stockRoutes(c.db, c.stock));
  api.use("/cash", cashRoutes(c.db, c.caixa));
  api.use("/sales", salesRoutes(c.db, c.vendas));
  api.use("/purchases", purchasesRoutes(c.db, c.compras));
  api.use("/expenses", expensesRoutes(c.db, c.despesas));
  api.use("/hr", hrRoutes(c.db, c.rh, c.rhPresencas, c.folhaSalarial));
  api.use("/reports", reportsRoutes(c.db, c.relatorios));
  api.use("/audit-logs", auditRoutes(c.db, c.auditoria));
  api.use("/sync", syncRoutes(c.db, c.sync));
  const dn = { db: c.db, notificacoes: c.notificacoes, preferencias: c.preferencias, dispatcher: c.dispatcher, fila: c.fila };
  api.use("/notifications", notificationUserRoutes(dn));
  api.use("/notification-preferences", notificationPreferenceRoutes(dn));
  api.use("/admin", notificationAdminRoutes(dn));
  api.use("/webhooks", notificationWebhookRoutes(dn));
  // Configuração da loja/empresa (GET para qualquer utilizador autenticado; PUT exige permissão).
  api.use("/store", storeRoutes(c.db));
  // Catálogo e entidades comerciais: cada router é montado no seu próprio prefixo.
  const catalogo = catalogRoutes(c.db, c.catalogo);
  api.use("/products", catalogo.produtos);
  api.use("/categories", catalogo.categorias);
  api.use("/tax-rates", catalogo.taxas);
  const partes = partiesRoutes(c.db, c.partes);
  api.use("/customers", partes.clientes);
  api.use("/suppliers", partes.fornecedores);
  app.use("/api/v1", api);

  // Documentação interativa da API (OpenAPI 3).
  app.get("/openapi.json", (_req, res) => res.json(openApiDocument));
  app.use("/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument));

  app.use(naoEncontrado);
  // O Sentry só observa (tracing/contexto); o envio de erros é feito com tags no errorHandler.
  if (sentryAtivo()) Sentry.setupExpressErrorHandler(app, { shouldHandleError: () => false });
  app.use(errorHandler(c.log));
  return app;
}
