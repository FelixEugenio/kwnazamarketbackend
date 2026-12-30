import { z } from "zod";

// Parâmetros legais do RH. Ficam em DADOS (por empresa), não espalhados pelo código, porque mudam por lei
// (ex.: a tabela do IRT muda quase todos os anos) e porque alguns valores não foram confirmados em fonte oficial.
// Cada parâmetro tem o estado de validação visível na API e no ecrã de Parâmetros de RH.

export interface EscalaoIrt {
  /** Limite inferior do escalão ("excesso de"), em Kz: o imposto aplica-se à parte da matéria coletável acima dele. */
  de: number;
  parcelaFixa: number;
  /** Taxa em percentagem (ex.: 16 = 16%). */
  taxa: number;
}

export interface HrParametros {
  irtEscaloes: EscalaoIrt[];
  /** Subsídios de alimentação + transporte isentos de IRT e INSS, por mês (Kz). O excesso é tributável. */
  isencaoAlimentacaoTransporte: number;
  inssTrabalhadorPct: number;
  inssEmpresaPct: number;
  /** Período normal de trabalho semanal (horas), usado no valor da hora. */
  horasSemanais: number;
  /** Divisor do salário para obter o valor de um dia (desconto de faltas, proporção do mês). */
  divisorDiario: number;
  diasFeriasAnuais: number;
  subsidioFeriasPct: number;
  subsidioNatalPct: number;
  /** Mês (1-12) em que o subsídio de Natal é pago pelo processamento salarial. */
  subsidioNatalMes: number;
  /** Se verdadeiro, quem foi admitido durante o ano recebe o subsídio de Natal proporcional aos meses trabalhados. */
  natalProporcional: boolean;
  /** Majoração (em %) do trabalho suplementar em dia útil: até ao limite anual de horas e acima dele. */
  extraPrimeiraFaixaPct: number;
  extraRestantesPct: number;
  extraLimitePrimeiraFaixaHoras: number;
  /** Majoração (em %) do trabalho em dia de descanso ou feriado. */
  extraDescansoFeriadoPct: number;
  /** Feriados adicionais (AAAA-MM-DD), por exemplo feriados provinciais ou pontes decretadas. */
  feriadosExtra: string[];
}

export interface EstadoValidacao {
  confirmado: boolean;
  fonte: string;
}

const LGT = "Lei n.º 12/23, de 27 de Dezembro (Lei Geral do Trabalho)";

/** Estado de cada parâmetro: "confirmado" = visto em texto legal/oficial; os restantes têm de ser validados por um contabilista. */
export const VALIDACAO_PARAMETROS: Record<keyof HrParametros, EstadoValidacao> = {
  irtEscaloes: { confirmado: true, fonte: "Lei n.º 14/25, de 30 de Dezembro (OGE 2026), art. 21.º e Anexo I; em vigor desde 01/01/2026. A tabela publicada não é contínua entre o 2.º e o 3.º escalão; foi implementada tal como publicada." },
  isencaoAlimentacaoTransporte: { confirmado: false, fonte: "Fontes secundárias indicam 30 000 Kz/mês. O art. 41.º, n.º 2 da Lei 14/25 suspende a eficácia do art. 9.º, n.º 2 do Código do IRT: validar o efeito." },
  inssTrabalhadorPct: { confirmado: true, fonte: "Decreto Presidencial n.º 227/18: trabalhador 3%. Há notícias de aumento para 5% ainda não confirmado pelo INSS; confirme antes de processar." },
  inssEmpresaPct: { confirmado: true, fonte: "Decreto Presidencial n.º 227/18: entidade empregadora 8%. Há notícias de aumento para 10% ainda não confirmado pelo INSS." },
  horasSemanais: { confirmado: false, fonte: "44 horas semanais (fontes secundárias sobre a LGT). Confirmar no art. 148.º da Lei 12/23." },
  divisorDiario: { confirmado: false, fonte: "Convenção usual: salário ÷ 30. Não confirmado na LGT; validar com contabilista." },
  diasFeriasAnuais: { confirmado: false, fonte: `22 dias úteis (fontes secundárias; ${LGT}, art. 204.º). Confirmar no texto oficial.` },
  subsidioFeriasPct: { confirmado: true, fonte: `${LGT}, art. 238.º, n.º 1, al. b): mínimo de 50% do salário base (Ministério do Trabalho).` },
  subsidioNatalPct: { confirmado: true, fonte: `${LGT}, art. 238.º, n.º 1, al. a): mínimo de 50% do salário base, pago até final de Dezembro (Ministério do Trabalho).` },
  subsidioNatalMes: { confirmado: true, fonte: "Prazo legal: até final de Dezembro." },
  natalProporcional: { confirmado: false, fonte: "A proporcionalidade para quem não trabalhou o ano inteiro não foi confirmada; validar." },
  extraPrimeiraFaixaPct: { confirmado: false, fonte: "Percentagem não confirmada na Lei 12/23 (a Lei 7/15, revogada, usava 50% e 75%). Validar." },
  extraRestantesPct: { confirmado: false, fonte: "Ver acima. Validar." },
  extraLimitePrimeiraFaixaHoras: { confirmado: false, fonte: "Ver acima. Validar." },
  extraDescansoFeriadoPct: { confirmado: false, fonte: "Não confirmado. Validar." },
  feriadosExtra: { confirmado: true, fonte: "Definido por si." },
};

/** Tabela do IRT, Grupo A (trabalho dependente), Lei n.º 14/25, Anexo I. */
export const ESCALOES_IRT_2026: EscalaoIrt[] = [
  { de: 0, parcelaFixa: 0, taxa: 0 },
  { de: 150_000, parcelaFixa: 12_500, taxa: 16 },
  { de: 200_000, parcelaFixa: 31_250, taxa: 18 },
  { de: 300_000, parcelaFixa: 49_250, taxa: 19 },
  { de: 500_000, parcelaFixa: 87_250, taxa: 20 },
  { de: 1_000_000, parcelaFixa: 187_250, taxa: 21 },
  { de: 1_500_000, parcelaFixa: 292_250, taxa: 22 },
  { de: 2_000_000, parcelaFixa: 402_250, taxa: 23 },
  { de: 2_500_000, parcelaFixa: 517_250, taxa: 24 },
  { de: 5_000_000, parcelaFixa: 1_117_250, taxa: 24.5 },
  { de: 10_000_000, parcelaFixa: 2_342_250, taxa: 25 },
];

export const PARAMETROS_PREDEFINIDOS: HrParametros = {
  irtEscaloes: ESCALOES_IRT_2026,
  isencaoAlimentacaoTransporte: 30_000,
  inssTrabalhadorPct: 3,
  inssEmpresaPct: 8,
  horasSemanais: 44,
  divisorDiario: 30,
  diasFeriasAnuais: 22,
  subsidioFeriasPct: 50,
  subsidioNatalPct: 50,
  subsidioNatalMes: 12,
  natalProporcional: true,
  extraPrimeiraFaixaPct: 50,
  extraRestantesPct: 75,
  extraLimitePrimeiraFaixaHoras: 30,
  extraDescansoFeriadoPct: 100,
  feriadosExtra: [],
};

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use AAAA-MM-DD.");

/** Validação da atualização dos parâmetros (todos opcionais: só se envia o que muda). */
export const parametrosSchema = z
  .object({
    irtEscaloes: z
      .array(z.object({ de: z.number().min(0), parcelaFixa: z.number().min(0), taxa: z.number().min(0).max(100) }))
      .min(1)
      .max(30)
      .refine((l) => l[0]!.de === 0, "O primeiro escalão tem de começar em 0.")
      .refine((l) => l.every((e, i) => i === 0 || e.de > l[i - 1]!.de), "Os escalões têm de estar por ordem crescente."),
    isencaoAlimentacaoTransporte: z.number().min(0).max(10_000_000),
    inssTrabalhadorPct: z.number().min(0).max(30),
    inssEmpresaPct: z.number().min(0).max(30),
    horasSemanais: z.number().min(1).max(80),
    divisorDiario: z.number().min(20).max(31),
    diasFeriasAnuais: z.number().int().min(1).max(60),
    subsidioFeriasPct: z.number().min(0).max(300),
    subsidioNatalPct: z.number().min(0).max(300),
    subsidioNatalMes: z.number().int().min(1).max(12),
    natalProporcional: z.boolean(),
    extraPrimeiraFaixaPct: z.number().min(0).max(300),
    extraRestantesPct: z.number().min(0).max(300),
    extraLimitePrimeiraFaixaHoras: z.number().min(0).max(1000),
    extraDescansoFeriadoPct: z.number().min(0).max(300),
    feriadosExtra: z.array(dataIso).max(60),
  })
  .partial();
export type ParametrosDto = z.infer<typeof parametrosSchema>;

/** Junta o que está guardado com os valores por omissão (parâmetros novos passam a existir sem migração). */
export function fundirParametros(guardado: unknown): HrParametros {
  const g = guardado && typeof guardado === "object" ? (guardado as Partial<HrParametros>) : {};
  return { ...PARAMETROS_PREDEFINIDOS, ...g };
}
