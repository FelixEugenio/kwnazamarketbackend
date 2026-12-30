// Dados iniciais (sem dados fictícios): empresa, loja, taxas base, permissões predefinidas e UM administrador.
// Usado pelo seed (prisma/seed.ts) e, se ADMIN_EMAIL, ADMIN_PASSWORD e EMPRESA_NOME estiverem definidas, também no arranque da API
// (assim a aplicação já vem com o administrador na 1.ª execução, sem passos manuais). Só cria algo se NÃO existir nenhuma empresa.
import type { PrismaClient } from "@prisma/client";
import { PERMISSOES_PREDEFINIDAS } from "../shared/labels";
import { hashSegredo } from "../shared/security";

export interface DadosIniciais {
  adminEmail: string;
  adminPassword: string;
  adminNome: string;
  empresaNome: string;
  razaoSocial: string;
  nif: string;
  endereco: string;
  municipio: string;
  provincia: string;
  telefone: string;
  email: string;
  lojaNome: string;
  lojaCodigo: string;
  prefixoDocumento: string;
}

export interface ResultadoInicial {
  criada: boolean;
  empresa?: string;
  loja?: string;
  admin?: string;
}

const PADRAO = { ADMIN_EMAIL: "admin@kwanzamarket.ao", ADMIN_PASSWORD: "Kwanza@2026", EMPRESA_NOME: "KwanzaMarket" } as const;
const v = (nome: string): string => (process.env[nome] ?? "").trim();

/**
 * Lê os dados do ambiente. Com `permitirPadrao` (só fora de produção, para o seed local) usa credenciais por omissão;
 * sem ele devolve null se faltar alguma das três obrigatórias (uma senha pública conhecida num servidor real seria uma falha de segurança).
 */
export function dadosDoAmbiente(permitirPadrao: boolean): DadosIniciais | null {
  const obrigatoria = (nome: keyof typeof PADRAO): string => v(nome) || (permitirPadrao ? PADRAO[nome] : "");
  const adminEmail = obrigatoria("ADMIN_EMAIL").toLowerCase();
  const adminPassword = obrigatoria("ADMIN_PASSWORD");
  const empresaNome = obrigatoria("EMPRESA_NOME");
  if (!adminEmail || !adminPassword || !empresaNome) return null;
  return {
    adminEmail, adminPassword, empresaNome,
    adminNome: v("ADMIN_NOME") || "Administrador",
    razaoSocial: v("EMPRESA_RAZAO_SOCIAL"), nif: v("EMPRESA_NIF"), endereco: v("EMPRESA_ENDERECO"), municipio: v("EMPRESA_MUNICIPIO"),
    provincia: v("EMPRESA_PROVINCIA"), telefone: v("EMPRESA_TELEFONE"), email: v("EMPRESA_EMAIL"),
    lojaNome: v("LOJA_NOME") || "Loja Principal", lojaCodigo: v("LOJA_CODIGO") || "L1", prefixoDocumento: v("DOCUMENT_PREFIX") || "KM",
  };
}

export async function criarDadosIniciais(db: PrismaClient, d: DadosIniciais): Promise<ResultadoInicial> {
  if ((await db.company.count()) > 0) return { criada: false };
  if (!/^\S+@\S+\.\S+$/.test(d.adminEmail)) throw new Error("ADMIN_EMAIL inválido.");
  if (d.adminPassword.length < 10 || !/[A-Za-z]/.test(d.adminPassword) || !/\d/.test(d.adminPassword)) {
    throw new Error("ADMIN_PASSWORD: mínimo 10 caracteres, com pelo menos uma letra e um número.");
  }
  const passwordHash = await hashSegredo(d.adminPassword);

  const empresa = await db.company.create({
    data: { name: d.empresaNome, legalName: d.razaoSocial, nif: d.nif, address: d.endereco, municipality: d.municipio, province: d.provincia, phone: d.telefone, email: d.email },
  });
  const loja = await db.store.create({ data: { companyId: empresa.id, name: d.lojaNome, code: d.lojaCodigo, documentPrefix: d.prefixoDocumento } });
  await db.user.create({ data: { companyId: empresa.id, storeId: loja.id, name: d.adminNome, email: d.adminEmail, role: "administrador", passwordHash } });

  for (const [role, ps] of Object.entries(PERMISSOES_PREDEFINIDAS)) {
    if (role === "administrador") continue;
    await db.rolePermission.createMany({ data: ps.map((permission) => ({ companyId: empresa.id, role: role as never, permission })) });
  }

  // Taxas base. CONFIRME com o seu contabilista/legislação em vigor antes de faturar; o motivo de isenção deve citar a norma aplicável.
  await db.taxRate.create({ data: { companyId: empresa.id, name: "IVA 14%", percentage: "14" } });
  await db.taxRate.create({ data: { companyId: empresa.id, name: "Isento", percentage: "0", exemptionReason: "Isento de IVA (indicar o artigo aplicável do Código do IVA)" } });

  return { criada: true, empresa: empresa.name, loja: loja.name, admin: d.adminEmail };
}
