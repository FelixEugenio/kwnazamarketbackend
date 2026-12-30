import type { Db } from "../../infrastructure/prisma";
import type { DadosEmpresaModelo, DadosLojaModelo, EmpresaModelo, LojaModelo } from "./store.model";

export class StoreRepository {
  constructor(private readonly db: Db) {}

  withTx(tx: Db): StoreRepository {
    return new StoreRepository(tx);
  }

  loja(id: string): Promise<LojaModelo> {
    return this.db.store.findUniqueOrThrow({ where: { id } });
  }

  empresa(id: string): Promise<EmpresaModelo> {
    return this.db.company.findUniqueOrThrow({ where: { id } });
  }

  async atualizarEmpresa(id: string, data: DadosEmpresaModelo): Promise<void> {
    await this.db.company.update({ where: { id }, data });
  }

  async atualizarLoja(id: string, data: DadosLojaModelo): Promise<void> {
    await this.db.store.update({ where: { id }, data });
  }
}
