import type { PrismaClient } from "@prisma/client";
import { env } from "../../config/env";
import { BadRequestException, BusinessRuleException, ForbiddenException, NotFoundException, UnauthorizedException } from "../../exceptions";
import { publicarEvento } from "../../infrastructure/outbox";
import { emTransacao } from "../../infrastructure/prisma";
import { money, r2 } from "../../shared/money";
import { assinaturaHmac, compararSeguro } from "../../shared/security";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import type { CobrancaGateway } from "./gateway";
import { cobrancaApi, type CobrancaResposta, type CriarCobrancaDto, type WebhookPagamentoDto } from "./payments.dto";
import { PaymentsRepository } from "./payments.repository";

const VALIDADE_MIN = 30;

export class PaymentsService {
  constructor(private readonly db: PrismaClient, private readonly gateway: CobrancaGateway | null, private readonly repo: PaymentsRepository = new PaymentsRepository(db)) {}

  async criar(ctx: Contexto, d: CriarCobrancaDto): Promise<CobrancaResposta> {
    if (!this.gateway) throw new BusinessRuleException("Multicaixa Express está desativado nesta instalação.");
    const valor = r2(d.valor);
    if (!valor.gt(0)) throw new BadRequestException("O valor deve ser positivo.");
    const expira = new Date(Date.now() + VALIDADE_MIN * 60_000);
    const dados = await this.gateway.criarCobranca({ metodo: d.metodo, valor: valor.toFixed(2), correlacao: ctx.correlationId, expiraEm: expira });
    const c = await emTransacao(this.db, async (tx) => {
      const c = await this.repo.withTx(tx).criar({
        companyId: ctx.companyId, storeId: ctx.storeId, userId: ctx.userId, method: d.metodo, amount: valor.toString(), entity: dados.entidade ?? null, reference: dados.referencia ?? null,
        qrPayload: dados.qrPayload ?? null, gatewayOrigin: this.gateway!.origem, providerChargeId: dados.providerChargeId ?? null, expiresAt: expira,
      });
      await auditar(tx, ctx, { acao: "pagamento.cobranca_criada", entidade: "PaymentCharge", entidadeId: c.id, depois: { metodo: d.metodo, valor: money(valor), origem: c.gatewayOrigin } });
      return c;
    });
    return cobrancaApi(c);
  }

  async obter(ctx: Contexto, id: string): Promise<CobrancaResposta> {
    const c = await this.repo.obter(ctx.companyId, id);
    if (!c) throw new NotFoundException("Cobrança não encontrada.");
    // Expiração "preguiçosa": se passou o prazo sem confirmação, passa a EXPIRADO.
    if (c.status === "PENDENTE" && c.expiresAt < new Date()) return cobrancaApi(await this.repo.marcarExpirada(id));
    return cobrancaApi(c);
  }

  /**
   * Webhook do fornecedor. FORMATO PROVISÓRIO: quando existir contrato real com a Multicaixa/agregador,
   * este método deve ser ajustado ao payload e assinatura oficiais.
   * Duplicados são tolerados (idempotente): um segundo webhook para a mesma cobrança devolve o estado atual.
   */
  async webhook(corpoBruto: string, assinatura: string | undefined, d: WebhookPagamentoDto) {
    const segredo = env().MULTICAIXA_WEBHOOK_SECRET;
    if (!segredo) throw new ForbiddenException("Webhook não configurado.");
    if (!assinatura || !compararSeguro(assinaturaHmac(corpoBruto, segredo), assinatura)) throw new UnauthorizedException("Assinatura inválida.");
    const c = await this.repo.obterPorIdDoFornecedor(d.providerChargeId);
    if (!c) throw new NotFoundException("Cobrança desconhecida.");
    if (d.estado === "FALHADO") {
      await emTransacao(this.db, async (tx) => {
        if (await this.repo.withTx(tx).falharSePendente(c.id)) {
          await publicarEvento(tx, { companyId: c.companyId, tipo: "payment.failed", dedupeKey: `payment.failed:${c.id}`, payload: { chargeId: c.id, storeId: c.storeId, valor: money(c.amount) } });
        }
      });
      return { estado: "FALHADO" };
    }
    return this.confirmar(c.id, c.companyId, "real");
  }

  private async confirmar(id: string, companyId: string, origem: string, ctx?: Contexto): Promise<CobrancaResposta> {
    return emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      // Transição PENDENTE→CONFIRMADO atómica (webhooks duplicados não duplicam efeitos).
      await repo.confirmarSePendente(id, companyId);
      const c = await repo.obterOuFalhar(id);
      if (c.status !== "CONFIRMADO") throw new BusinessRuleException(`Cobrança em estado ${c.status}: não pode ser confirmada.`);
      if (ctx) await auditar(tx, ctx, { acao: "pagamento.confirmado", entidade: "PaymentCharge", entidadeId: id, depois: { origem } });
      return cobrancaApi(c);
    });
  }
}
