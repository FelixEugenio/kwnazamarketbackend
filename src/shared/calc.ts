import { D, r2, soma, ZERO, type Decimal, type DecimalLike } from "./money";

// Cálculos fiscais/comerciais — port da lógica do front-end (lib/calc.ts) mas em Decimal.
// O servidor é a ÚNICA fonte de verdade: totais enviados pelo cliente são ignorados.
// Convenção do projeto: preços de venda já INCLUEM imposto.

export interface LinhaCalculo {
  preco: DecimalLike; // unitário com imposto
  qtd: DecimalLike;
  taxaPct: DecimalLike;
  desconto: DecimalLike; // desconto atribuído à linha
}

/** Distribui um desconto pelas linhas, proporcional ao valor bruto. A última linha absorve o arredondamento. */
export function distribuirDesconto(brutos: DecimalLike[], desconto: DecimalLike): Decimal[] {
  const d = D(desconto);
  const total = soma(brutos);
  if (total.lte(0) || d.lte(0)) return brutos.map(() => ZERO);
  const res: Decimal[] = [];
  let acumulado = ZERO;
  brutos.forEach((b, i) => {
    if (i === brutos.length - 1) {
      res.push(r2(d.minus(acumulado)));
    } else {
      const parte = r2(D(b).div(total).times(d));
      res.push(parte);
      acumulado = acumulado.plus(parte);
    }
  });
  return res;
}

export interface ResumoImposto {
  taxaPct: Decimal;
  incidencia: Decimal;
  imposto: Decimal;
  total: Decimal;
}

export function totaisLinhas(linhas: LinhaCalculo[]) {
  let subtotal = ZERO;
  let desconto = ZERO;
  let imposto = ZERO;
  const porTaxa = new Map<string, ResumoImposto>();
  for (const l of linhas) {
    const bruto = D(l.preco).times(D(l.qtd));
    const liquido = bruto.minus(D(l.desconto));
    const pct = D(l.taxaPct);
    const base = liquido.div(D(1).plus(pct.div(100)));
    const imp = liquido.minus(base);
    subtotal = subtotal.plus(bruto);
    desconto = desconto.plus(D(l.desconto));
    imposto = imposto.plus(imp);
    const chave = pct.toFixed(2);
    const r = porTaxa.get(chave) ?? { taxaPct: pct, incidencia: ZERO, imposto: ZERO, total: ZERO };
    r.incidencia = r.incidencia.plus(base);
    r.imposto = r.imposto.plus(imp);
    r.total = r.total.plus(liquido);
    porTaxa.set(chave, r);
  }
  const total = subtotal.minus(desconto);
  return {
    subtotal: r2(subtotal),
    desconto: r2(desconto),
    total: r2(total),
    imposto: r2(imposto),
    incidencia: r2(total.minus(imposto)),
    resumoImpostos: Array.from(porTaxa.values())
      .sort((a, b) => a.taxaPct.comparedTo(b.taxaPct))
      .map((r) => ({ taxaPct: r.taxaPct, incidencia: r2(r.incidencia), imposto: r2(r.imposto), total: r2(r.total) })),
  };
}

export function totaisCompra(
  linhas: { qtd: DecimalLike; custo: DecimalLike }[],
  desconto: DecimalLike,
  taxaPct: DecimalLike,
) {
  const subtotal = r2(soma(linhas.map((l) => D(l.qtd).times(D(l.custo)))));
  const base = Decimal_max0(subtotal.minus(D(desconto)));
  const imposto = r2(base.times(D(taxaPct).div(100)));
  return { subtotal, desconto: r2(desconto), imposto, total: r2(base.plus(imposto)) };
}

function Decimal_max0(v: Decimal): Decimal {
  return v.lt(0) ? ZERO : v;
}
