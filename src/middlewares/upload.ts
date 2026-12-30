import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "../exceptions";

// Upload de imagem de produto: ficheiro em memória (vai direto para o Cloudinary, nunca para o disco).
// Dois níveis de validação: (1) multer limita o tamanho; (2) verificamos os "magic bytes" — o tipo
// declarado pelo cliente (Content-Type) pode ser falsificado, o conteúdo real não.

export type TipoImagem = "image/jpeg" | "image/png" | "image/webp";

/** Identifica o formato real pelos primeiros bytes. Devolve null se não for JPEG/PNG/WebP. */
export function detetarTipoImagem(b: Buffer): TipoImagem | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

/** Middleware multer para o campo "imagem" (opcional). Sem ficheiro, o pedido segue normalmente. */
export function receberImagem(campo = "imagem") {
  const limite = Math.floor(env().IMAGE_MAX_MB * 1024 * 1024);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: limite, files: 1, fields: 30 } }).single(campo);
  return (req: Request, res: Response, next: NextFunction): void => {
    // Só processa multipart; pedidos JSON passam sem alteração.
    if (!req.is("multipart/form-data")) return next();
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") return next(new PayloadTooLargeException(`A imagem excede o limite de ${env().IMAGE_MAX_MB} MB.`));
        return next(new BadRequestException(`Upload inválido: ${err.message}`));
      }
      if (err) return next(err);
      if (req.file && !detetarTipoImagem(req.file.buffer)) {
        return next(new UnsupportedMediaTypeException("Formato de imagem não suportado. Use JPEG, PNG ou WebP."));
      }
      next();
    });
  };
}

/** Variante obrigatória (PUT /products/:id/image): exige que o ficheiro exista. */
export function exigirImagem(req: Request, _res: Response, next: NextFunction): void {
  if (!req.file) return next(new BadRequestException('Envie a imagem no campo "imagem" (multipart/form-data).'));
  next();
}
