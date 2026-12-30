// O Sentry tem de arrancar ANTES de carregar o resto da aplicação, para instrumentar tudo.
import { iniciarSentry, fecharSentry } from "./infrastructure/sentry";
iniciarSentry();

import { env } from "./config/env";
import { criarApp } from "./app";
import { criarContainer } from "./container";
import { desligarPrisma, prisma } from "./infrastructure/prisma";
import { logger } from "./shared/logger";
import { iniciarCicloWorker } from "./workers/runner";
import { criarDadosIniciais, dadosDoAmbiente } from "./bootstrap/inicial";

/**
 * Se ADMIN_EMAIL, ADMIN_PASSWORD e EMPRESA_NOME estiverem definidas e ainda não existir nenhuma empresa, cria a empresa e o administrador.
 * Assim a aplicação vem pronta a usar no 1.º arranque. Não altera nada se já houver dados; um erro aqui não impede a API de arrancar.
 */
async function garantirAdministradorInicial(): Promise<void> {
  try {
    const dados = dadosDoAmbiente(false);
    if (!dados) {
      if ((await prisma().company.count()) === 0) logger.warn("Sem empresa nem administrador: defina ADMIN_EMAIL, ADMIN_PASSWORD e EMPRESA_NOME para os criar no arranque.");
      return;
    }
    const r = await criarDadosIniciais(prisma(), dados);
    if (r.criada) logger.info({ empresa: r.empresa, admin: r.admin }, "Empresa e administrador iniciais criados");
  } catch (err) {
    logger.error({ err }, "Não foi possível criar a empresa e o administrador iniciais");
  }
}

async function main() {
  const e = env();
  await garantirAdministradorInicial();
  const container = criarContainer(prisma(), logger);
  const app = criarApp(container);
  // Opcional: corre o worker de notificações dentro da API (planos sem workers, ex.: Render Free).
  const worker = e.WORKER_EMBEDDED ? iniciarCicloWorker(container, logger) : null;
  const servidor = app.listen(e.PORT, () => logger.info({ porta: e.PORT, ambiente: e.NODE_ENV, multicaixa: e.MULTICAIXA_MODE }, "API KwanzaMarket iniciada"));

  // Encerramento limpo: deixa terminar os pedidos em curso antes de fechar a ligação à BD.
  const parar = (sinal: string) => {
    logger.info({ sinal }, "a encerrar");
    servidor.close(async () => {
      await worker?.parar();
      await desligarPrisma();
      await fecharSentry();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 15_000).unref();
  };
  process.on("SIGTERM", () => parar("SIGTERM"));
  process.on("SIGINT", () => parar("SIGINT"));
}

main().catch((erro) => {
  logger.fatal({ err: erro }, "falha no arranque");
  process.exit(1);
});
