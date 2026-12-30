import { z } from "zod";
import { money } from "../../shared/money";
import { paginacaoSchema } from "../../shared/pagination";
import { dinheiroSchema } from "../catalog/catalog.dto";
import type { AjusteModelo, FaltaModelo, FeriasModelo, FolgaModelo, FolhaModelo, FuncionarioModelo, HoraExtraModelo, ReciboModelo } from "./hr.model";
import { iso } from "./hr.rules";
import type { LinhaRecibo } from "./hr.rules";

const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD.").refine((v) => !Number.isNaN(Date.parse(v)), "Data inválida.");
const anoSchema = z.coerce.number().int().min(2000).max(2100);
const mesSchema = z.coerce.number().int().min(1).max(12);
const idSchema = z.string().uuid();

// ---------------------------------------------------------------- Funcionários
export const TIPOS_CONTRATO = ["INDETERMINADO", "TERMO_CERTO", "TERMO_INCERTO"] as const;

export const funcionarioBase = z.object({
  codigo: z.string().trim().min(1).max(30),
  nome: z.string().trim().min(2).max(120),
  bi: z.string().trim().max(30).default(""),
  nif: z.string().trim().max(20).default(""),
  numeroInss: z.string().trim().max(30).default(""),
  dataNascimento: dataSchema.nullish(),
  genero: z.enum(["M", "F", ""]).default(""),
  telefone: z.string().trim().max(30).default(""),
  email: z.string().trim().email().or(z.literal("")).default(""),
  morada: z.string().trim().max(200).default(""),
  cargo: z.string().trim().max(80).default(""),
  departamento: z.string().trim().max(80).default(""),
  tipoContrato: z.enum(TIPOS_CONTRATO).default("INDETERMINADO"),
  dataAdmissao: dataSchema,
  dataFimContrato: dataSchema.nullish(),
  lojaId: idSchema.nullish(),
  utilizadorId: idSchema.nullish(),
  salarioBase: dinheiroSchema,
  subsidioAlimentacao: dinheiroSchema.default("0"),
  subsidioTransporte: dinheiroSchema.default("0"),
  outrosSubsidios: dinheiroSchema.default("0"),
  banco: z.string().trim().max(60).default(""),
  iban: z.string().trim().max(40).default(""),
  diasFeriasExtra: z.number().int().min(0).max(30).default(0),
});
export const criarFuncionarioSchema = funcionarioBase;
export const atualizarFuncionarioSchema = funcionarioBase.partial();
export const cessarFuncionarioSchema = z.object({ data: dataSchema, motivo: z.string().trim().min(2).max(200) });
export const listarFuncionariosSchema = paginacaoSchema.extend({
  q: z.string().trim().max(80).optional(),
  ativo: z.enum(["true", "false"]).optional(),
  departamento: z.string().trim().max(80).optional(),
});
export const saldoFeriasSchema = z.object({ ano: anoSchema.optional() });

export type CriarFuncionarioDto = z.infer<typeof criarFuncionarioSchema>;
export type AtualizarFuncionarioDto = z.infer<typeof atualizarFuncionarioSchema>;
export type ListarFuncionariosDto = z.infer<typeof listarFuncionariosSchema>;
export type AtualizarParametrosDto = z.infer<typeof atualizarParametrosSchema>;

// ---------------------------------------------------------------- Férias, faltas, folgas, horas extra, ajustes
export const marcarFeriasSchema = z.object({
  funcionarioId: idSchema,
  inicio: dataSchema,
  fim: dataSchema,
  obs: z.string().trim().max(300).default(""),
});
export const decidirFeriasSchema = z.object({ nota: z.string().trim().max(300).default("") });
export const listarFeriasSchema = paginacaoSchema.extend({
  funcionarioId: idSchema.optional(),
  ano: anoSchema.optional(),
  estado: z.enum(["PEDIDA", "APROVADA", "REJEITADA", "CANCELADA"]).optional(),
});

export const registarFaltaSchema = z.object({
  funcionarioId: idSchema,
  inicio: dataSchema,
  fim: dataSchema,
  motivo: z.string().trim().min(2).max(40),
  /** Se omitido, usa o valor por omissão do motivo no catálogo. */
  paga: z.boolean().optional(),
  obs: z.string().trim().max(300).default(""),
  documento: z.string().trim().max(120).default(""),
});
export const listarPeriodoSchema = paginacaoSchema.extend({
  funcionarioId: idSchema.optional(),
  de: dataSchema.optional(),
  ate: dataSchema.optional(),
});

export const registarFolgaSchema = z.object({
  funcionarioId: idSchema,
  data: dataSchema,
  tipo: z.enum(["FOLGA", "COMPENSACAO", "PONTE", "OUTRA"]).default("FOLGA"),
  obs: z.string().trim().max(300).default(""),
});

export const registarHoraExtraSchema = z.object({
  funcionarioId: idSchema,
  data: dataSchema,
  horas: z.number().positive().max(24),
  tipo: z.enum(["NORMAL", "DESCANSO_FERIADO"]).default("NORMAL"),
  obs: z.string().trim().max(300).default(""),
});

export const registarAjusteSchema = z.object({
  funcionarioId: idSchema,
  ano: anoSchema,
  mes: mesSchema,
  tipo: z.enum(["PROVENTO", "DESCONTO"]),
  descricao: z.string().trim().min(2).max(120),
  valor: dinheiroSchema,
  tributavel: z.boolean().default(true),
});
export const listarAjustesSchema = paginacaoSchema.extend({ funcionarioId: idSchema.optional(), ano: anoSchema.optional(), mes: mesSchema.optional() });

// ---------------------------------------------------------------- Folha
export const criarFolhaSchema = z.object({ ano: anoSchema, mes: mesSchema });
export const listarFolhasSchema = paginacaoSchema.extend({ ano: anoSchema.optional() });
export const listarRecibosSchema = paginacaoSchema.extend({ funcionarioId: idSchema.optional(), ano: anoSchema.optional(), folhaId: idSchema.optional() });
export const feriadosSchema = z.object({ ano: anoSchema.default(new Date().getUTCFullYear()) });
export const atualizarParametrosSchema = z.object({
  parametros: z.record(z.unknown()).optional(),
  /** Marca que um contabilista validou os valores (limpa o aviso "a validar"). */
  validado: z.boolean().optional(),
  validadoPor: z.string().trim().max(120).optional(),
});

// ---------------------------------------------------------------- Respostas
const dia = (d: Date | null): string | null => (d ? iso(d) : null);

export function funcionarioApi(f: FuncionarioModelo, comSalario: boolean) {
  return {
    id: f.id,
    codigo: f.code,
    nome: f.name,
    bi: f.biNumber,
    nif: f.nif,
    numeroInss: f.inssNumber,
    dataNascimento: dia(f.birthDate),
    genero: f.gender,
    telefone: f.phone,
    email: f.email,
    morada: f.address,
    cargo: f.position,
    departamento: f.department,
    tipoContrato: f.contractType,
    dataAdmissao: iso(f.admissionDate),
    dataFimContrato: dia(f.contractEndDate),
    dataCessacao: dia(f.terminationDate),
    motivoCessacao: f.terminationReason,
    ativo: f.active,
    lojaId: f.storeId,
    utilizadorId: f.userId,
    banco: f.bank,
    iban: f.iban,
    diasFeriasExtra: f.extraLeaveDays,
    // Dados salariais só para quem tem `rh.salarios`.
    ...(comSalario
      ? {
          salarioBase: money(f.baseSalary),
          subsidioAlimentacao: money(f.foodAllowance),
          subsidioTransporte: money(f.transportAllowance),
          outrosSubsidios: money(f.otherAllowances),
        }
      : {}),
  };
}

export function feriasApi(f: FeriasModelo & { employee?: { name: string; code: string } }) {
  return {
    id: f.id,
    funcionarioId: f.employeeId,
    funcionario: f.employee ? { nome: f.employee.name, codigo: f.employee.code } : undefined,
    ano: f.year,
    inicio: iso(f.startDate),
    fim: iso(f.endDate),
    diasUteis: f.workingDays,
    estado: f.status,
    pagaSubsidio: f.paysSubsidy,
    obs: f.notes,
    nota: f.decisionNote,
    decididoEm: f.decidedAt?.toISOString() ?? null,
  };
}

export function faltaApi(f: FaltaModelo & { employee?: { name: string; code: string } }) {
  return {
    id: f.id,
    funcionarioId: f.employeeId,
    funcionario: f.employee ? { nome: f.employee.name, codigo: f.employee.code } : undefined,
    inicio: iso(f.startDate),
    fim: iso(f.endDate),
    diasUteis: f.days,
    motivo: f.reasonCode,
    justificada: f.justified,
    paga: f.paid,
    obs: f.notes,
    documento: f.documentRef,
  };
}

export function folgaApi(f: FolgaModelo & { employee?: { name: string; code: string } }) {
  return { id: f.id, funcionarioId: f.employeeId, funcionario: f.employee ? { nome: f.employee.name, codigo: f.employee.code } : undefined, data: iso(f.date), tipo: f.kind, obs: f.notes };
}

export function horaExtraApi(h: HoraExtraModelo & { employee?: { name: string; code: string } }) {
  return { id: h.id, funcionarioId: h.employeeId, funcionario: h.employee ? { nome: h.employee.name, codigo: h.employee.code } : undefined, data: iso(h.date), horas: Number(h.hours), tipo: h.kind, obs: h.notes };
}

export function ajusteApi(a: AjusteModelo & { employee?: { name: string; code: string } }) {
  return {
    id: a.id,
    funcionarioId: a.employeeId,
    funcionario: a.employee ? { nome: a.employee.name, codigo: a.employee.code } : undefined,
    ano: a.year,
    mes: a.month,
    tipo: a.type,
    descricao: a.description,
    valor: money(a.amount),
    tributavel: a.taxable,
  };
}

export function folhaApi(f: FolhaModelo) {
  return {
    id: f.id,
    ano: f.year,
    mes: f.month,
    estado: f.status,
    funcionarios: f.employees,
    totalBruto: money(f.totalGross),
    totalInssTrabalhador: money(f.totalInssWorker),
    totalInssEmpresa: money(f.totalInssEmployer),
    totalIrt: money(f.totalIrt),
    totalLiquido: money(f.totalNet),
    custoTotalEmpresa: money(f.totalEmployerCost),
    parametrosValidados: f.validadoNoCalculo,
    fechadaEm: f.closedAt?.toISOString() ?? null,
    pagaEm: f.paidAt?.toISOString() ?? null,
    criadaEm: f.createdAt.toISOString(),
  };
}

export interface SnapshotRecibo {
  empresa: { nome: string; nif: string; morada: string };
  funcionario: { codigo: string; nome: string; cargo: string; departamento: string; bi: string; nif: string; numeroInss: string; iban: string; dataAdmissao: string };
  periodo: { ano: number; mes: number };
  linhas: LinhaRecibo[];
  baseTributavel: string;
  materiaColetavel: string;
  escalaoIrt: number;
  diasFalta: number;
  avisos: string[];
  parametrosValidados: boolean;
}

export function reciboApi(r: ReciboModelo & { employee?: { name: string; code: string } }, detalhe: boolean) {
  return {
    id: r.id,
    numero: r.number,
    funcionarioId: r.employeeId,
    funcionario: r.employee ? { nome: r.employee.name, codigo: r.employee.code } : undefined,
    ano: r.year,
    mes: r.month,
    bruto: money(r.gross),
    inssTrabalhador: money(r.inssWorker),
    inssEmpresa: money(r.inssEmployer),
    irt: money(r.irt),
    totalDescontos: money(r.deductions),
    liquido: money(r.net),
    custoEmpresa: money(r.employerCost),
    ...(detalhe ? { detalhe: r.snapshot as unknown as SnapshotRecibo } : {}),
  };
}
