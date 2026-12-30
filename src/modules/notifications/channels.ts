import type { CanalNotificacao } from "@prisma/client";
import { mascararEmail, mascararTelefone } from "../../shared/labels";
import { normalizarTelefoneAO } from "./notification.types";
import { ErroProvider, type EmailProvider, type SmsProvider } from "./providers";

// Strategy Pattern: cada canal sabe enviar uma entrega já preparada (conteúdo renderizado + destino).

export interface EntregaParaEnviar {
  entregaId: string;
  titulo: string;
  corpo: string;
  html?: string;
  texto?: string;
  /** Email do utilizador / telefone do utilizador (conforme o canal). */
  destino: string | null;
}

export type ResultadoCanal =
  | { resultado: "ENTREGUE"; destinoMascarado?: string }
  | { resultado: "ENVIADO"; providerMessageId: string; destinoMascarado: string }
  | { resultado: "FALHA"; erro: string; permanente: boolean; destinoMascarado?: string };

export interface CanalNotificacaoImpl {
  readonly canal: CanalNotificacao;
  enviar(e: EntregaParaEnviar): Promise<ResultadoCanal>;
}

/** Canal interno: a "entrega" é o registo na base de dados (a UI consulta-o). */
export class InternalNotificationChannel implements CanalNotificacaoImpl {
  readonly canal = "INTERNAL" as const;
  async enviar(): Promise<ResultadoCanal> {
    return { resultado: "ENTREGUE" };
  }
}

export class EmailNotificationChannel implements CanalNotificacaoImpl {
  readonly canal = "EMAIL" as const;
  constructor(private readonly provider: EmailProvider) {}
  async enviar(e: EntregaParaEnviar): Promise<ResultadoCanal> {
    if (!e.destino || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.destino)) return { resultado: "FALHA", erro: "Email de destino inválido", permanente: true };
    const mascarado = mascararEmail(e.destino);
    try {
      // "Enviado" significa apenas que o fornecedor ACEITOU o pedido — não que foi entregue.
      const r = await this.provider.enviar({ para: e.destino, assunto: e.titulo, html: e.html ?? `<p>${e.corpo}</p>`, texto: e.texto ?? e.corpo, referencia: e.entregaId });
      return { resultado: "ENVIADO", providerMessageId: r.providerMessageId, destinoMascarado: mascarado };
    } catch (err) {
      return { resultado: "FALHA", erro: erroSeguro(err), permanente: err instanceof ErroProvider && err.permanente, destinoMascarado: mascarado };
    }
  }
}

export class SmsNotificationChannel implements CanalNotificacaoImpl {
  readonly canal = "SMS" as const;
  constructor(private readonly provider: SmsProvider) {}
  async enviar(e: EntregaParaEnviar): Promise<ResultadoCanal> {
    const numero = e.destino ? normalizarTelefoneAO(e.destino) : null;
    if (!numero) return { resultado: "FALHA", erro: "Número de telefone inválido (use +244 9XXXXXXXX)", permanente: true };
    const mascarado = mascararTelefone(numero);
    try {
      const r = await this.provider.enviar({ para: numero, texto: e.corpo.slice(0, 160), referencia: e.entregaId });
      return { resultado: "ENVIADO", providerMessageId: r.providerMessageId, destinoMascarado: mascarado };
    } catch (err) {
      return { resultado: "FALHA", erro: erroSeguro(err), permanente: err instanceof ErroProvider && err.permanente, destinoMascarado: mascarado };
    }
  }
}

/** Mensagem de erro sanitizada: nunca inclui corpo de resposta, tokens ou destinos. */
function erroSeguro(e: unknown): string {
  if (e instanceof ErroProvider) return e.message.slice(0, 120);
  return "erro desconhecido no envio";
}
