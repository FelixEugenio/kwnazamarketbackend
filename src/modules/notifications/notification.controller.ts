import type { Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { ctxDe } from "../../middlewares/auth";
import { BusinessRuleException, InternalException, UnauthorizedException } from "../../exceptions";
import { paramId, parse } from "../../shared/http";
import { assinaturaHmac, compararSeguro } from "../../shared/security";
import { auditar } from "../audit/audit.service";
import type { NotificationDispatcher } from "./notification.dispatcher";
import { arquivarSchema, comunicadoSchema, entregasListaSchema, lidaSchema, listaNotificacoesSchema, preferenciasSchema, webhookEntregaSchema } from "./notification.dto";
import type { NotificationPreferenceService } from "./notification.preferences";
import type { NotificationQueueService } from "./notification.queue";
import type { NotificationService } from "./notification.service";

export interface DepsNotificacoes {
  db: PrismaClient;
  notificacoes: NotificationService;
  preferencias: NotificationPreferenceService;
  dispatcher: NotificationDispatcher;
  fila: NotificationQueueService;
}

/** Notificações do próprio utilizador (sino, contador, histórico). */
export class NotificationController {
  constructor(private readonly d: DepsNotificacoes) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.notificacoes.listar(ctxDe(req), parse(listaNotificacoesSchema, req.query)));
  };

  contarNaoLidas = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.notificacoes.contarNaoLidas(ctxDe(req)));
  };

  marcarTodasLidas = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.notificacoes.marcarTodasLidas(ctxDe(req)));
  };

  marcarLida = async (req: Request, res: Response): Promise<void> => {
    await this.d.notificacoes.marcarLida(ctxDe(req), paramId(req), parse(lidaSchema, req.body ?? {}).lida);
    res.status(204).end();
  };

  arquivar = async (req: Request, res: Response): Promise<void> => {
    await this.d.notificacoes.arquivar(ctxDe(req), paramId(req), parse(arquivarSchema, req.body ?? {}).arquivar);
    res.status(204).end();
  };
}

export class NotificationPreferenceController {
  constructor(private readonly d: DepsNotificacoes) {}

  listar = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.preferencias.listar(ctxDe(req)));
  };

  definir = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.preferencias.definir(ctxDe(req), parse(preferenciasSchema, req.body)));
  };
}

/** Administração dos envios (email/SMS), reprocessamento e comunicados. */
export class NotificationAdminController {
  constructor(private readonly d: DepsNotificacoes) {}

  listarEntregas = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.dispatcher.listarAdmin(ctxDe(req), parse(entregasListaSchema, req.query)));
  };

  metricas = async (req: Request, res: Response): Promise<void> => {
    res.json(await this.d.dispatcher.metricas(ctxDe(req)));
  };

  reprocessarEntrega = async (req: Request, res: Response): Promise<void> => {
    await this.d.dispatcher.reprocessar(ctxDe(req), paramId(req));
    res.status(202).json({ reenfileirada: true });
  };

  reprocessarOutbox = async (req: Request, res: Response): Promise<void> => {
    const ctx = ctxDe(req);
    const id = paramId(req);
    if (!(await this.d.fila.reprocessar(ctx.companyId, id))) throw new BusinessRuleException("Só eventos falhados podem ser reprocessados.");
    await auditar(this.d.db, ctx, { acao: "notificacao.outbox_reprocessada", entidade: "NotificationOutbox", entidadeId: id });
    res.status(202).json({ reenfileirado: true });
  };

  publicarComunicado = async (req: Request, res: Response): Promise<void> => {
    await this.d.notificacoes.publicarComunicado(ctxDe(req), parse(comunicadoSchema, req.body));
    res.status(202).json({ aceite: true });
  };
}

/** Webhooks de entrega (email/SMS): sem JWT, autenticados por assinatura HMAC sobre o corpo bruto. */
export class NotificationWebhookController {
  constructor(private readonly d: Pick<DepsNotificacoes, "dispatcher">) {}

  receber = (canal: "EMAIL" | "SMS") => async (req: Request, res: Response): Promise<void> => {
    const segredo = env().NOTIFICATION_WEBHOOK_SECRET;
    const assinatura = req.header("x-signature");
    if (!segredo) throw new InternalException("Webhook sem segredo configurado.");
    if (!req.rawBody || !assinatura || !compararSeguro(assinaturaHmac(req.rawBody.toString("utf8"), segredo), assinatura)) throw new UnauthorizedException("Assinatura inválida.");
    res.status(200).json(await this.d.dispatcher.processarWebhook(canal, parse(webhookEntregaSchema, req.body)));
  };
}
