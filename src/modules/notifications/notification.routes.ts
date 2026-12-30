import { Router } from "express";
import { autenticar, exigirPermissao } from "../../middlewares/auth";
import { asyncHandler } from "../../shared/http";
import {
  NotificationAdminController,
  NotificationController,
  NotificationPreferenceController,
  NotificationWebhookController,
  type DepsNotificacoes,
} from "./notification.controller";

export type { DepsNotificacoes } from "./notification.controller";

/** Rotas do utilizador: /api/v1/notifications */
export function notificationUserRoutes(d: DepsNotificacoes): Router {
  const r = Router();
  const c = new NotificationController(d);
  r.use(autenticar(d.db));
  r.get("/", asyncHandler(c.listar));
  r.get("/unread-count", asyncHandler(c.contarNaoLidas));
  r.patch("/read-all", asyncHandler(c.marcarTodasLidas));
  r.patch("/:id/read", asyncHandler(c.marcarLida));
  r.patch("/:id/archive", asyncHandler(c.arquivar));
  return r;
}

/** Preferências por utilizador, tipo e canal: /api/v1/notification-preferences */
export function notificationPreferenceRoutes(d: DepsNotificacoes): Router {
  const r = Router();
  const c = new NotificationPreferenceController(d);
  r.use(autenticar(d.db));
  r.get("/", asyncHandler(c.listar));
  r.put("/", asyncHandler(c.definir));
  return r;
}

/** Rotas administrativas: /api/v1/admin/... (exigem configuracoes.aceder). */
export function notificationAdminRoutes(d: DepsNotificacoes): Router {
  const r = Router();
  const c = new NotificationAdminController(d);
  r.use(autenticar(d.db), exigirPermissao("configuracoes.aceder"));
  r.get("/notification-deliveries", asyncHandler(c.listarEntregas));
  r.get("/notification-deliveries/metrics", asyncHandler(c.metricas));
  r.post("/notification-deliveries/:id/retry", asyncHandler(c.reprocessarEntrega));
  r.post("/notification-outbox/:id/retry", asyncHandler(c.reprocessarOutbox));
  r.post("/notifications/announcements", asyncHandler(c.publicarComunicado));
  return r;
}

/** Webhooks de entrega (email/SMS): /api/v1/webhooks/email e /sms */
export function notificationWebhookRoutes(d: Pick<DepsNotificacoes, "dispatcher">): Router {
  const r = Router();
  const c = new NotificationWebhookController(d);
  r.post("/email", asyncHandler(c.receber("EMAIL")));
  r.post("/sms", asyncHandler(c.receber("SMS")));
  return r;
}
