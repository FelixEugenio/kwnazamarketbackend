import type { PrismaClient } from "@prisma/client";
import { BadRequestException, BusinessRuleException, ConflictException, ForbiddenException, NotFoundException } from "../../exceptions";
import { eViolacaoUnica } from "../../infrastructure/prisma";
import { paginado } from "../../shared/pagination";
import type { Contexto } from "../../shared/types";
import { pode } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import {
  funcionarioApi, type AtualizarFuncionarioDto, type CriarFuncionarioDto, type ListarFuncionariosDto,
} from "./hr.dto";
import { HrRepository } from "./hr.repository";
import { fundirParametros, parametrosSchema, PARAMETROS_PREDEFINIDOS, VALIDACAO_PARAMETROS, type HrParametros } from "./hr.parametros";
import { direitoFerias, feriadosNacionais, iso, MOTIVOS_FALTA, paraData } from "./hr.rules";

const CAMPOS_SALARIAIS = ["salarioBase", "subsidioAlimentacao", "subsidioTransporte", "outrosSubsidios", "banco", "iban"] as const;

/** Funcionários, parâmetros legais, calendário e painel de RH. */
export class HrService {
  constructor(private readonly db: PrismaClient, private readonly repo: HrRepository = new HrRepository(db)) {}

  // ---------------------------------------------------------------- Parâmetros
  async parametros(companyId: string): Promise<HrParametros> {
    const g = await this.repo.obterParametros(companyId);
    return fundirParametros(g?.params);
  }

  async obterParametros(companyId: string) {
    const g = await this.repo.obterParametros(companyId);
    const params = fundirParametros(g?.params);
    const porValidar = (Object.keys(VALIDACAO_PARAMETROS) as (keyof HrParametros)[]).filter((k) => !VALIDACAO_PARAMETROS[k].confirmado);
    return {
      parametros: params,
      predefinidos: PARAMETROS_PREDEFINIDOS,
      validacao: VALIDACAO_PARAMETROS,
      validadoPorContabilista: g?.validado ?? false,
      validadoPor: g?.validadoPor ?? null,
      validadoEm: g?.validadoEm?.toISOString() ?? null,
      parametrosPorValidar: porValidar,
      aviso: g?.validado
        ? null
        : "Os valores legais deste módulo (percentagens de horas extra, divisor diário, isenção de subsídios, etc.) NÃO foram confirmados por um contabilista. Valide-os antes de usar os recibos para pagar salários. Os recibos não são documentos certificados.",
    };
  }

  async atualizarParametros(ctx: Contexto, d: { parametros?: Record<string, unknown>; validado?: boolean; validadoPor?: string }) {
    const antes = await this.repo.obterParametros(ctx.companyId);
    const atuais = fundirParametros(antes?.params);
    const novos = d.parametros ? parametrosSchema.parse(d.parametros) : {};
    const fundido: HrParametros = { ...atuais, ...novos } as HrParametros;
    // Mudar um valor invalida a validação anterior, a não ser que o pedido a confirme de novo.
    const mudou = JSON.stringify(atuais) !== JSON.stringify(fundido);
    const validado = d.validado ?? (mudou ? false : antes?.validado ?? false);
    await this.repo.guardarParametros(ctx.companyId, fundido as never, { validado, validadoPor: validado ? d.validadoPor ?? null : null });
    await auditar(this.db, ctx, { acao: "rh.parametros.atualizados", entidade: "HrSettings", entidadeId: ctx.companyId, antes: antes?.params, depois: { alterados: Object.keys(novos), validado } });
    return this.obterParametros(ctx.companyId);
  }

  // ---------------------------------------------------------------- Funcionários
  async criar(ctx: Contexto, d: CriarFuncionarioDto) {
    if (!pode(ctx, "rh.salarios")) throw new ForbiddenException("Falta a permissão rh.salarios para definir salários.");
    this.validarDatas(d.dataAdmissao, d.dataFimContrato ?? null);
    try {
      const f = await this.repo.criarFuncionario({
        companyId: ctx.companyId, storeId: d.lojaId ?? null, userId: d.utilizadorId ?? null, code: d.codigo, name: d.nome, biNumber: d.bi, nif: d.nif, inssNumber: d.numeroInss,
        birthDate: d.dataNascimento ? paraData(d.dataNascimento) : null, gender: d.genero, phone: d.telefone, email: d.email, address: d.morada, position: d.cargo, department: d.departamento,
        contractType: d.tipoContrato, admissionDate: paraData(d.dataAdmissao), contractEndDate: d.dataFimContrato ? paraData(d.dataFimContrato) : null,
        baseSalary: d.salarioBase, foodAllowance: d.subsidioAlimentacao, transportAllowance: d.subsidioTransporte, otherAllowances: d.outrosSubsidios, bank: d.banco, iban: d.iban, extraLeaveDays: d.diasFeriasExtra,
      });
      await auditar(this.db, ctx, { acao: "rh.funcionario.criado", entidade: "Employee", entidadeId: f.id, depois: { codigo: d.codigo, nome: d.nome } });
      return funcionarioApi(f, true);
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe um funcionário com esse código.");
      throw e;
    }
  }

  async atualizar(ctx: Contexto, id: string, d: AtualizarFuncionarioDto) {
    const f = await this.obter(ctx.companyId, id);
    const mexeSalario = CAMPOS_SALARIAIS.some((c) => d[c] !== undefined);
    if (mexeSalario && !pode(ctx, "rh.salarios")) throw new ForbiddenException("Falta a permissão rh.salarios para alterar dados salariais.");
    this.validarDatas(d.dataAdmissao ?? iso(f.admissionDate), d.dataFimContrato === undefined ? (f.contractEndDate ? iso(f.contractEndDate) : null) : d.dataFimContrato);
    try {
      const novo = await this.repo.atualizarFuncionario(id, {
        ...(d.codigo !== undefined && { code: d.codigo }), ...(d.nome !== undefined && { name: d.nome }), ...(d.bi !== undefined && { biNumber: d.bi }), ...(d.nif !== undefined && { nif: d.nif }),
        ...(d.numeroInss !== undefined && { inssNumber: d.numeroInss }), ...(d.dataNascimento !== undefined && { birthDate: d.dataNascimento ? paraData(d.dataNascimento) : null }),
        ...(d.genero !== undefined && { gender: d.genero }), ...(d.telefone !== undefined && { phone: d.telefone }), ...(d.email !== undefined && { email: d.email }), ...(d.morada !== undefined && { address: d.morada }),
        ...(d.cargo !== undefined && { position: d.cargo }), ...(d.departamento !== undefined && { department: d.departamento }), ...(d.tipoContrato !== undefined && { contractType: d.tipoContrato }),
        ...(d.dataAdmissao !== undefined && { admissionDate: paraData(d.dataAdmissao) }), ...(d.dataFimContrato !== undefined && { contractEndDate: d.dataFimContrato ? paraData(d.dataFimContrato) : null }),
        ...(d.lojaId !== undefined && { storeId: d.lojaId }), ...(d.utilizadorId !== undefined && { userId: d.utilizadorId }),
        ...(d.salarioBase !== undefined && { baseSalary: d.salarioBase }), ...(d.subsidioAlimentacao !== undefined && { foodAllowance: d.subsidioAlimentacao }),
        ...(d.subsidioTransporte !== undefined && { transportAllowance: d.subsidioTransporte }), ...(d.outrosSubsidios !== undefined && { otherAllowances: d.outrosSubsidios }),
        ...(d.banco !== undefined && { bank: d.banco }), ...(d.iban !== undefined && { iban: d.iban }), ...(d.diasFeriasExtra !== undefined && { extraLeaveDays: d.diasFeriasExtra }),
      });
      await auditar(this.db, ctx, {
        acao: "rh.funcionario.atualizado", entidade: "Employee", entidadeId: id,
        antes: mexeSalario ? { salarioBase: f.baseSalary } : undefined, depois: { campos: Object.keys(d) },
      });
      return funcionarioApi(novo, pode(ctx, "rh.salarios"));
    } catch (e) {
      if (eViolacaoUnica(e)) throw new ConflictException("Já existe um funcionário com esse código.");
      throw e;
    }
  }

  async cessar(ctx: Contexto, id: string, d: { data: string; motivo: string }) {
    const f = await this.obter(ctx.companyId, id);
    if (!f.active) throw new BusinessRuleException("O funcionário já está cessado.");
    if (d.data < iso(f.admissionDate)) throw new BadRequestException("A data de cessação é anterior à admissão.");
    const novo = await this.repo.atualizarFuncionario(id, { active: false, terminationDate: paraData(d.data), terminationReason: d.motivo });
    await auditar(this.db, ctx, { acao: "rh.funcionario.cessado", entidade: "Employee", entidadeId: id, depois: d });
    return funcionarioApi(novo, pode(ctx, "rh.salarios"));
  }

  async reativar(ctx: Contexto, id: string) {
    const f = await this.obter(ctx.companyId, id);
    if (f.active) throw new BusinessRuleException("O funcionário já está ativo.");
    const novo = await this.repo.atualizarFuncionario(id, { active: true, terminationDate: null, terminationReason: "" });
    await auditar(this.db, ctx, { acao: "rh.funcionario.reativado", entidade: "Employee", entidadeId: id });
    return funcionarioApi(novo, pode(ctx, "rh.salarios"));
  }

  async detalhe(ctx: Contexto, id: string) {
    return funcionarioApi(await this.obter(ctx.companyId, id), pode(ctx, "rh.salarios"));
  }

  async listar(ctx: Contexto, q: ListarFuncionariosDto) {
    const { itens, total } = await this.repo.listarFuncionarios(ctx.companyId, { q: q.q, ativo: q.ativo === undefined ? undefined : q.ativo === "true", departamento: q.departamento }, q);
    const sal = pode(ctx, "rh.salarios");
    return paginado(itens.map((f) => funcionarioApi(f, sal)), total, q);
  }

  /** Uso interno dos outros serviços de RH. */
  async obter(companyId: string, id: string) {
    const f = await this.repo.obterFuncionario(companyId, id);
    if (!f) throw new NotFoundException("Funcionário não encontrado.");
    return f;
  }

  private validarDatas(admissao: string, fimContrato: string | null): void {
    if (fimContrato && fimContrato < admissao) throw new BadRequestException("O fim do contrato é anterior à admissão.");
  }

  // ---------------------------------------------------------------- Calendário e catálogos
  async feriados(companyId: string, ano: number) {
    const p = await this.parametros(companyId);
    return { ano, feriados: feriadosNacionais(ano, p.feriadosExtra), validado: false, nota: "Lista nacional de referência (a validar). Adicione feriados provinciais em Parâmetros de RH." };
  }

  motivosFalta() {
    return { motivos: MOTIVOS_FALTA, validado: false, nota: "Limites e remuneração por omissão vêm de fontes secundárias sobre a Lei Geral do Trabalho: confirme antes de os aplicar." };
  }

  // ---------------------------------------------------------------- Saldo de férias
  async saldoFerias(ctx: Contexto, id: string, ano: number) {
    const f = await this.obter(ctx.companyId, id);
    const p = await this.parametros(ctx.companyId);
    const direito = direitoFerias(ano, iso(f.admissionDate), p, f.extraLeaveDays);
    const marcacoes = await this.repo.feriasAtivas(ctx.companyId, id, ano);
    const aprovados = marcacoes.filter((m) => m.status === "APROVADA").reduce((s, m) => s + m.workingDays, 0);
    const pedidos = marcacoes.filter((m) => m.status === "PEDIDA").reduce((s, m) => s + m.workingDays, 0);
    return { funcionarioId: id, ano, direito, aprovados, pedidos, disponivel: Math.max(0, direito - aprovados - pedidos), validado: VALIDACAO_PARAMETROS.diasFeriasAnuais.confirmado };
  }

  // ---------------------------------------------------------------- Painel
  async painel(ctx: Contexto) {
    const hoje = iso(new Date());
    const inicioMes = `${hoje.slice(0, 7)}-01`;
    const fimMes = iso(new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)), 0)));
    const em60 = iso(new Date(Date.now() + 60 * 86_400_000));
    const [ativos, pendentes, hojeFerias, faltas, contratos, folha] = await Promise.all([
      this.repo.contarAtivos(ctx.companyId),
      this.repo.contarPorEstadoFerias(ctx.companyId, "PEDIDA"),
      this.repo.feriasAprovadasNoPeriodo(ctx.companyId, hoje, hoje),
      this.repo.faltasDaEmpresaNoPeriodo(ctx.companyId, inicioMes, fimMes),
      this.repo.contratosATerminar(ctx.companyId, em60),
      pode(ctx, "rh.salarios") ? this.repo.obterFolhaDoMes(ctx.companyId, Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7))) : Promise.resolve(null),
    ]);
    const params = await this.repo.obterParametros(ctx.companyId);
    return {
      funcionariosAtivos: ativos,
      feriasPendentes: pendentes,
      emFeriasHoje: hojeFerias.map((f) => ({ funcionarioId: f.employeeId, nome: f.employee.name, ate: iso(f.endDate) })),
      faltasNoMes: faltas.reduce((s, f) => s + f.days, 0),
      contratosATerminar: contratos.map((c) => ({ id: c.id, nome: c.name, codigo: c.code, fim: iso(c.contractEndDate!) })),
      folhaDoMes: folha ? { id: folha.id, estado: folha.status } : null,
      parametrosValidados: params?.validado ?? false,
    };
  }
}
