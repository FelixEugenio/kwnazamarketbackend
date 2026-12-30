import type { PrismaClient } from "@prisma/client";
import { BadRequestException, BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import { eViolacaoUnica } from "../../infrastructure/prisma";
import { D, money } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import {
  ajusteApi, faltaApi, feriasApi, folgaApi, horaExtraApi,
} from "./hr.dto";
import type { z } from "zod";
import type {
  listarAjustesSchema, listarFeriasSchema, listarPeriodoSchema, marcarFeriasSchema, registarAjusteSchema, registarFaltaSchema, registarFolgaSchema, registarHoraExtraSchema,
} from "./hr.dto";
import { HrRepository } from "./hr.repository";
import type { HrService } from "./hr.service";
import { conjuntoFeriados, direitoFerias, diasUteis, intervalosSobrepoem, iso, motivoFalta, paraData } from "./hr.rules";

type MarcarFerias = z.infer<typeof marcarFeriasSchema>;
type ListarFerias = z.infer<typeof listarFeriasSchema>;
type RegistarFalta = z.infer<typeof registarFaltaSchema>;
type Periodo = z.infer<typeof listarPeriodoSchema>;
type RegistarFolga = z.infer<typeof registarFolgaSchema>;
type RegistarHoraExtra = z.infer<typeof registarHoraExtraSchema>;
type RegistarAjuste = z.infer<typeof registarAjusteSchema>;
type ListarAjustes = z.infer<typeof listarAjustesSchema>;

/** Férias, faltas, folgas, horas extra e ajustes salariais. */
export class HrAttendanceService {
  constructor(private readonly db: PrismaClient, private readonly rh: HrService, private readonly repo: HrRepository = new HrRepository(db)) {}

  /** Depois de uma folha ser fechada, os lançamentos desse mês deixam de poder mudar (o recibo já é um documento). */
  private async garantirMesesAbertos(companyId: string, inicio: string, fim: string): Promise<void> {
    let a = Number(inicio.slice(0, 4));
    let m = Number(inicio.slice(5, 7));
    const af = Number(fim.slice(0, 4));
    const mf = Number(fim.slice(5, 7));
    while (a < af || (a === af && m <= mf)) {
      const folha = await this.repo.obterFolhaDoMes(companyId, a, m);
      if (folha && folha.status !== "RASCUNHO") throw new ConflictException(`A folha de ${String(m).padStart(2, "0")}/${a} já está fechada: não pode alterar lançamentos desse mês.`);
      if (++m > 12) { m = 1; a++; }
    }
  }

  private intervalo(inicio: string, fim: string): void {
    if (fim < inicio) throw new BadRequestException("A data final é anterior à inicial.");
  }

  // ---------------------------------------------------------------- Férias
  async marcarFerias(ctx: Contexto, d: MarcarFerias) {
    this.intervalo(d.inicio, d.fim);
    const f = await this.rh.obter(ctx.companyId, d.funcionarioId);
    if (!f.active) throw new BusinessRuleException("O funcionário está cessado.");
    if (d.inicio.slice(0, 4) !== d.fim.slice(0, 4)) throw new BusinessRuleException("Uma marcação não pode atravessar dois anos: divida-a em duas.");
    if (d.inicio < iso(f.admissionDate)) throw new BusinessRuleException("As férias começam antes da admissão.");
    const ano = Number(d.inicio.slice(0, 4));
    const p = await this.rh.parametros(ctx.companyId);
    const dias = diasUteis(d.inicio, d.fim, conjuntoFeriados(d.inicio, d.fim, p.feriadosExtra));
    if (dias === 0) throw new BusinessRuleException("O período não tem dias úteis.");
    const ativas = await this.repo.feriasAtivas(ctx.companyId, f.id, ano);
    if (ativas.some((a) => intervalosSobrepoem({ inicio: iso(a.startDate), fim: iso(a.endDate) }, d))) throw new ConflictException("O período sobrepõe outra marcação de férias.");
    const direito = direitoFerias(ano, iso(f.admissionDate), p, f.extraLeaveDays);
    const usados = ativas.reduce((s, a) => s + a.workingDays, 0);
    if (usados + dias > direito) throw new BusinessRuleException(`Saldo insuficiente: direito de ${direito} dias úteis, já marcados ${usados}, pedidos ${dias}.`, { direito, usados, pedidos: dias });
    const nova = await this.repo.criarFerias({ companyId: ctx.companyId, employeeId: f.id, year: ano, startDate: paraData(d.inicio), endDate: paraData(d.fim), workingDays: dias, notes: d.obs, requestedBy: ctx.userId });
    await auditar(this.db, ctx, { acao: "rh.ferias.pedidas", entidade: "HrLeave", entidadeId: nova.id, depois: { funcionario: f.code, inicio: d.inicio, fim: d.fim, dias } });
    const todas = [...ativas, nova];
    const avisos: string[] = [];
    if (todas.length > 2) avisos.push("Mais de 2 períodos de férias no ano: a lei limita o fracionamento (a validar).");
    if (todas.length > 1 && !todas.some((t) => t.workingDays >= 15)) avisos.push("Nenhum período tem pelo menos 15 dias úteis (regra de fracionamento, a validar).");
    return { ...feriasApi({ ...nova, employee: { name: f.name, code: f.code } }), avisos };
  }

  async listarFerias(ctx: Contexto, q: ListarFerias) {
    const { itens, total } = await this.repo.listarFerias(ctx.companyId, q, q);
    return paginado(itens.map(feriasApi), total, q);
  }

  private async feriasPorId(ctx: Contexto, id: string) {
    const f = await this.repo.obterFerias(ctx.companyId, id);
    if (!f) throw new NotFoundException("Marcação de férias não encontrada.");
    return f;
  }

  async aprovarFerias(ctx: Contexto, id: string, nota: string) {
    const f = await this.feriasPorId(ctx, id);
    if (f.status !== "PEDIDA") throw new BusinessRuleException("Só é possível aprovar pedidos pendentes.");
    // O subsídio de férias paga-se uma vez por ano, com a primeira marcação aprovada.
    const outras = await this.repo.feriasAtivas(ctx.companyId, f.employeeId, f.year);
    const jaTem = outras.some((o) => o.id !== f.id && o.status === "APROVADA" && o.paysSubsidy);
    await this.garantirMesesAbertos(ctx.companyId, iso(f.startDate), iso(f.startDate));
    const novo = await this.repo.atualizarFerias(id, { status: "APROVADA", paysSubsidy: !jaTem, decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: nota });
    await auditar(this.db, ctx, { acao: "rh.ferias.aprovadas", entidade: "HrLeave", entidadeId: id, depois: { pagaSubsidio: !jaTem } });
    return feriasApi(novo);
  }

  async rejeitarFerias(ctx: Contexto, id: string, nota: string) {
    const f = await this.feriasPorId(ctx, id);
    if (f.status !== "PEDIDA") throw new BusinessRuleException("Só é possível rejeitar pedidos pendentes.");
    const novo = await this.repo.atualizarFerias(id, { status: "REJEITADA", decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: nota });
    await auditar(this.db, ctx, { acao: "rh.ferias.rejeitadas", entidade: "HrLeave", entidadeId: id, depois: { nota } });
    return feriasApi(novo);
  }

  async cancelarFerias(ctx: Contexto, id: string, nota: string) {
    const f = await this.feriasPorId(ctx, id);
    if (f.status !== "PEDIDA" && f.status !== "APROVADA") throw new BusinessRuleException("Esta marcação já não pode ser cancelada.");
    if (f.status === "APROVADA") await this.garantirMesesAbertos(ctx.companyId, iso(f.startDate), iso(f.startDate));
    const novo = await this.repo.atualizarFerias(id, { status: "CANCELADA", paysSubsidy: false, decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: nota });
    // Se esta marcação levava o subsídio, passa para a próxima aprovada do ano cujo mês ainda esteja aberto.
    if (f.paysSubsidy) {
      const restantes = (await this.repo.feriasAtivas(ctx.companyId, f.employeeId, f.year)).filter((o) => o.status === "APROVADA" && o.id !== id);
      for (const r of restantes) {
        const folha = await this.repo.obterFolhaDoMes(ctx.companyId, f.year, r.startDate.getUTCMonth() + 1);
        if (!folha || folha.status === "RASCUNHO") {
          await this.repo.atualizarFerias(r.id, { paysSubsidy: true });
          break;
        }
      }
    }
    await auditar(this.db, ctx, { acao: "rh.ferias.canceladas", entidade: "HrLeave", entidadeId: id, depois: { nota } });
    return feriasApi(novo);
  }

  // ---------------------------------------------------------------- Faltas
  async registarFalta(ctx: Contexto, d: RegistarFalta) {
    this.intervalo(d.inicio, d.fim);
    const f = await this.rh.obter(ctx.companyId, d.funcionarioId);
    const motivo = motivoFalta(d.motivo);
    if (!motivo) throw new BadRequestException("Motivo de falta desconhecido. Consulte /hr/absence-reasons.");
    if (d.inicio < iso(f.admissionDate)) throw new BusinessRuleException("A falta é anterior à admissão.");
    await this.garantirMesesAbertos(ctx.companyId, d.inicio, d.fim);
    const p = await this.rh.parametros(ctx.companyId);
    const dias = diasUteis(d.inicio, d.fim, conjuntoFeriados(d.inicio, d.fim, p.feriadosExtra));
    if (dias === 0) throw new BusinessRuleException("O período não tem dias úteis.");
    const existentes = await this.repo.faltasDoFuncionarioNoPeriodo(ctx.companyId, f.id, d.inicio, d.fim);
    if (existentes.length) throw new ConflictException("Já existe uma falta registada nesse período.");
    const falta = await this.repo.criarFalta({
      companyId: ctx.companyId, employeeId: f.id, startDate: paraData(d.inicio), endDate: paraData(d.fim), days: dias, reasonCode: motivo.codigo, justified: motivo.justificada,
      paid: d.paga ?? motivo.remuneradaPorOmissao, notes: d.obs, documentRef: d.documento, createdBy: ctx.userId,
    });
    await auditar(this.db, ctx, { acao: "rh.falta.registada", entidade: "HrAbsence", entidadeId: falta.id, depois: { funcionario: f.code, motivo: motivo.codigo, dias, paga: falta.paid } });
    const avisos: string[] = [];
    if (motivo.limiteDias !== null && dias > motivo.limiteDias) avisos.push(`O motivo "${motivo.descricao}" prevê até ${motivo.limiteDias} dia(s) úteis (a validar): o excedente pode ser injustificado.`);
    if (motivo.justificada && !d.documento) avisos.push("Falta justificada sem referência a documento comprovativo.");
    return { ...faltaApi({ ...falta, employee: { name: f.name, code: f.code } }), avisos };
  }

  async listarFaltas(ctx: Contexto, q: Periodo) {
    const { itens, total } = await this.repo.listarFaltas(ctx.companyId, { funcionarioId: q.funcionarioId, de: q.de, ate: q.ate }, q);
    return paginado(itens.map(faltaApi), total, q);
  }

  async apagarFalta(ctx: Contexto, id: string): Promise<void> {
    const f = await this.repo.obterFalta(ctx.companyId, id);
    if (!f) throw new NotFoundException("Falta não encontrada.");
    await this.garantirMesesAbertos(ctx.companyId, iso(f.startDate), iso(f.endDate));
    await this.repo.apagarFalta(id);
    await auditar(this.db, ctx, { acao: "rh.falta.apagada", entidade: "HrAbsence", entidadeId: id });
  }

  // ---------------------------------------------------------------- Folgas
  async registarFolga(ctx: Contexto, d: RegistarFolga) {
    const f = await this.rh.obter(ctx.companyId, d.funcionarioId);
    try {
      const folga = await this.repo.criarFolga({ companyId: ctx.companyId, employeeId: f.id, date: paraData(d.data), kind: d.tipo, notes: d.obs, createdBy: ctx.userId });
      await auditar(this.db, ctx, { acao: "rh.folga.registada", entidade: "HrDayOff", entidadeId: folga.id, depois: { funcionario: f.code, data: d.data } });
      return folgaApi({ ...folga, employee: { name: f.name, code: f.code } });
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe uma folga nesse dia para o funcionário.");
      throw e;
    }
  }

  async listarFolgas(ctx: Contexto, q: Periodo) {
    const { itens, total } = await this.repo.listarFolgas(ctx.companyId, { funcionarioId: q.funcionarioId, de: q.de, ate: q.ate }, q);
    return paginado(itens.map(folgaApi), total, q);
  }

  async apagarFolga(ctx: Contexto, id: string): Promise<void> {
    if (!(await this.repo.obterFolga(ctx.companyId, id))) throw new NotFoundException("Folga não encontrada.");
    await this.repo.apagarFolga(id);
    await auditar(this.db, ctx, { acao: "rh.folga.apagada", entidade: "HrDayOff", entidadeId: id });
  }

  // ---------------------------------------------------------------- Horas extra
  async registarHoraExtra(ctx: Contexto, d: RegistarHoraExtra) {
    const f = await this.rh.obter(ctx.companyId, d.funcionarioId);
    await this.garantirMesesAbertos(ctx.companyId, d.data, d.data);
    const p = await this.rh.parametros(ctx.companyId);
    // Num sábado, domingo ou feriado o trabalho conta sempre como trabalho em descanso/feriado.
    const util = diasUteis(d.data, d.data, conjuntoFeriados(d.data, d.data, p.feriadosExtra)) === 1;
    const tipo = util ? d.tipo : "DESCANSO_FERIADO";
    const h = await this.repo.criarHoraExtra({ companyId: ctx.companyId, employeeId: f.id, date: paraData(d.data), hours: String(d.horas), kind: tipo, notes: d.obs, createdBy: ctx.userId });
    await auditar(this.db, ctx, { acao: "rh.horaextra.registada", entidade: "HrOvertime", entidadeId: h.id, depois: { funcionario: f.code, data: d.data, horas: d.horas, tipo } });
    return horaExtraApi({ ...h, employee: { name: f.name, code: f.code } });
  }

  async listarHorasExtra(ctx: Contexto, q: Periodo) {
    const { itens, total } = await this.repo.listarHorasExtra(ctx.companyId, { funcionarioId: q.funcionarioId, de: q.de, ate: q.ate }, q);
    return paginado(itens.map(horaExtraApi), total, q);
  }

  async apagarHoraExtra(ctx: Contexto, id: string): Promise<void> {
    const h = await this.repo.obterHoraExtra(ctx.companyId, id);
    if (!h) throw new NotFoundException("Registo não encontrado.");
    await this.garantirMesesAbertos(ctx.companyId, iso(h.date), iso(h.date));
    await this.repo.apagarHoraExtra(id);
    await auditar(this.db, ctx, { acao: "rh.horaextra.apagada", entidade: "HrOvertime", entidadeId: id });
  }

  // ---------------------------------------------------------------- Ajustes (prémios, adiantamentos, descontos)
  async registarAjuste(ctx: Contexto, d: RegistarAjuste) {
    const f = await this.rh.obter(ctx.companyId, d.funcionarioId);
    if (D(d.valor).lte(0)) throw new BadRequestException("O valor deve ser positivo.");
    await this.garantirMesesAbertos(ctx.companyId, `${d.ano}-${String(d.mes).padStart(2, "0")}-01`, `${d.ano}-${String(d.mes).padStart(2, "0")}-01`);
    const a = await this.repo.criarAjuste({ companyId: ctx.companyId, employeeId: f.id, year: d.ano, month: d.mes, type: d.tipo, description: d.descricao, amount: d.valor, taxable: d.tipo === "PROVENTO" ? d.tributavel : false, createdBy: ctx.userId });
    await auditar(this.db, ctx, { acao: "rh.ajuste.registado", entidade: "HrAdjustment", entidadeId: a.id, depois: { funcionario: f.code, tipo: d.tipo, valor: money(d.valor), mes: `${d.ano}-${d.mes}` } });
    return ajusteApi({ ...a, employee: { name: f.name, code: f.code } });
  }

  async listarAjustes(ctx: Contexto, q: ListarAjustes) {
    const { itens, total } = await this.repo.listarAjustes(ctx.companyId, q, q);
    return paginado(itens.map(ajusteApi), total, q);
  }

  async apagarAjuste(ctx: Contexto, id: string): Promise<void> {
    const a = await this.repo.obterAjuste(ctx.companyId, id);
    if (!a) throw new NotFoundException("Ajuste não encontrado.");
    const dia = `${a.year}-${String(a.month).padStart(2, "0")}-01`;
    await this.garantirMesesAbertos(ctx.companyId, dia, dia);
    await this.repo.apagarAjuste(id);
    await auditar(this.db, ctx, { acao: "rh.ajuste.apagado", entidade: "HrAdjustment", entidadeId: id });
  }
}
