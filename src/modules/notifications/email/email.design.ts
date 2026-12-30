import { env } from "../../../config/env";
import type { Variaveis } from "../notification.templates";
import { renderizarLayout, type LinhaDetalhe, type TomEmail } from "./email.layout";

// Desenho do email de CADA tipo de evento do catálogo: etiqueta, cor, tabela de detalhes e botão.
// O título e o texto principal vêm do catálogo/modelo da empresa (editáveis); aqui só se define a apresentação.

interface CampoDetalhe {
  rotulo: string;
  variavel: string;
  /** "kz" acrescenta "Kz" ao valor. */
  formato?: "kz";
}

interface DesenhoEmail {
  etiqueta: string;
  tom: TomEmail;
  detalhes?: CampoDetalhe[];
  /** Texto do botão (o destino vem da rota do catálogo). */
  botao?: string;
  /** Rota absoluta alternativa (ex.: "/login" nos emails de conta). */
  rota?: string;
  nota?: string;
  /** Emails de segurança/conta não mostram "gerir preferências" (não podem ser desligados). */
  obrigatorio?: boolean;
  preheader?: string;
}

export const DESENHOS_EMAIL: Record<string, DesenhoEmail> = {
  "stock.low": { etiqueta: "Stock", tom: "aviso", botao: "Ver stock", detalhes: [{ rotulo: "Produto", variavel: "nome" }, { rotulo: "Código", variavel: "codigo" }, { rotulo: "Em stock", variavel: "saldo" }, { rotulo: "Mínimo", variavel: "minimo" }] },
  "stock.out": { etiqueta: "Stock", tom: "critico", botao: "Repor stock", detalhes: [{ rotulo: "Produto", variavel: "nome" }, { rotulo: "Código", variavel: "codigo" }] },
  "sale.completed": { etiqueta: "Vendas", tom: "sucesso", botao: "Ver vendas", detalhes: [{ rotulo: "Documento", variavel: "numero" }, { rotulo: "Total", variavel: "total", formato: "kz" }] },
  "sale.voided": { etiqueta: "Vendas", tom: "aviso", botao: "Ver vendas", detalhes: [{ rotulo: "Venda anulada", variavel: "numero" }, { rotulo: "Nota de crédito", variavel: "notaCredito" }] },
  "cash.opened": { etiqueta: "Caixa", tom: "info", botao: "Abrir caixa", detalhes: [{ rotulo: "Fundo inicial", variavel: "fundo", formato: "kz" }] },
  "cash.closed": { etiqueta: "Caixa", tom: "info", botao: "Ver caixa" },
  "cash.difference": { etiqueta: "Caixa", tom: "aviso", botao: "Rever fecho", detalhes: [{ rotulo: "Diferença", variavel: "diferenca", formato: "kz" }] },
  "purchase.received": { etiqueta: "Compras", tom: "sucesso", botao: "Ver compras", detalhes: [{ rotulo: "Compra", variavel: "numero" }, { rotulo: "Total", variavel: "total", formato: "kz" }] },
  "payment.failed": { etiqueta: "Pagamentos", tom: "aviso", botao: "Ver vendas", detalhes: [{ rotulo: "Método", variavel: "metodo" }, { rotulo: "Venda", variavel: "vendaNumero" }, { rotulo: "Motivo", variavel: "motivo" }] },
  "sync.conflict": { etiqueta: "Sincronização", tom: "aviso", botao: "Resolver conflito", detalhes: [{ rotulo: "Dispositivo", variavel: "dispositivo" }, { rotulo: "Motivo", variavel: "motivo" }] },
  "sync.stock_negative": { etiqueta: "Sincronização", tom: "aviso", botao: "Rever inventário", detalhes: [{ rotulo: "Venda offline", variavel: "numero" }, { rotulo: "Produto", variavel: "nome" }] },
  "notification.delivery_failed": { etiqueta: "Sistema", tom: "aviso", botao: "Ver entregas", detalhes: [{ rotulo: "Canal", variavel: "canal" }, { rotulo: "Erro", variavel: "erro" }] },
  "security.alert": { etiqueta: "Segurança", tom: "seguranca", botao: "Rever segurança", obrigatorio: true, nota: "Se não reconhece esta atividade, altere a palavra-passe e contacte o administrador." },
  "permissions.changed": { etiqueta: "Segurança", tom: "seguranca", botao: "Ver utilizadores", detalhes: [{ rotulo: "Papel", variavel: "papel" }] },
  "daily.summary": { etiqueta: "Relatório", tom: "info", botao: "Abrir relatórios", detalhes: [{ rotulo: "Data", variavel: "data" }, { rotulo: "Documentos de venda", variavel: "vendas" }, { rotulo: "Total vendido", variavel: "total", formato: "kz" }, { rotulo: "Despesas", variavel: "despesas", formato: "kz" }] },
  announcement: { etiqueta: "Comunicado", tom: "info", botao: "Abrir KwanzaMarket" },
  // Emails de conta (transacionais: enviados sempre, independentemente das preferências).
  "user.invited": { etiqueta: "A sua conta", tom: "sucesso", botao: "Entrar no KwanzaMarket", rota: "/login", obrigatorio: true, detalhes: [{ rotulo: "Email de acesso", variavel: "email" }, { rotulo: "Papel", variavel: "papel" }], nota: "Por segurança, a palavra-passe não é enviada por email: peça-a ao administrador e altere-a no primeiro acesso." },
  "auth.password_changed": { etiqueta: "Segurança", tom: "seguranca", botao: "Entrar", rota: "/login", obrigatorio: true, detalhes: [{ rotulo: "Quando", variavel: "quando" }], nota: "Se não foi você, contacte já o administrador: todas as sessões foram terminadas." },
  "auth.account_locked": { etiqueta: "Segurança", tom: "critico", obrigatorio: true, detalhes: [{ rotulo: "Desbloqueio automático em", variavel: "minutos" }], nota: "Se não foi você a tentar entrar, avise o administrador e altere a palavra-passe." },
};

const DESENHO_OMISSAO: DesenhoEmail = { etiqueta: "Notificação", tom: "info", botao: "Abrir KwanzaMarket" };

function formatar(v: string | number | undefined, formato?: "kz"): string | null {
  if (v === undefined || v === "") return null;
  return formato === "kz" ? `${v} Kz` : String(v);
}

export interface EntradaMontagem {
  tipo: string;
  titulo: string;
  corpo: string;
  vars: Variaveis;
  /** Rota do catálogo (ex.: "/stock"). */
  rota?: string;
}

/** Junta o texto (catálogo/modelo da empresa) com o desenho do tipo e devolve o HTML + texto simples. */
export function montarEmail(e: EntradaMontagem): { html: string; texto: string } {
  const d = DESENHOS_EMAIL[e.tipo] ?? DESENHO_OMISSAO;
  const base = env().APP_URL.replace(/\/+$/, "");
  const rota = d.rota ?? e.rota ?? "";
  const detalhes: LinhaDetalhe[] = (d.detalhes ?? []).flatMap((c) => {
    const valor = formatar(e.vars[c.variavel], c.formato);
    return valor === null ? [] : [{ rotulo: c.rotulo, valor }];
  });
  return renderizarLayout({
    preheader: d.preheader ?? e.corpo.slice(0, 110),
    etiqueta: d.etiqueta,
    tom: d.tom,
    titulo: e.titulo,
    paragrafos: e.corpo.split(/\n{2,}/).filter(Boolean),
    detalhes,
    cta: d.botao ? { texto: d.botao, url: `${base}${rota}` } : undefined,
    nota: d.nota,
    urlPreferencias: d.obrigatorio ? undefined : `${base}/notificacoes/preferencias`,
  });
}
