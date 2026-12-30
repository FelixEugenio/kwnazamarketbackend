import { z } from "zod";
import { D, money } from "../../shared/money";
import type { MovimentoCaixaModelo, SessaoCaixaModelo } from "./cash.model";

const dinheiro = z.string().regex(/^\d+(\.\d{1,2})?$/, "Valor monetário inválido.");

/** Aceita `fundoInicial` (contrato) e `fundo` (nome curto usado por alguns clientes/testes). */
export const abrirCaixaSchema = z
  .object({ fundoInicial: dinheiro.optional(), fundo: dinheiro.optional() })
  .refine((d) => d.fundoInicial !== undefined || d.fundo !== undefined, { message: "Indique o fundo inicial.", path: ["fundoInicial"] })
  .transform((d) => ({ fundoInicial: (d.fundoInicial ?? d.fundo)! }));

export const fecharCaixaSchema = z.object({ contado: dinheiro, obs: z.string().trim().max(300).default("") });

export const movimentoManualSchema = z.object({ tipo: z.enum(["entrada", "saida"]), valor: dinheiro, descricao: z.string().trim().min(3).max(200) });

export type AbrirCaixaDto = z.infer<typeof abrirCaixaSchema>;
export type FecharCaixaDto = z.infer<typeof fecharCaixaSchema>;
export type MovimentoManualDto = z.infer<typeof movimentoManualSchema>;

export interface SessaoCaixaResposta {
  id: string;
  estado: string;
  abertaEm: string;
  fundoInicial: string;
  utilizadorId: string;
  fechadaEm: string | null;
  contado: string | null;
  esperado: string | null;
  diferenca: string | null;
  obsFecho: string | null;
}

export interface MovimentoCaixaResposta {
  id: string;
  data: string;
  tipo: string;
  metodo: string;
  valor: string;
  descricao: string;
  utilizadorId: string;
  vendaId: string | null;
  despesaId: string | null;
}

export function sessaoApi(s: SessaoCaixaModelo): SessaoCaixaResposta {
  return {
    id: s.id,
    estado: s.status,
    abertaEm: s.openedAt.toISOString(),
    fundoInicial: money(D(s.openingFloat)),
    utilizadorId: s.userId,
    fechadaEm: s.closedAt?.toISOString() ?? null,
    contado: s.counted == null ? null : money(D(s.counted)),
    esperado: s.expected == null ? null : money(D(s.expected)),
    diferenca: s.difference == null ? null : money(D(s.difference)),
    obsFecho: s.closeNote,
  };
}

export function movimentoApi(m: MovimentoCaixaModelo): MovimentoCaixaResposta {
  return { id: m.id, data: m.occurredAt.toISOString(), tipo: m.type, metodo: m.method, valor: money(m.amount), descricao: m.description, utilizadorId: m.userId, vendaId: m.saleId, despesaId: m.expenseId };
}
