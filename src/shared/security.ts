import argon2 from "argon2";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

// ---- Palavras-passe e PINs: Argon2id --------------------------------------------------
const OPCOES_ARGON: argon2.Options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export function hashSegredo(valor: string): Promise<string> {
  return argon2.hash(valor, OPCOES_ARGON);
}

export async function verificarSegredo(hash: string, valor: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, valor);
  } catch {
    return false;
  }
}

// ---- Access token (JWT curto) ---------------------------------------------------------
export interface PayloadAcesso {
  sub: string; // userId
  cid: string; // companyId
  sid: string; // storeId
  fam: string; // família do refresh token (permite terminar a sessão)
}

export function assinarAcesso(p: PayloadAcesso): string {
  const e = env();
  return jwt.sign(p, e.JWT_ACCESS_SECRET, { algorithm: "HS256", expiresIn: e.JWT_ACCESS_TTL as jwt.SignOptions["expiresIn"], issuer: "kwanzamarket" });
}

export function verificarAcesso(token: string): PayloadAcesso {
  const dec = jwt.verify(token, env().JWT_ACCESS_SECRET, { algorithms: ["HS256"], issuer: "kwanzamarket" });
  if (typeof dec === "string") throw new Error("token inválido");
  return dec as unknown as PayloadAcesso & jwt.JwtPayload;
}

// ---- Refresh token: opaco, aleatório, guardado só como hash ---------------------------
export function gerarRefreshToken(): { token: string; hash: string } {
  const token = crypto.randomBytes(48).toString("base64url");
  return { token, hash: hashRefresh(token) };
}

export function hashRefresh(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function compararSeguro(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function assinaturaHmac(corpo: string, segredo: string): string {
  return crypto.createHmac("sha256", segredo).update(corpo).digest("hex");
}
