import { escaparHtml } from "../notification.types";

// Layout de email do KwanzaMarket.
// Regras de compatibilidade (clientes de email são piores que browsers antigos):
//  - tabelas + estilos inline (Gmail/Outlook ignoram <style> em muitos casos); o <style> só serve para dark mode/mobile;
//  - largura máxima 600px, fluido em ecrãs pequenos; sem imagens externas nem fontes web (nada a bloquear);
//  - botão "à prova de Outlook": uma célula de tabela com fundo, em vez de CSS de <a>;
//  - TODO o conteúdo dinâmico é escapado aqui; os chamadores passam texto simples, nunca HTML.

export type TomEmail = "info" | "sucesso" | "aviso" | "critico" | "seguranca";

const CORES: Record<TomEmail, { fundo: string; texto: string; faixa: string }> = {
  info: { fundo: "#e8f1ec", texto: "#245a40", faixa: "#2f6b4f" },
  sucesso: { fundo: "#e3f4ea", texto: "#1b6b3a", faixa: "#2f8f5b" },
  aviso: { fundo: "#fdf1d8", texto: "#8a5a00", faixa: "#d9921a" },
  critico: { fundo: "#fbe4e1", texto: "#a32619", faixa: "#c0392b" },
  seguranca: { fundo: "#e4e9f7", texto: "#26418f", faixa: "#3a56b3" },
};

export interface LinhaDetalhe {
  rotulo: string;
  valor: string;
}

export interface EntradaLayout {
  /** Texto de pré-visualização (aparece ao lado do assunto na caixa de entrada). */
  preheader: string;
  etiqueta: string;
  tom: TomEmail;
  titulo: string;
  /** Um ou mais parágrafos de texto simples. */
  paragrafos: string[];
  detalhes?: LinhaDetalhe[];
  cta?: { texto: string; url: string };
  /** Nota pequena sob o conteúdo (ex.: "Se não foi você, ..."). */
  nota?: string;
  /** Hiperligação para as preferências de notificação (omitida nos emails de segurança obrigatórios). */
  urlPreferencias?: string;
}

/** Só permite http(s): evita "javascript:" ou outros esquemas num href. */
export function urlSegura(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function renderizarLayout(e: EntradaLayout): { html: string; texto: string } {
  const c = CORES[e.tom];
  const x = escaparHtml;
  const cta = e.cta && urlSegura(e.cta.url) ? { texto: e.cta.texto, url: urlSegura(e.cta.url)! } : null;

  const paragrafos = e.paragrafos.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1f2d27" class="kz-texto">${x(p)}</p>`).join("");

  const detalhes = e.detalhes?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;border:1px solid #e3e8e5;border-radius:8px;border-collapse:separate;overflow:hidden" class="kz-caixa">${e.detalhes
        .map(
          (d, i) =>
            `<tr><td style="padding:10px 14px;font-size:13px;color:#6b7a73;width:42%;${i > 0 ? "border-top:1px solid #e3e8e5;" : ""}" class="kz-suave">${x(d.rotulo)}</td><td style="padding:10px 14px;font-size:14px;font-weight:bold;color:#1f2d27;text-align:right;${i > 0 ? "border-top:1px solid #e3e8e5;" : ""}" class="kz-texto">${x(d.valor)}</td></tr>`,
        )
        .join("")}</table>`
    : "";

  const botao = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td align="center" bgcolor="${c.faixa}" style="border-radius:8px"><a href="${x(cta.url)}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px">${x(cta.texto)}</a></td></tr></table><p style="margin:0 0 6px;font-size:12px;color:#6b7a73" class="kz-suave">Se o botão não funcionar, copie este endereço para o browser:<br><span style="word-break:break-all">${x(cta.url)}</span></p>`
    : "";

  const nota = e.nota ? `<p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:#6b7a73" class="kz-suave">${x(e.nota)}</p>` : "";

  const prefs = e.urlPreferencias && urlSegura(e.urlPreferencias) ? ` <a href="${x(urlSegura(e.urlPreferencias)!)}" style="color:#6b7a73">Gerir preferências de notificação</a>.` : "";

  const html = `<!doctype html>
<html lang="pt-AO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${x(e.titulo)}</title>
<style>
@media (max-width:620px){.kz-cartao{border-radius:0!important}.kz-pad{padding:20px 16px!important}}
@media (prefers-color-scheme:dark){body,.kz-fundo{background:#0f1613!important}.kz-cartao{background:#18221d!important}.kz-texto{color:#e6efe9!important}.kz-suave{color:#9fb0a6!important}.kz-caixa{border-color:#2b3a32!important}.kz-rodape{border-color:#2b3a32!important}}
</style></head>
<body style="margin:0;padding:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif" class="kz-fundo">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${x(e.preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="kz-fundo" style="background:#f4f6f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="kz-cartao" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:${c.faixa};padding:18px 24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="font-size:19px;font-weight:bold;color:#ffffff;letter-spacing:.2px">KwanzaMarket</td><td align="right" style="font-size:11px;color:#ffffff;opacity:.9;letter-spacing:1px;text-transform:uppercase">${x(e.etiqueta)}</td></tr></table></td></tr>
<tr><td class="kz-pad" style="padding:28px 24px 8px">
<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${c.fundo};color:${c.texto};font-size:11px;font-weight:bold;letter-spacing:.8px;text-transform:uppercase">${x(e.etiqueta)}</span>
<h1 style="margin:14px 0 16px;font-size:22px;line-height:1.3;color:#1f2d27" class="kz-texto">${x(e.titulo)}</h1>
${paragrafos}${detalhes}${botao}${nota}
</td></tr>
<tr><td class="kz-pad kz-rodape" style="padding:16px 24px 24px;border-top:1px solid #e3e8e5;font-size:12px;line-height:1.5;color:#6b7a73"><span class="kz-suave">Recebeu esta mensagem porque tem conta no KwanzaMarket.${prefs}<br>Documentos emitidos pelo sistema em modo de demonstração não têm valor fiscal.</span></td></tr>
</table></td></tr></table></body></html>`;

  // Versão em texto simples (obrigatória para boa entrega e para clientes sem HTML).
  const linhas: string[] = [e.titulo.toUpperCase(), "", ...e.paragrafos.flatMap((p) => [p, ""])];
  if (e.detalhes?.length) linhas.push(...e.detalhes.map((d) => `${d.rotulo}: ${d.valor}`), "");
  if (cta) linhas.push(`${cta.texto}: ${cta.url}`, "");
  if (e.nota) linhas.push(e.nota, "");
  linhas.push("— KwanzaMarket");
  return { html, texto: linhas.join("\n") };
}
