import { D, Decimal, r2 } from "../../shared/money";
import type { EscalaoIrt, HrParametros } from "./hr.parametros";

// Regras PURAS do RH (sem base de dados): fáceis de testar e de auditar por um contabilista.
// Todo o dinheiro em Decimal; as datas são tratadas em UTC como "AAAA-MM-DD".

// ------------------------------------------------------------------ Datas e calendário
export function paraData(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function somarDias(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

export interface Feriado {
  data: string;
  nome: string;
}

/**
 * Feriados nacionais (fontes secundárias sobre a LGT; a lista é a confirmar). Móveis: Carnaval (terça, 47 dias antes
 * da Páscoa) e Sexta-feira Santa. Não aplica a regra de "ponte" nem de transferência de feriados que caem ao domingo.
 */
export function feriadosNacionais(ano: number, extras: string[] = []): Feriado[] {
  const p = pascoa(ano);
  const f = (m: number, d: number, nome: string): Feriado => ({ data: iso(new Date(Date.UTC(ano, m - 1, d))), nome });
  const lista: Feriado[] = [
    f(1, 1, "Ano Novo"),
    f(2, 4, "Dia do Início da Luta Armada de Libertação Nacional"),
    { data: iso(somarDias(p, -47)), nome: "Carnaval" },
    f(3, 8, "Dia Internacional da Mulher"),
    { data: iso(somarDias(p, -2)), nome: "Sexta-feira Santa" },
    f(4, 4, "Dia da Paz e Reconciliação Nacional"),
    f(5, 1, "Dia do Trabalhador"),
    f(9, 17, "Dia do Fundador da Nação e do Herói Nacional"),
    f(11, 2, "Dia dos Finados"),
    f(11, 11, "Dia da Independência Nacional"),
    f(12, 25, "Dia de Natal e da Família"),
  ];
  for (const e of extras) if (e.startsWith(`${ano}-`)) lista.push({ data: e, nome: "Feriado adicional" });
  return lista.sort((a, b) => a.data.localeCompare(b.data));
}

/** Dias úteis (segunda a sexta, excluindo feriados) entre duas datas, inclusive. */
export function diasUteis(inicio: string, fim: string, feriados: ReadonlySet<string>): number {
  let n = 0;
  for (let d = paraData(inicio); d <= paraData(fim); d = somarDias(d, 1)) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6 && !feriados.has(iso(d))) n++;
  }
  return n;
}

/** Conjunto de feriados cobrindo todos os anos do intervalo. */
export function conjuntoFeriados(inicio: string, fim: string, extras: string[] = []): Set<string> {
  const s = new Set<string>();
  for (let a = Number(inicio.slice(0, 4)); a <= Number(fim.slice(0, 4)); a++) for (const f of feriadosNacionais(a, extras)) s.add(f.data);
  return s;
}

export function intervalosSobrepoem(a: { inicio: string; fim: string }, b: { inicio: string; fim: string }): boolean {
  return a.inicio <= b.fim && b.inicio <= a.fim;
}

// ------------------------------------------------------------------ Férias
/**
 * Direito a férias do ano. Ano completo: `diasFeriasAnuais`. No ano de admissão: 2 dias úteis por mês completo de trabalho,
 * no máximo o direito anual (fontes secundárias; a validar). `extra` soma dias previstos na lei para situações especiais.
 */
export function direitoFerias(ano: number, admissao: string, p: Pick<HrParametros, "diasFeriasAnuais">, extra = 0): number {
  const anoAdm = Number(admissao.slice(0, 4));
  if (anoAdm > ano) return 0;
  if (anoAdm < ano) return p.diasFeriasAnuais + extra;
  const mes = Number(admissao.slice(5, 7));
  const dia = Number(admissao.slice(8, 10));
  // Meses completos até 31 de Dezembro: admitido a dia 1 conta o próprio mês.
  const meses = 12 - mes + (dia === 1 ? 1 : 0);
  return Math.min(p.diasFeriasAnuais, meses * 2) + extra;
}

// ------------------------------------------------------------------ IRT e INSS
/** Imposto pela tabela: parcela fixa + (matéria coletável − "excesso de") × taxa. Isento no 1.º escalão. */
export function calcularIrt(materiaColetavel: Decimal, escaloes: EscalaoIrt[]): { imposto: Decimal; escalao: number } {
  const mc = D(materiaColetavel);
  let idx = 0;
  for (let i = 0; i < escaloes.length; i++) if (mc.gt(escaloes[i]!.de)) idx = i;
  const e = escaloes[idx]!;
  if (idx === 0) return { imposto: D(0).plus(e.parcelaFixa), escalao: 1 };
  return { imposto: r2(D(e.parcelaFixa).plus(mc.minus(e.de).times(e.taxa).div(100))), escalao: idx + 1 };
}

export function calcularInss(base: Decimal, pct: number): Decimal {
  return r2(D(base).times(pct).div(100));
}

// ------------------------------------------------------------------ Recibo de vencimento
export interface AjusteEntrada {
  tipo: "PROVENTO" | "DESCONTO";
  descricao: string;
  valor: string;
  /** Só relevante nos proventos: se entra na base do INSS e do IRT. */
  tributavel: boolean;
}

export interface EntradaRecibo {
  salarioBase: string;
  subAlimentacao: string;
  subTransporte: string;
  outrosSubsidios: string;
  /** Fração do mês trabalhada (0 a 1): admissão ou cessação a meio do mês. */
  proporcaoMes: number;
  /** Dias de falta que descontam salário neste mês. */
  diasFaltaDescontados: number;
  horasExtraNormais: number;
  /** Horas extra em dia útil já pagas neste ano (para a 1.ª faixa de majoração). */
  horasExtraNormaisAcumuladasAno: number;
  horasExtraDescansoFeriado: number;
  pagarSubsidioFerias: boolean;
  /** Proporção do subsídio de Natal a pagar (0 = não paga neste mês; 1 = inteiro). */
  proporcaoSubsidioNatal: number;
  ajustes: AjusteEntrada[];
}

export interface LinhaRecibo {
  codigo: string;
  descricao: string;
  tipo: "PROVENTO" | "DESCONTO";
  valor: string;
  tributavel: boolean;
}

export interface ResultadoRecibo {
  linhas: LinhaRecibo[];
  remuneracaoBruta: string;
  baseTributavel: string;
  inssTrabalhador: string;
  inssEmpresa: string;
  materiaColetavel: string;
  escalaoIrt: number;
  irt: string;
  totalDescontos: string;
  liquido: string;
  custoEmpresa: string;
  avisos: string[];
}

/**
 * Calcula o recibo de vencimento de UM trabalhador num mês.
 * Base do INSS e do IRT = tudo o que é remuneração tributável (excluindo a parte isenta dos subsídios de alimentação/transporte
 * e os proventos marcados como não tributáveis), já líquida do desconto por faltas. IRT: matéria coletável = base − INSS do trabalhador.
 * Os descontos livres (adiantamentos, etc.) não reduzem a base do imposto.
 */
export function calcularRecibo(e: EntradaRecibo, p: HrParametros): ResultadoRecibo {
  const avisos: string[] = [];
  const prop = Math.min(1, Math.max(0, e.proporcaoMes));
  const base = r2(D(e.salarioBase).times(prop));
  const linhas: LinhaRecibo[] = [];
  const prov = (codigo: string, descricao: string, valor: Decimal, tributavel = true) => {
    if (valor.gt(0)) linhas.push({ codigo, descricao, tipo: "PROVENTO", valor: r2(valor).toFixed(2), tributavel });
  };
  const desc = (codigo: string, descricao: string, valor: Decimal) => {
    if (valor.gt(0)) linhas.push({ codigo, descricao, tipo: "DESCONTO", valor: r2(valor).toFixed(2), tributavel: false });
  };

  prov("SB", prop < 1 ? "Salário base (proporcional)" : "Salário base", base);
  const outros = r2(D(e.outrosSubsidios).times(prop));
  prov("SO", "Outros subsídios", outros);

  // Alimentação + transporte: isentos até ao limite mensal, o excesso é tributável.
  const ali = r2(D(e.subAlimentacao).times(prop));
  const tra = r2(D(e.subTransporte).times(prop));
  prov("SA", "Subsídio de alimentação", ali, false);
  prov("ST", "Subsídio de transporte", tra, false);
  const totalAT = ali.plus(tra);
  const isento = Decimal.min(totalAT, D(p.isencaoAlimentacaoTransporte));
  const excessoAT = totalAT.minus(isento);

  // Trabalho suplementar: valor da hora = salário × 12 ÷ (52 × horas semanais); paga-se a hora com a majoração.
  const valorHora = D(e.salarioBase).times(12).div(D(52).times(p.horasSemanais));
  const faixa1 = Math.max(0, Math.min(e.horasExtraNormais, p.extraLimitePrimeiraFaixaHoras - e.horasExtraNormaisAcumuladasAno));
  const faixa2 = e.horasExtraNormais - faixa1;
  const extraNormal = valorHora.times(D(faixa1).times(1 + p.extraPrimeiraFaixaPct / 100).plus(D(faixa2).times(1 + p.extraRestantesPct / 100)));
  const extraDF = valorHora.times(D(e.horasExtraDescansoFeriado).times(1 + p.extraDescansoFeriadoPct / 100));
  prov("HE", `Trabalho suplementar (${e.horasExtraNormais} h)`, extraNormal);
  prov("HD", `Trabalho em descanso/feriado (${e.horasExtraDescansoFeriado} h)`, extraDF);

  const subFerias = e.pagarSubsidioFerias ? D(e.salarioBase).times(p.subsidioFeriasPct).div(100) : D(0);
  prov("SF", "Subsídio de férias", subFerias);
  const subNatal = D(e.salarioBase).times(p.subsidioNatalPct).div(100).times(Math.min(1, Math.max(0, e.proporcaoSubsidioNatal)));
  prov("SN", "Subsídio de Natal", subNatal);

  let proventosTributaveisExtra = D(0);
  let proventosNaoTributaveisExtra = D(0);
  for (const a of e.ajustes.filter((x) => x.tipo === "PROVENTO")) {
    const v = r2(a.valor);
    prov("AJ", a.descricao, v, a.tributavel);
    if (a.tributavel) proventosTributaveisExtra = proventosTributaveisExtra.plus(v);
    else proventosNaoTributaveisExtra = proventosNaoTributaveisExtra.plus(v);
  }

  // Desconto por faltas (injustificadas e justificadas não remuneradas): salário ÷ divisor × dias, nunca acima do salário.
  const valorDia = D(e.salarioBase).div(p.divisorDiario);
  let faltas = r2(valorDia.times(e.diasFaltaDescontados));
  if (faltas.gt(base)) {
    faltas = base;
    avisos.push("O desconto por faltas foi limitado ao salário base do mês.");
  }
  desc("FA", `Faltas (${e.diasFaltaDescontados} dia(s))`, faltas);

  const baseTributavel = Decimal.max(
    D(0),
    base.plus(outros).plus(excessoAT).plus(extraNormal).plus(extraDF).plus(subFerias).plus(subNatal).plus(proventosTributaveisExtra).minus(faltas),
  );
  const inssTrab = calcularInss(baseTributavel, p.inssTrabalhadorPct);
  const inssEmp = calcularInss(baseTributavel, p.inssEmpresaPct);
  const mc = Decimal.max(D(0), baseTributavel.minus(inssTrab));
  const { imposto, escalao } = calcularIrt(mc, p.irtEscaloes);
  desc("INSS", `INSS (${p.inssTrabalhadorPct}%)`, inssTrab);
  desc("IRT", "IRT", imposto);

  let outrosDescontos = D(0);
  for (const a of e.ajustes.filter((x) => x.tipo === "DESCONTO")) {
    const v = r2(a.valor);
    desc("DD", a.descricao, v);
    outrosDescontos = outrosDescontos.plus(v);
  }

  const bruta = linhas.filter((l) => l.tipo === "PROVENTO").reduce((s, l) => s.plus(l.valor), D(0));
  const totalDescontos = faltas.plus(inssTrab).plus(imposto).plus(outrosDescontos);
  const liquido = bruta.minus(totalDescontos);
  if (liquido.lt(0)) avisos.push("O líquido é negativo: os descontos excedem a remuneração. Reveja os lançamentos.");
  if (D(e.salarioBase).lte(0)) avisos.push("O salário base é zero.");

  return {
    linhas,
    remuneracaoBruta: r2(bruta).toFixed(2),
    baseTributavel: r2(baseTributavel).toFixed(2),
    inssTrabalhador: inssTrab.toFixed(2),
    inssEmpresa: inssEmp.toFixed(2),
    materiaColetavel: r2(mc).toFixed(2),
    escalaoIrt: escalao,
    irt: r2(imposto).toFixed(2),
    totalDescontos: r2(totalDescontos).toFixed(2),
    liquido: r2(liquido).toFixed(2),
    custoEmpresa: r2(bruta.plus(inssEmp)).toFixed(2),
    avisos,
  };
}

/** Proporção do mês trabalhada por quem foi admitido ou cessou nesse mês (convenção: 30 dias; mês completo = 1). */
export function proporcaoDoMes(ano: number, mes: number, admissao: string, cessacao: string | null, divisor = 30): number {
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const inicioMes = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const fimMes = `${ano}-${String(mes).padStart(2, "0")}-${String(diasNoMes).padStart(2, "0")}`;
  const de = admissao > inicioMes ? admissao : inicioMes;
  const ate = cessacao && cessacao < fimMes ? cessacao : fimMes;
  if (ate < de) return 0;
  const dias = Number(ate.slice(8, 10)) - Number(de.slice(8, 10)) + 1;
  if (de === inicioMes && ate === fimMes) return 1;
  return Math.min(divisor, dias) / divisor;
}

/** Meses (inteiros) trabalhados no ano até ao mês indicado, para o subsídio de Natal proporcional. */
export function mesesTrabalhadosNoAno(ano: number, mesAte: number, admissao: string): number {
  if (Number(admissao.slice(0, 4)) < ano) return mesAte;
  if (Number(admissao.slice(0, 4)) > ano) return 0;
  const mes = Number(admissao.slice(5, 7));
  const dia = Number(admissao.slice(8, 10));
  return Math.max(0, mesAte - mes + (dia === 1 ? 1 : 0));
}

// ------------------------------------------------------------------ Faltas: catálogo
export interface MotivoFalta {
  codigo: string;
  descricao: string;
  justificada: boolean;
  /** Dias úteis máximos por ocorrência segundo as fontes consultadas (aviso, não bloqueio). */
  limiteDias: number | null;
  /** Valor por omissão: se o empregador paga o dia. O gestor pode alterá-lo em cada registo. */
  remuneradaPorOmissao: boolean;
}

/** Motivos de falta justificada segundo fontes secundárias sobre a LGT (art. 150.º e seguintes): TODOS a validar. */
export const MOTIVOS_FALTA: MotivoFalta[] = [
  { codigo: "CASAMENTO", descricao: "Casamento do trabalhador", justificada: true, limiteDias: 10, remuneradaPorOmissao: true },
  { codigo: "NASCIMENTO_FILHO", descricao: "Nascimento de filho", justificada: true, limiteDias: 1, remuneradaPorOmissao: true },
  { codigo: "LUTO_PROXIMO", descricao: "Falecimento de cônjuge, pais ou filhos", justificada: true, limiteDias: 8, remuneradaPorOmissao: true },
  { codigo: "LUTO_FAMILIAR", descricao: "Falecimento de avós, sogros, irmãos, netos, genros ou noras", justificada: true, limiteDias: 4, remuneradaPorOmissao: true },
  { codigo: "LUTO_OUTROS", descricao: "Falecimento de tios ou de pessoa do agregado familiar", justificada: true, limiteDias: 2, remuneradaPorOmissao: true },
  { codigo: "ASSISTENCIA_FAMILIA", descricao: "Assistência a familiar do agregado", justificada: true, limiteDias: 3, remuneradaPorOmissao: false },
  { codigo: "FILHO_DOENTE", descricao: "Doença ou acidente de filho menor de 10 anos", justificada: true, limiteDias: null, remuneradaPorOmissao: false },
  { codigo: "EXAME", descricao: "Prestação de exame", justificada: true, limiteDias: 1, remuneradaPorOmissao: false },
  { codigo: "EXAME_FINAL", descricao: "Exame final (escrito ou oral)", justificada: true, limiteDias: 2, remuneradaPorOmissao: false },
  { codigo: "ACTIVIDADE_SINDICAL", descricao: "Atividade sindical", justificada: true, limiteDias: null, remuneradaPorOmissao: false },
  { codigo: "DOENCA", descricao: "Doença (com atestado médico)", justificada: true, limiteDias: null, remuneradaPorOmissao: false },
  { codigo: "OUTRA_JUSTIFICADA", descricao: "Outra falta justificada pelo empregador", justificada: true, limiteDias: null, remuneradaPorOmissao: false },
  { codigo: "INJUSTIFICADA", descricao: "Falta injustificada", justificada: false, limiteDias: null, remuneradaPorOmissao: false },
];

export function motivoFalta(codigo: string): MotivoFalta | undefined {
  return MOTIVOS_FALTA.find((m) => m.codigo === codigo);
}
