import { v2 as cloudinary } from "cloudinary";
import type { Env } from "../config/env";
import { ExternalServiceException, ServiceUnavailableException } from "../exceptions";
import type { Logger } from "../shared/logger";

// Armazenamento de imagens de produtos.
// - CloudinaryImageStorage: envia para o Cloudinary (precisa de credenciais reais em CLOUDINARY_*).
// - ImagensDesativadas: sem Cloudinary configurado, o envio de imagens é recusado com um erro claro.

export interface ImagemGuardada {
  url: string;
  publicId: string;
}

export interface ImageStorage {
  readonly nome: string;
  /** Envia a imagem. `chave` identifica o produto (pasta por empresa para isolar tenants). */
  guardar(buffer: Buffer, opcoes: { empresaId: string; produtoId: string }): Promise<ImagemGuardada>;
  /** Apaga a imagem; nunca lança erro (falhar a apagar não deve bloquear o pedido — fica registado). */
  remover(publicId: string): Promise<void>;
}

export class CloudinaryImageStorage implements ImageStorage {
  readonly nome = "cloudinary";

  constructor(private readonly e: Pick<Env, "CLOUDINARY_CLOUD_NAME" | "CLOUDINARY_API_KEY" | "CLOUDINARY_API_SECRET" | "CLOUDINARY_FOLDER">, private readonly log?: Logger) {
    cloudinary.config({ cloud_name: e.CLOUDINARY_CLOUD_NAME, api_key: e.CLOUDINARY_API_KEY, api_secret: e.CLOUDINARY_API_SECRET, secure: true });
  }

  guardar(buffer: Buffer, { empresaId, produtoId }: { empresaId: string; produtoId: string }): Promise<ImagemGuardada> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: `${this.e.CLOUDINARY_FOLDER}/${empresaId}/produtos`,
          // Um public_id por produto: substituir a imagem sobrepõe a anterior (sem lixo acumulado).
          public_id: produtoId,
          overwrite: true,
          invalidate: true,
          resource_type: "image",
          // Limita o tamanho guardado e deixa o Cloudinary escolher o melhor formato/qualidade na entrega.
          transformation: [{ width: 1200, height: 1200, crop: "limit" }, { quality: "auto", fetch_format: "auto" }],
        },
        (err, r) => {
          if (err || !r) {
            this.log?.error({ err: err?.message }, "falha no upload para o Cloudinary");
            reject(new ExternalServiceException("Cloudinary", "Não foi possível guardar a imagem. Tente novamente."));
            return;
          }
          resolve({ url: r.secure_url, publicId: r.public_id });
        },
      );
      stream.end(buffer);
    });
  }

  async remover(publicId: string): Promise<void> {
    try {
      await cloudinary.uploader.destroy(publicId, { invalidate: true });
    } catch (err) {
      this.log?.warn({ err: (err as Error).message, publicId }, "falha ao apagar imagem no Cloudinary");
    }
  }
}

/** Sem Cloudinary configurado: recusa o envio (503) em vez de devolver um URL que não existe. */
export class ImagensDesativadas implements ImageStorage {
  readonly nome = "desativado";
  async guardar(): Promise<ImagemGuardada> {
    throw new ServiceUnavailableException("O envio de imagens está desativado nesta instalação (IMAGE_STORAGE=cloudinary + credenciais CLOUDINARY_*).");
  }
  async remover(): Promise<void> {
    /* nada foi guardado */
  }
}

export function criarImageStorage(e: Env, log?: Logger): ImageStorage {
  return e.IMAGE_STORAGE === "cloudinary" ? new CloudinaryImageStorage(e, log) : new ImagensDesativadas();
}
