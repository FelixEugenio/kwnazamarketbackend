import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "../../infrastructure/prisma";
import { skipTake } from "../../shared/pagination";
import { paraData } from "./hr.rules";
import type {
  AjusteModelo, AlteracaoFuncionarioModelo, FaltaModelo, FeriasModelo, FolgaModelo, FolhaModelo, FuncionarioModelo, HoraExtraModelo, NovaFaltaModelo, NovaFeriasModelo,
  NovaFolgaModelo, NovaHoraExtraModelo, NovoAjusteModelo, NovoFuncionarioModelo, NovoReciboModelo, ParametrosRhModelo, ReciboModelo, TotaisFolhaModelo,
} from "./hr.model";

type Pag = { pagina: number; limite: number };
const COM_FUNC = { employee: { select: { name: true, code: true } } } as const;

/** Acesso a dados do módulo de RH (um só repositório: as tabelas são coesas e partilham transações). */
export class HrRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Tx): HrRepository {
    return new HrRepository(tx);
  }

  obterEmpresa(companyId: string): Promise<{ name: string; legalName: string; nif: string; address: string } | null> {
    return this.db.company.findUnique({ where: { id: companyId }, select: { name: true, legalName: true, nif: true, address: true } });
  }

  // ---------------------------------------------------------------- Parâmetros
  obterParametros(companyId: string): Promise<ParametrosRhModelo | null> {
    return this.db.hrSettings.findUnique({ where: { companyId } });
  }

  guardarParametros(companyId: string, params: Prisma.InputJsonValue, validacao?: { validado: boolean; validadoPor: string | null }): Promise<ParametrosRhModelo> {
    const v = validacao ? { validado: validacao.validado, validadoPor: validacao.validadoPor, validadoEm: validacao.validado ? new Date() : null } : {};
    return this.db.hrSettings.upsert({ where: { companyId }, create: { companyId, params, ...v }, update: { params, ...v } });
  }

  // ---------------------------------------------------------------- Funcionários
  criarFuncionario(d: NovoFuncionarioModelo): Promise<FuncionarioModelo> {
    return this.db.employee.create({ data: d });
  }

  obterFuncionario(companyId: string, id: string): Promise<FuncionarioModelo | null> {
    return this.db.employee.findFirst({ where: { id, companyId } });
  }

  obterFuncionarioPorCodigo(companyId: string, code: string): Promise<FuncionarioModelo | null> {
    return this.db.employee.findUnique({ where: { companyId_code: { companyId, code } } });
  }

  atualizarFuncionario(id: string, d: AlteracaoFuncionarioModelo): Promise<FuncionarioModelo> {
    return this.db.employee.update({ where: { id }, data: d });
  }

  async listarFuncionarios(companyId: string, f: { q?: string; ativo?: boolean; departamento?: string }, pag: Pag): Promise<{ itens: FuncionarioModelo[]; total: number }> {
    const where: Prisma.EmployeeWhereInput = {
      companyId,
      ...(f.ativo === undefined ? {} : { active: f.ativo }),
      ...(f.departamento ? { department: f.departamento } : {}),
      ...(f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }] } : {}),
    };
    const [itens, total] = await Promise.all([this.db.employee.findMany({ where, orderBy: { name: "asc" }, ...skipTake(pag) }), this.db.employee.count({ where })]);
    return { itens, total };
  }

  /** Funcionários com contrato em vigor em algum momento do mês (admitidos até ao fim do mês e não cessados antes do início). */
  funcionariosDoMes(companyId: string, inicioMes: string, fimMes: string): Promise<FuncionarioModelo[]> {
    return this.db.employee.findMany({
      where: { companyId, admissionDate: { lte: paraData(fimMes) }, OR: [{ terminationDate: null }, { terminationDate: { gte: paraData(inicioMes) } }] },
      orderBy: { name: "asc" },
    });
  }

  contarAtivos(companyId: string): Promise<number> {
    return this.db.employee.count({ where: { companyId, active: true } });
  }

  contratosATerminar(companyId: string, ate: string) {
    return this.db.employee.findMany({
      where: { companyId, active: true, contractEndDate: { not: null, lte: paraData(ate) } },
      select: { id: true, name: true, code: true, contractEndDate: true },
      orderBy: { contractEndDate: "asc" },
      take: 20,
    });
  }

  // ---------------------------------------------------------------- Férias
  criarFerias(d: NovaFeriasModelo): Promise<FeriasModelo> {
    return this.db.hrLeave.create({ data: d });
  }

  obterFerias(companyId: string, id: string): Promise<FeriasModelo | null> {
    return this.db.hrLeave.findFirst({ where: { id, companyId } });
  }

  atualizarFerias(id: string, d: Prisma.HrLeaveUpdateInput): Promise<FeriasModelo> {
    return this.db.hrLeave.update({ where: { id }, data: d });
  }

  /** Marcações do funcionário que ocupam dias (pedidas ou aprovadas), para saldo e sobreposição. */
  feriasAtivas(companyId: string, employeeId: string, ano?: number): Promise<FeriasModelo[]> {
    return this.db.hrLeave.findMany({
      where: { companyId, employeeId, status: { in: ["PEDIDA", "APROVADA"] }, ...(ano ? { year: ano } : {}) },
      orderBy: { startDate: "asc" },
    });
  }

  async listarFerias(companyId: string, f: { funcionarioId?: string; ano?: number; estado?: FeriasModelo["status"] }, pag: Pag) {
    const where: Prisma.HrLeaveWhereInput = { companyId, ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}), ...(f.ano ? { year: f.ano } : {}), ...(f.estado ? { status: f.estado } : {}) };
    const [itens, total] = await Promise.all([this.db.hrLeave.findMany({ where, include: COM_FUNC, orderBy: { startDate: "desc" }, ...skipTake(pag) }), this.db.hrLeave.count({ where })]);
    return { itens, total };
  }

  /** Marcações aprovadas cujo subsídio é pago no mês indicado (início da marcação nesse mês). */
  feriasComSubsidioNoMes(companyId: string, inicioMes: string, fimMes: string): Promise<FeriasModelo[]> {
    return this.db.hrLeave.findMany({ where: { companyId, status: "APROVADA", paysSubsidy: true, startDate: { gte: paraData(inicioMes), lte: paraData(fimMes) } } });
  }

  feriasAprovadasNoPeriodo(companyId: string, inicio: string, fim: string): Promise<(FeriasModelo & { employee: { name: string; code: string } })[]> {
    return this.db.hrLeave.findMany({ where: { companyId, status: "APROVADA", startDate: { lte: paraData(fim) }, endDate: { gte: paraData(inicio) } }, include: COM_FUNC });
  }

  contarPorEstadoFerias(companyId: string, estado: FeriasModelo["status"]): Promise<number> {
    return this.db.hrLeave.count({ where: { companyId, status: estado } });
  }

  // ---------------------------------------------------------------- Faltas
  criarFalta(d: NovaFaltaModelo): Promise<FaltaModelo> {
    return this.db.hrAbsence.create({ data: d });
  }

  obterFalta(companyId: string, id: string): Promise<FaltaModelo | null> {
    return this.db.hrAbsence.findFirst({ where: { id, companyId } });
  }

  apagarFalta(id: string): Promise<unknown> {
    return this.db.hrAbsence.delete({ where: { id } });
  }

  faltasDoFuncionarioNoPeriodo(companyId: string, employeeId: string, inicio: string, fim: string): Promise<FaltaModelo[]> {
    return this.db.hrAbsence.findMany({ where: { companyId, employeeId, startDate: { lte: paraData(fim) }, endDate: { gte: paraData(inicio) } } });
  }

  faltasDaEmpresaNoPeriodo(companyId: string, inicio: string, fim: string): Promise<FaltaModelo[]> {
    return this.db.hrAbsence.findMany({ where: { companyId, startDate: { lte: paraData(fim) }, endDate: { gte: paraData(inicio) } } });
  }

  async listarFaltas(companyId: string, f: { funcionarioId?: string; de?: string; ate?: string }, pag: Pag) {
    const where: Prisma.HrAbsenceWhereInput = {
      companyId,
      ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}),
      ...(f.de ? { endDate: { gte: paraData(f.de) } } : {}),
      ...(f.ate ? { startDate: { lte: paraData(f.ate) } } : {}),
    };
    const [itens, total] = await Promise.all([this.db.hrAbsence.findMany({ where, include: COM_FUNC, orderBy: { startDate: "desc" }, ...skipTake(pag) }), this.db.hrAbsence.count({ where })]);
    return { itens, total };
  }

  // ---------------------------------------------------------------- Folgas
  criarFolga(d: NovaFolgaModelo): Promise<FolgaModelo> {
    return this.db.hrDayOff.create({ data: d });
  }

  obterFolga(companyId: string, id: string): Promise<FolgaModelo | null> {
    return this.db.hrDayOff.findFirst({ where: { id, companyId } });
  }

  apagarFolga(id: string): Promise<unknown> {
    return this.db.hrDayOff.delete({ where: { id } });
  }

  async listarFolgas(companyId: string, f: { funcionarioId?: string; de?: string; ate?: string }, pag: Pag) {
    const where: Prisma.HrDayOffWhereInput = {
      companyId,
      ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}),
      ...(f.de || f.ate ? { date: { ...(f.de ? { gte: paraData(f.de) } : {}), ...(f.ate ? { lte: paraData(f.ate) } : {}) } } : {}),
    };
    const [itens, total] = await Promise.all([this.db.hrDayOff.findMany({ where, include: COM_FUNC, orderBy: { date: "desc" }, ...skipTake(pag) }), this.db.hrDayOff.count({ where })]);
    return { itens, total };
  }

  // ---------------------------------------------------------------- Horas extra
  criarHoraExtra(d: NovaHoraExtraModelo): Promise<HoraExtraModelo> {
    return this.db.hrOvertime.create({ data: d });
  }

  obterHoraExtra(companyId: string, id: string): Promise<HoraExtraModelo | null> {
    return this.db.hrOvertime.findFirst({ where: { id, companyId } });
  }

  apagarHoraExtra(id: string): Promise<unknown> {
    return this.db.hrOvertime.delete({ where: { id } });
  }

  horasExtraNoPeriodo(companyId: string, employeeId: string, inicio: string, fim: string): Promise<HoraExtraModelo[]> {
    return this.db.hrOvertime.findMany({ where: { companyId, employeeId, date: { gte: paraData(inicio), lte: paraData(fim) } } });
  }

  async listarHorasExtra(companyId: string, f: { funcionarioId?: string; de?: string; ate?: string }, pag: Pag) {
    const where: Prisma.HrOvertimeWhereInput = {
      companyId,
      ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}),
      ...(f.de || f.ate ? { date: { ...(f.de ? { gte: paraData(f.de) } : {}), ...(f.ate ? { lte: paraData(f.ate) } : {}) } } : {}),
    };
    const [itens, total] = await Promise.all([this.db.hrOvertime.findMany({ where, include: COM_FUNC, orderBy: { date: "desc" }, ...skipTake(pag) }), this.db.hrOvertime.count({ where })]);
    return { itens, total };
  }

  // ---------------------------------------------------------------- Ajustes
  criarAjuste(d: NovoAjusteModelo): Promise<AjusteModelo> {
    return this.db.hrAdjustment.create({ data: d });
  }

  obterAjuste(companyId: string, id: string): Promise<AjusteModelo | null> {
    return this.db.hrAdjustment.findFirst({ where: { id, companyId } });
  }

  apagarAjuste(id: string): Promise<unknown> {
    return this.db.hrAdjustment.delete({ where: { id } });
  }

  ajustesDoFuncionarioNoMes(companyId: string, employeeId: string, year: number, month: number): Promise<AjusteModelo[]> {
    return this.db.hrAdjustment.findMany({ where: { companyId, employeeId, year, month }, orderBy: { createdAt: "asc" } });
  }

  async listarAjustes(companyId: string, f: { funcionarioId?: string; ano?: number; mes?: number }, pag: Pag) {
    const where: Prisma.HrAdjustmentWhereInput = { companyId, ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}), ...(f.ano ? { year: f.ano } : {}), ...(f.mes ? { month: f.mes } : {}) };
    const [itens, total] = await Promise.all([this.db.hrAdjustment.findMany({ where, include: COM_FUNC, orderBy: [{ year: "desc" }, { month: "desc" }, { createdAt: "desc" }], ...skipTake(pag) }), this.db.hrAdjustment.count({ where })]);
    return { itens, total };
  }

  // ---------------------------------------------------------------- Folha e recibos
  criarFolha(d: { companyId: string; year: number; month: number; paramsSnapshot: Prisma.InputJsonValue; validadoNoCalculo: boolean; createdBy: string }): Promise<FolhaModelo> {
    return this.db.payrollRun.create({ data: d });
  }

  obterFolha(companyId: string, id: string): Promise<FolhaModelo | null> {
    return this.db.payrollRun.findFirst({ where: { id, companyId } });
  }

  obterFolhaDoMes(companyId: string, year: number, month: number): Promise<FolhaModelo | null> {
    return this.db.payrollRun.findUnique({ where: { companyId_year_month: { companyId, year, month } } });
  }

  atualizarFolha(id: string, d: Prisma.PayrollRunUpdateInput): Promise<FolhaModelo> {
    return this.db.payrollRun.update({ where: { id }, data: d });
  }

  apagarFolha(id: string): Promise<unknown> {
    return this.db.payrollRun.delete({ where: { id } });
  }

  async listarFolhas(companyId: string, ano: number | undefined, pag: Pag) {
    const where: Prisma.PayrollRunWhereInput = { companyId, ...(ano ? { year: ano } : {}) };
    const [itens, total] = await Promise.all([this.db.payrollRun.findMany({ where, orderBy: [{ year: "desc" }, { month: "desc" }], ...skipTake(pag) }), this.db.payrollRun.count({ where })]);
    return { itens, total };
  }

  apagarRecibosDaFolha(runId: string): Promise<unknown> {
    return this.db.payslip.deleteMany({ where: { runId } });
  }

  criarRecibos(dados: NovoReciboModelo[]): Promise<unknown> {
    return this.db.payslip.createMany({ data: dados.map((d) => ({ ...d, snapshot: d.snapshot as Prisma.InputJsonValue })) });
  }

  recibosDaFolha(runId: string): Promise<(ReciboModelo & { employee: { name: string; code: string } })[]> {
    return this.db.payslip.findMany({ where: { runId }, include: COM_FUNC, orderBy: { employee: { name: "asc" } } });
  }

  obterRecibo(companyId: string, id: string): Promise<(ReciboModelo & { employee: { name: string; code: string } }) | null> {
    return this.db.payslip.findFirst({ where: { id, companyId }, include: COM_FUNC });
  }

  atribuirNumeroRecibo(id: string, number: string): Promise<unknown> {
    return this.db.payslip.update({ where: { id }, data: { number } });
  }

  async listarRecibos(companyId: string, f: { funcionarioId?: string; ano?: number; folhaId?: string }, pag: Pag) {
    const where: Prisma.PayslipWhereInput = { companyId, ...(f.funcionarioId ? { employeeId: f.funcionarioId } : {}), ...(f.ano ? { year: f.ano } : {}), ...(f.folhaId ? { runId: f.folhaId } : {}) };
    const [itens, total] = await Promise.all([this.db.payslip.findMany({ where, include: COM_FUNC, orderBy: [{ year: "desc" }, { month: "desc" }], ...skipTake(pag) }), this.db.payslip.count({ where })]);
    return { itens, total };
  }

  async totaisDaFolha(runId: string): Promise<TotaisFolhaModelo> {
    const a = await this.db.payslip.aggregate({
      where: { runId },
      _count: true,
      _sum: { gross: true, inssWorker: true, inssEmployer: true, irt: true, net: true, employerCost: true },
    });
    const f = (v: unknown) => (v ? String(v) : "0");
    return {
      employees: a._count,
      totalGross: f(a._sum.gross),
      totalInssWorker: f(a._sum.inssWorker),
      totalInssEmployer: f(a._sum.inssEmployer),
      totalIrt: f(a._sum.irt),
      totalNet: f(a._sum.net),
      totalEmployerCost: f(a._sum.employerCost),
    };
  }

  /** Próximo número de recibo da empresa/ano: atómico (INSERT … ON CONFLICT) e dentro da transação que fecha a folha. */
  async proximoNumeroRecibo(companyId: string, ano: number): Promise<string> {
    const linhas = await this.db.$queryRaw<{ last: number }[]>`
      INSERT INTO "HrCounter" ("companyId", year, last) VALUES (${companyId}::uuid, ${ano}, 1)
      ON CONFLICT ("companyId", year) DO UPDATE SET last = "HrCounter".last + 1
      RETURNING last`;
    return `RV ${ano}/${String(Number(linhas[0]!.last)).padStart(6, "0")}`;
  }

  /** Horas extra normais acumuladas no ano antes de um mês (para a 1.ª faixa de majoração). */
  async horasExtraNormaisAteMes(companyId: string, employeeId: string, ano: number, mesExclusivo: number): Promise<number> {
    if (mesExclusivo <= 1) return 0;
    const fim = new Date(Date.UTC(ano, mesExclusivo - 1, 1));
    const a = await this.db.hrOvertime.aggregate({ where: { companyId, employeeId, kind: "NORMAL", date: { gte: new Date(Date.UTC(ano, 0, 1)), lt: fim } }, _sum: { hours: true } });
    return a._sum.hours ? Number(a._sum.hours) : 0;
  }
}
