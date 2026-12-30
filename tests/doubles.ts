// DUPLOS DE TESTE. Existem só aqui, nunca no código da aplicação: servem para os testes não dependerem de rede
// nem de fornecedores externos. Nada disto é usado em runtime (a configuração só aceita fornecedores reais ou «desativado»).
import crypto from "node:crypto";
import type { CobrancaGateway } from "../src/modules/payments/gateway";
import type { EmailProvider, MensagemEmail, MensagemSms, ResultadoEnvio, SmsProvider } from "../src/modules/notifications/providers";
import type { ImagemGuardada, ImageStorage } from "../src/infrastructure/imageStorage";

export class EmailDeTeste implements EmailProvider {
  readonly nome = "teste";
  readonly enviados: MensagemEmail[] = [];
  async enviar(m: MensagemEmail): Promise<ResultadoEnvio> {
    this.enviados.push(m);
    return { providerMessageId: `TESTE-EMAIL-${crypto.randomUUID()}` };
  }
}

export class SmsDeTeste implements SmsProvider {
  readonly nome = "teste";
  readonly enviados: MensagemSms[] = [];
  async enviar(m: MensagemSms): Promise<ResultadoEnvio> {
    this.enviados.push(m);
    return { providerMessageId: `TESTE-SMS-${crypto.randomUUID()}` };
  }
}

export class ImagensDeTeste implements ImageStorage {
  readonly nome = "teste";
  readonly enviadas: Array<{ publicId: string; bytes: number }> = [];
  readonly apagadas: string[] = [];
  async guardar(buffer: Buffer, { empresaId, produtoId }: { empresaId: string; produtoId: string }): Promise<ImagemGuardada> {
    const hash = crypto.createHash("sha1").update(buffer).digest("hex").slice(0, 12);
    const publicId = `teste/${empresaId}/produtos/${produtoId}`;
    this.enviadas.push({ publicId, bytes: buffer.length });
    return { url: `https://imagens.teste.invalid/${publicId}.jpg?v=${hash}`, publicId };
  }
  async remover(publicId: string): Promise<void> {
    this.apagadas.push(publicId);
  }
}

/** Gateway que só cria a cobrança (id do fornecedor aleatório); a confirmação chega pelo webhook assinado, como na vida real. */
export class GatewayDeTeste implements CobrancaGateway {
  readonly origem = "real" as const;
  async criarCobranca(p: { metodo: "MULTICAIXA_QR" | "MULTICAIXA_REFERENCIA"; valor: string; correlacao: string }) {
    return {
      providerChargeId: `teste_${crypto.randomUUID()}`,
      entidade: "00000",
      referencia: p.metodo === "MULTICAIXA_REFERENCIA" ? "123456789" : undefined,
      qrPayload: p.metodo === "MULTICAIXA_QR" ? `TESTE|${p.valor}|${p.correlacao}` : undefined,
    };
  }
}
