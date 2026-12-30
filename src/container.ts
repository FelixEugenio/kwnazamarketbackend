import type { PrismaClient } from "@prisma/client";
import type { Redis } from "ioredis";
import { env } from "./config/env";
import { MemoryCache, RedisCache, SemCache, type Cache } from "./infrastructure/cache";
import { BullEmailQueue, type EmailQueue } from "./infrastructure/emailQueue";
import { criarImageStorage, type ImageStorage } from "./infrastructure/imageStorage";
import { redisConfigurado, redisPartilhado } from "./infrastructure/redis";
import type { Logger } from "./shared/logger";
import { AuditRepository } from "./modules/audit/audit.repository";
import { AuditService } from "./modules/audit/audit.service";
import { AuthService } from "./modules/auth/auth.service";
import { CashService } from "./modules/cash/cash.service";
import { CatalogRepository } from "./modules/catalog/catalog.repository";
import { CatalogService } from "./modules/catalog/catalog.service";
import { ExpensesService } from "./modules/expenses/expenses.service";
import { HrAttendanceService } from "./modules/hr/hr.attendance.service";
import { HrService } from "./modules/hr/hr.service";
import { PayrollService } from "./modules/hr/payroll.service";
import { EmailNotificationChannel, InternalNotificationChannel, SmsNotificationChannel } from "./modules/notifications/channels";
import { NotificationAuditService } from "./modules/notifications/notification.audit";
import { NotificationDispatcher } from "./modules/notifications/notification.dispatcher";
import { NotificationPreferenceService } from "./modules/notifications/notification.preferences";
import { NotificationQueueService } from "./modules/notifications/notification.queue";
import { NotificationScheduler } from "./modules/notifications/notification.scheduler";
import { NotificationService } from "./modules/notifications/notification.service";
import { NotificationTemplateService } from "./modules/notifications/notification.templates";
import { criarEmailProvider, criarSmsProvider, type EmailProvider, type SmsProvider } from "./modules/notifications/providers";
import { criarGateway, type CobrancaGateway } from "./modules/payments/gateway";
import { PartiesService } from "./modules/parties/parties.service";
import { PaymentsService } from "./modules/payments/payments.service";
import { PurchasesService } from "./modules/purchases/purchases.service";
import { ReportsService } from "./modules/reports/reports.service";
import { SalesService } from "./modules/sales/sales.service";
import { StockService } from "./modules/stock/stock.service";
import { SyncService } from "./modules/sync/sync.service";
import { UsersService } from "./modules/users/users.service";

export interface Substituicoes {
  email?: EmailProvider;
  sms?: SmsProvider;
  gateway?: CobrancaGateway | null;
  /** Cliente Redis (null = sem Redis: cache em memória e rate limit em memória). */
  redis?: Redis | null;
  cache?: Cache;
  /** Armazenamento de imagens (testes passam um duplo de teste). */
  imagens?: ImageStorage;
  /** Fila de emails; null = envio direto. undefined = BullMQ se houver REDIS_URL. */
  filaEmail?: EmailQueue | null;
}

/**
 * Composição das dependências (Injeção de Dependências "manual"): um único sítio decide que
 * implementação concreta usa cada interface. Os testes passam duplos de teste aqui.
 */
export function criarContainer(db: PrismaClient, log: Logger, sub: Substituicoes = {}) {
  const e = env();
  // "gateway: null" explícito significa Multicaixa desativado; undefined = usar a configuração.
  const gateway = sub.gateway === undefined ? criarGateway() : sub.gateway;
  const emailProvider = sub.email ?? criarEmailProvider(e);
  const smsProvider = sub.sms ?? criarSmsProvider(e);

  // Redis é opcional: sem REDIS_URL a cache fica em memória e o rate limit por processo.
  const redis = sub.redis === undefined ? redisPartilhado(log) : sub.redis;
  const cache: Cache = sub.cache ?? (!e.CACHE_ENABLED ? new SemCache() : redis ? new RedisCache(redis, e.REDIS_PREFIX, log) : new MemoryCache());

  const filaEmail: EmailQueue | null = sub.filaEmail !== undefined ? sub.filaEmail : e.EMAIL_QUEUE_ENABLED && redisConfigurado() ? new BullEmailQueue(log) : null;
  const imagens: ImageStorage = sub.imagens ?? criarImageStorage(e, log);

  const templates = new NotificationTemplateService(db);
  const auditoriaNotificacoes = new NotificationAuditService();
  const notificacoes = new NotificationService(db, templates, auditoriaNotificacoes);
  const preferencias = new NotificationPreferenceService(db);
  const dispatcher = new NotificationDispatcher(
    db,
    { INTERNAL: new InternalNotificationChannel(), EMAIL: new EmailNotificationChannel(emailProvider), SMS: new SmsNotificationChannel(smsProvider) },
    templates,
    auditoriaNotificacoes,
    log,
    filaEmail,
  );
  const fila = new NotificationQueueService(db, notificacoes, log);
  const agendador = new NotificationScheduler(db, log);

  const pagamentos = new PaymentsService(db, gateway);
  const vendas = new SalesService(db);
  const catalogo = new CatalogService(db, new CatalogRepository(db), cache, imagens);
  const despesas = new ExpensesService(db);
  const rh = new HrService(db);
  const rhPresencas = new HrAttendanceService(db, rh);
  const folhaSalarial = new PayrollService(db, rh);
  const sync = new SyncService(db, vendas, despesas, catalogo, notificacoes, preferencias, log);

  return {
    db, log, emailProvider, smsProvider, gateway, redis, cache, imagens, filaEmail,
    auditoria: new AuditService(new AuditRepository(db)),
    auth: new AuthService(db),
    users: new UsersService(db),
    catalogo, partes: new PartiesService(db), stock: new StockService(db), caixa: new CashService(db),
    pagamentos, vendas, compras: new PurchasesService(db), despesas, relatorios: new ReportsService(db),
    rh, rhPresencas, folhaSalarial,
    sync, notificacoes, preferencias, dispatcher, fila, agendador,
  };
}
export type Container = ReturnType<typeof criarContainer>;
