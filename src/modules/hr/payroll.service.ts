import type { PrismaClient } from "@prisma/client";
import { BusinessRuleException, ConflictException, NotFoundException } from "../../exceptions";
import { eViolacaoUnica, emTransacao, type Tx } from "../../infrastructure/prisma";
import { D, money } from "../../shared/money";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import { folhaApi, reciboApi, type SnapshotRecibo } from "./hr.dto";
import type { FuncionarioModelo, NovoReciboModelo } from "./hr.model";
import { fundirParametros, type HrParametros } from "./hr.parametros";
import { HrRepository } from "./hr.repository";
import type { HrService } from "./hr.service";
import { calcularRecibo, conjuntoFeriados, diasUteis, iso, mesesTrabalhadosNoAno, proporcaoDoMes } from "./hr.rules";

function limitesDoMes(ano: number, mes: number): { inicio: string; fim: string } {
  const dias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const mm = String(mes).padStart(2, "0");
  return { inicio: `${ano}-${mm}-01`, fim: `${ano}-${mm}-${String(dias).padStart(2, "0")}` };
}

/** Processamento salarial mensal: cria a folha (rascunho), recalcula, fecha (numera os recibos) e marca como paga. */
export class PayrollService {
  constructor(private readonly db: PrismaClient, private readonly rh: HrService, private readonly repo: HrRepository = new HrRepository(db)) {}

  private async carregarFolha(ctx: Contexto, id: string) {
    const f = await this.repo.obterFolha(ctx.companyId, id);
    if (!f) throw new NotFoundException("Folha salarial não encontrada.");
    return f;
  }

  /** Calcula os recibos do mês para todos os funcionários com contrato em vigor. */
  private async calcularRecibos(repo: HrRepository, ctx: Contexto, runId: string, ano: number, mes: number, p: HrParametros, validado: boolean): Promise<NovoReciboModelo[]> {
    const { inicio, fim } = limitesDoMes(ano, mes);
    const empresa = (await repo.obterEmpresa(ctx.companyId)) ?? { name: "", legalName: "", nif: "", address: "" };
    const funcionarios = await repo.funcionariosDoMes(ctx.companyId, inicio, fim);
    const feriados = conjuntoFeriados(inicio, fim, p.feriadosExtra);
    const out: NovoReciboModelo[] = [];
    for (const f of funcionarios) {
      const prop = proporcaoDoMes(ano, mes, iso(f.admissionDate), f.terminationDate ? iso(f.terminationDate) : null, p.divisorDiario);
      if (prop <= 0) continue;
      out.push(await this.reciboDoFuncionario(repo, ctx, runId, f, ano, mes, prop, p, validado, empresa, { inicio, fim }, feriados));
    }
    return out;
  }

  private async reciboDoFuncionario(
    repo: HrRepository, ctx: Contexto, runId: string, f: FuncionarioModelo, ano: number, mes: number, prop: number, p: HrParametros, validado: boolean,
    empresa: { name: string; legalName: string; nif: string; address: string }, lim: { inicio: string; fim: string }, feriados: ReadonlySet<string>,
  ): Promise<NovoReciboModelo> {
    // Faltas que descontam: só as não pagas, contadas em dias úteis dentro do mês.
    const faltas = await repo.faltasDoFuncionarioNoPeriodo(ctx.companyId, f.id, lim.inicio, lim.fim);
    let diasFalta = 0;
    for (const x of faltas) {
      if (x.paid) continue;
      const de = iso(x.startDate) > lim.inicio ? iso(x.startDate) : lim.inicio;
      const ate = iso(x.endDate) < lim.fim ? iso(x.endDate) : lim.fim;
      diasFalta += diasUteis(de, ate, feriados);
    }
    const extras = await repo.horasExtraNoPeriodo(ctx.companyId, f.id, lim.inicio, lim.fim);
    const horasNormais = extras.filter((h) => h.kind === "NORMAL").reduce((s, h) => s + Number(h.hours), 0);
    const horasDF = extras.filter((h) => h.kind !== "NORMAL").reduce((s, h) => s + Number(h.hours), 0);
    const acumuladas = await repo.horasExtraNormaisAteMes(ctx.companyId, f.id, ano, mes);
    const subsidiosFerias = (await repo.feriasComSubsidioNoMes(ctx.companyId, lim.inicio, lim.fim)).some((l) => l.employeeId === f.id);
    const ajustes = await repo.ajustesDoFuncionarioNoMes(ctx.companyId, f.id, ano, mes);

    const meses = Math.min(12, mesesTrabalhadosNoAno(ano, 12, iso(f.admissionDate)));
    const propNatal = mes === p.subsidioNatalMes ? (p.natalProporcional ? meses / 12 : 1) : 0;

    const r = calcularRecibo(
      {
        salarioBase: money(f.baseSalary), subAlimentacao: money(f.foodAllowance), subTransporte: money(f.transportAllowance), outrosSubsidios: money(f.otherAllowances),
        proporcaoMes: prop, diasFaltaDescontados: diasFalta, horasExtraNormais: horasNormais, horasExtraNormaisAcumuladasAno: acumuladas, horasExtraDescansoFeriado: horasDF,
        pagarSubsidioFerias: subsidiosFerias, proporcaoSubsidioNatal: propNatal,
        ajustes: ajustes.map((a) => ({ tipo: a.type, descricao: a.description, valor: money(a.amount), tributavel: a.taxable })),
      },
      p,
    );
    const avisos = [...r.avisos];
    if (!f.iban) avisos.push("Sem IBAN registado.");
    if (!f.inssNumber) avisos.push("Sem número de INSS registado.");
    const snapshot: SnapshotRecibo = {
      empresa: { nome: empresa.legalName || empresa.name, nif: empresa.nif, morada: empresa.address },
      funcionario: { codigo: f.code, nome: f.name, cargo: f.position, departamento: f.department, bi: f.biNumber, nif: f.nif, numeroInss: f.inssNumber, iban: f.iban, dataAdmissao: iso(f.admissionDate) },
      periodo: { ano, mes },
      linhas: r.linhas, baseTributavel: r.baseTributavel, materiaColetavel: r.materiaColetavel, escalaoIrt: r.escalaoIrt, diasFalta, avisos, parametrosValidados: validado,
    };
    return {
      companyId: ctx.companyId, runId, employeeId: f.id, year: ano, month: mes, gross: r.remuneracaoBruta, inssWorker: r.inssTrabalhador, inssEmployer: r.inssEmpresa, irt: r.irt,
      deductions: r.totalDescontos, net: r.liquido, employerCost: r.custoEmpresa, snapshot,
    };
  }

  private async gravarTotais(repo: HrRepository, runId: string): Promise<void> {
    const t = await repo.totaisDaFolha(runId);
    await repo.atualizarFolha(runId, { ...t });
  }

  async criar(ctx: Contexto, ano: number, mes: number) {
    const existente = await this.repo.obterFolhaDoMes(ctx.companyId, ano, mes);
    if (existente) throw new ConflictException("Já existe uma folha para esse mês.", { folhaId: existente.id });
    const g = await this.repo.obterParametros(ctx.companyId);
    const p = fundirParametros(g?.params);
    try {
      return await emTransacao(this.db, async (tx: Tx) => {
        const repo = this.repo.withTx(tx);
        const folha = await repo.criarFolha({ companyId: ctx.companyId, year: ano, month: mes, paramsSnapshot: p as never, validadoNoCalculo: g?.validado ?? false, createdBy: ctx.userId });
        const recibos = await this.calcularRecibos(repo, ctx, folha.id, ano, mes, p, g?.validado ?? false);
        if (!recibos.length) throw new BusinessRuleException("Não há funcionários com contrato em vigor nesse mês.");
        await repo.criarRecibos(recibos);
        await this.gravarTotais(repo, folha.id);
        await auditar(tx, ctx, { acao: "rh.folha.criada", entidade: "PayrollRun", entidadeId: folha.id, depois: { ano, mes, funcionarios: recibos.length } });
        return folhaApi((await repo.obterFolha(ctx.companyId, folha.id))!);
      });
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe uma folha para esse mês.");
      throw e;
    }
  }

  /** Refaz os cálculos do rascunho com os dados e parâmetros atuais. */
  async recalcular(ctx: Contexto, id: string) {
    const folha = await this.carregarFolha(ctx, id);
    if (folha.status !== "RASCUNHO") throw new BusinessRuleException("Só é possível recalcular uma folha em rascunho.");
    const g = await this.repo.obterParametros(ctx.companyId);
    const p = fundirParametros(g?.params);
    return emTransacao(this.db, async (tx: Tx) => {
      const repo = this.repo.withTx(tx);
      await repo.apagarRecibosDaFolha(id);
      const recibos = await this.calcularRecibos(repo, ctx, id, folha.year, folha.month, p, g?.validado ?? false);
      if (!recibos.length) throw new BusinessRuleException("Não há funcionários com contrato em vigor nesse mês.");
      await repo.criarRecibos(recibos);
      await repo.atualizarFolha(id, { paramsSnapshot: p as never, validadoNoCalculo: g?.validado ?? false });
      await this.gravarTotais(repo, id);
      await auditar(tx, ctx, { acao: "rh.folha.recalculada", entidade: "PayrollRun", entidadeId: id, depois: { funcionarios: recibos.length } });
      return folhaApi((await repo.obterFolha(ctx.companyId, id))!);
    });
  }

  /** Fecha a folha: numera os recibos e deixa de aceitar lançamentos desse mês. */
  async fechar(ctx: Contexto, id: string) {
    const folha = await this.carregarFolha(ctx, id);
    if (folha.status !== "RASCUNHO") throw new BusinessRuleException("A folha já está fechada.");
    return emTransacao(this.db, async (tx: Tx) => {
      const repo = this.repo.withTx(tx);
      const recibos = await repo.recibosDaFolha(id);
      if (!recibos.length) throw new BusinessRuleException("A folha não tem recibos.");
      for (const r of recibos) await repo.atribuirNumeroRecibo(r.id, await repo.proximoNumeroRecibo(ctx.companyId, folha.year));
      await repo.atualizarFolha(id, { status: "FECHADO", closedAt: new Date() });
      await auditar(tx, ctx, { acao: "rh.folha.fechada", entidade: "PayrollRun", entidadeId: id, depois: { ano: folha.year, mes: folha.month, recibos: recibos.length, liquido: money(folha.totalNet) } });
      return folhaApi((await repo.obterFolha(ctx.companyId, id))!);
    });
  }

  async pagar(ctx: Contexto, id: string) {
    const folha = await this.carregarFolha(ctx, id);
    if (folha.status !== "FECHADO") throw new BusinessRuleException("Só uma folha fechada pode ser marcada como paga.");
    const nova = await this.repo.atualizarFolha(id, { status: "PAGO", paidAt: new Date() });
    await auditar(this.db, ctx, { acao: "rh.folha.paga", entidade: "PayrollRun", entidadeId: id, depois: { liquido: money(folha.totalNet) } });
    return folhaApi(nova);
  }

  async apagar(ctx: Contexto, id: string): Promise<void> {
    const folha = await this.carregarFolha(ctx, id);
    if (folha.status !== "RASCUNHO") throw new BusinessRuleException("Só é possível apagar folhas em rascunho.");
    await this.repo.apagarFolha(id);
    await auditar(this.db, ctx, { acao: "rh.folha.apagada", entidade: "PayrollRun", entidadeId: id, depois: { ano: folha.year, mes: folha.month } });
  }

  async listar(ctx: Contexto, q: { ano?: number; pagina: number; limite: number }) {
    const { itens, total } = await this.repo.listarFolhas(ctx.companyId, q.ano, q);
    return paginado(itens.map(folhaApi), total, q);
  }

  async detalhe(ctx: Contexto, id: string) {
    const folha = await this.carregarFolha(ctx, id);
    const recibos = await this.repo.recibosDaFolha(id);
    return { ...folhaApi(folha), recibos: recibos.map((r) => reciboApi(r, false)), aviso: folha.validadoNoCalculo ? null : "Calculada com parâmetros legais ainda não validados por um contabilista." };
  }

  async listarRecibos(ctx: Contexto, q: { funcionarioId?: string; ano?: number; folhaId?: string; pagina: number; limite: number }) {
    const { itens, total } = await this.repo.listarRecibos(ctx.companyId, q, q);
    return paginado(itens.map((r) => reciboApi(r, false)), total, q);
  }

  async recibo(ctx: Contexto, id: string) {
    const r = await this.repo.obterRecibo(ctx.companyId, id);
    if (!r) throw new NotFoundException("Recibo não encontrado.");
    return reciboApi(r, true);
  }

  /** Resumo fiscal/contributivo do mês: valores a entregar ao INSS e à AGT. */
  async resumo(ctx: Contexto, id: string) {
    const folha = await this.carregarFolha(ctx, id);
    return {
      folhaId: id,
      periodo: `${String(folha.month).padStart(2, "0")}/${folha.year}`,
      inssTrabalhador: money(folha.totalInssWorker),
      inssEmpresa: money(folha.totalInssEmployer),
      totalInss: money(D(folha.totalInssWorker).plus(folha.totalInssEmployer)),
      irt: money(folha.totalIrt),
      totalBruto: money(folha.totalGross),
      totalLiquido: money(folha.totalNet),
      custoEmpresa: money(folha.totalEmployerCost),
      nota: "Valores de apoio ao preenchimento das declarações. Não substituem as guias e declarações oficiais (INSS, AGT).",
    };
  }
}
