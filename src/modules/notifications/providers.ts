import type { Env } from "../../config/env";

// Adapter Pattern: o sistema só conhece EmailProvider/SmsProvider. Trocar de fornecedor = novo adaptador.

export class ErroProvider extends Error {
  constructor(message: string, public readonly permanente: boolean) {
    super(message);
  }
}

export interface MensagemEmail {
  para: string;
  assunto: string;
  html: string;
  texto: string;
  /** Identificador interno (id da entrega) — útil para reconciliar webhooks. */
  referencia: string;
}
export interface MensagemSms {
  para: string; // já normalizado +244XXXXXXXXX
  texto: string;
  referencia: string;
}
export interface ResultadoEnvio {
  providerMessageId: string;
}

export interface EmailProvider {
  readonly nome: string;
  enviar(m: MensagemEmail): Promise<ResultadoEnvio>;
}
export interface SmsProvider {
  readonly nome: string;
  enviar(m: MensagemSms): Promise<ResultadoEnvio>;
}

/**
 * Sem fornecedor configurado (EMAIL_PROVIDER/SMS_PROVIDER=desativado): NADA é enviado e a entrega falha de forma
 * permanente e visível (estado FALHADO com este motivo), em vez de fingir que a mensagem seguiu.
 */
export class EmailDesativado implements EmailProvider {
  readonly nome = "desativado";
  async enviar(): Promise<ResultadoEnvio> {
    throw new ErroProvider("envio de email desativado: configure EMAIL_PROVIDER=http", true);
  }
}
export class SmsDesativado implements SmsProvider {
  readonly nome = "desativado";
  async enviar(): Promise<ResultadoEnvio> {
    throw new ErroProvider("envio de SMS desativado: configure SMS_PROVIDER=http", true);
  }
}

async function postJson(url: string, token: string, corpo: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(corpo), signal: ctrl.signal });
    const texto = await r.text();
    if (!r.ok) {
      // 4xx (exceto 408/429) = erro permanente (pedido inválido); 5xx/429/408 = repetível.
      const permanente = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
      throw new ErroProvider(`HTTP ${r.status}`, permanente);
    }
    try {
      return JSON.parse(texto) as Record<string, unknown>;
    } catch {
      return {};
    }
  } catch (e) {
    if (e instanceof ErroProvider) throw e;
    throw new ErroProvider(e instanceof Error && e.name === "AbortError" ? "timeout" : "falha de rede", false);
  } finally {
    clearTimeout(t);
  }
}

/**
 * Adaptador HTTP GENÉRICO. O formato do pedido/resposta é o nosso contrato simples
 * ({ from, to, subject, html, text } → { id }). NÃO está testado contra nenhum fornecedor real:
 * antes de produção, ajuste-o à API do fornecedor escolhido (ver docs/PROVEDORES.md).
 */
export class HttpEmailProvider implements EmailProvider {
  readonly nome = "http";
  constructor(private readonly url: string, private readonly token: string, private readonly from: string, private readonly timeoutMs: number) {}
  async enviar(m: MensagemEmail): Promise<ResultadoEnvio> {
    const r = await postJson(this.url, this.token, { from: this.from, to: m.para, subject: m.assunto, html: m.html, text: m.texto, reference: m.referencia }, this.timeoutMs);
    const id = typeof r.id === "string" ? r.id : undefined;
    if (!id) throw new ErroProvider("resposta do fornecedor sem identificador", false);
    return { providerMessageId: id };
  }
}
export class HttpSmsProvider implements SmsProvider {
  readonly nome = "http";
  constructor(private readonly url: string, private readonly token: string, private readonly sender: string, private readonly timeoutMs: number) {}
  async enviar(m: MensagemSms): Promise<ResultadoEnvio> {
    const r = await postJson(this.url, this.token, { sender: this.sender, to: m.para, text: m.texto, reference: m.referencia }, this.timeoutMs);
    const id = typeof r.id === "string" ? r.id : undefined;
    if (!id) throw new ErroProvider("resposta do fornecedor sem identificador", false);
    return { providerMessageId: id };
  }
}

export function criarEmailProvider(e: Env): EmailProvider {
  return e.EMAIL_PROVIDER === "http" ? new HttpEmailProvider(e.EMAIL_HTTP_URL, e.EMAIL_HTTP_TOKEN, e.EMAIL_FROM, e.NOTIFICATION_SEND_TIMEOUT_MS) : new EmailDesativado();
}
export function criarSmsProvider(e: Env): SmsProvider {
  return e.SMS_PROVIDER === "http" ? new HttpSmsProvider(e.SMS_HTTP_URL, e.SMS_HTTP_TOKEN, e.SMS_SENDER, e.NOTIFICATION_SEND_TIMEOUT_MS) : new SmsDesativado();
}
