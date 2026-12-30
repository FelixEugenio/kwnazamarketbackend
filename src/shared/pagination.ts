import { z } from "zod";

export const paginacaoSchema = z.object({
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(200).default(50),
});

export function skipTake(p: { pagina: number; limite: number }) {
  return { skip: (p.pagina - 1) * p.limite, take: p.limite };
}

export function paginado<T>(itens: T[], total: number, p: { pagina: number; limite: number }) {
  return { itens, total, pagina: p.pagina, limite: p.limite, paginas: Math.max(1, Math.ceil(total / p.limite)) };
}
