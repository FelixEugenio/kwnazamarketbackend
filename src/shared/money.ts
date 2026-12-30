import Decimal from "decimal.js";

// Dinheiro NUNCA em float. Usamos decimal.js (a mesma base do Prisma.Decimal).
// Arredondamento: metade para cima, 2 casas (Kz). Quantidades: 3 casas.
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type Dec = Decimal;

export type DecimalLike = Decimal | string | number | { toString(): string };

export function D(v: DecimalLike | null | undefined): Decimal {
  if (v === null || v === undefined) return new Decimal(0);
  if (v instanceof Decimal) return v;
  return new Decimal(v.toString());
}

export const ZERO = new Decimal(0);

export function r2(v: DecimalLike): Decimal {
  return D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function r3(v: DecimalLike): Decimal {
  return D(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

/** Serialização para a API: sempre string com 2 casas ("1234.50"). */
export function money(v: DecimalLike): string {
  return r2(v).toFixed(2);
}

export function qty(v: DecimalLike): string {
  return r3(v).toFixed(3);
}

export function soma(valores: DecimalLike[]): Decimal {
  return valores.reduce<Decimal>((a, b) => a.plus(D(b)), ZERO);
}
