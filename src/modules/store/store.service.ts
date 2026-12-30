import type { PrismaClient } from "@prisma/client";
import { BadRequestException } from "../../exceptions";
import { emTransacao } from "../../infrastructure/prisma";
import { hashSegredo } from "../../shared/security";
import type { Contexto } from "../../shared/types";
import { auditar } from "../audit/audit.service";
import type { ConfiguracoesDto, ConfiguracoesResposta } from "./store.dto";
import { StoreRepository } from "./store.repository";

export class StoreService {
  constructor(private readonly db: PrismaClient, private readonly repo = new StoreRepository(db)) {}

  // Leitura: nunca devolve o hash do PIN, só se existe.
  async obter(ctx: Contexto): Promise<ConfiguracoesResposta> {
    const [loja, empresa] = await Promise.all([this.repo.loja(ctx.storeId), this.repo.empresa(ctx.companyId)]);
    return {
      empresa: { nome: empresa.name, razaoSocial: empresa.legalName, nif: empresa.nif, endereco: empresa.address, municipio: empresa.municipality, provincia: empresa.province, telefone: empresa.phone, email: empresa.email, moeda: empresa.currency },
      loja: { id: loja.id, nome: loja.name, codigo: loja.code, stockNegativo: loja.allowNegativeStock, prefixoDocumento: loja.documentPrefix, definicoes: loja.settings, temPinGerente: !!loja.managerPinHash },
      aviso: "Documentos sem certificação fiscal AGT.",
    };
  }

  async atualizar(ctx: Contexto, b: ConfiguracoesDto): Promise<void> {
    if (b.definicoes && JSON.stringify(b.definicoes).length > 20_000) throw new BadRequestException("Definições demasiado grandes.");
    // Segredos e dados sensíveis nunca devem ser guardados nas definições livres.
    if (b.definicoes) for (const k of Object.keys(b.definicoes)) if (/pin|pass|secret|token/i.test(k)) delete b.definicoes[k];
    const pinHash = b.pinGerente ? await hashSegredo(b.pinGerente) : undefined;
    await emTransacao(this.db, async (tx) => {
      const repo = this.repo.withTx(tx);
      if (b.empresa) {
        const e = b.empresa;
        await repo.atualizarEmpresa(ctx.companyId, { name: e.nome, legalName: e.razaoSocial, nif: e.nif, address: e.endereco, municipality: e.municipio, province: e.provincia, phone: e.telefone, email: e.email });
      }
      await repo.atualizarLoja(ctx.storeId, { allowNegativeStock: b.stockNegativo, managerPinHash: pinHash, settings: b.definicoes as never });
      await auditar(tx, ctx, { acao: "configuracoes.alteradas", entidade: "Store", entidadeId: ctx.storeId, depois: { ...b, pinGerente: b.pinGerente ? "[alterado]" : undefined } });
    });
  }
}
