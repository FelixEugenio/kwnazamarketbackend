// Processo separado do servidor HTTP: consome a outbox e envia as notificações externas.
import { iniciarSentry, fecharSentry } from "../infrastructure/sentry";
iniciarSentry();

import { criarContainer } from "../container";
import { desligarPrisma, prisma } from "../infrastructure/prisma";
import { logger } from "../shared/logger";
import { iniciarCicloWorker } from "./runner";

async function main() {
  const c = criarContainer(prisma(), logger);
  const worker = iniciarCicloWorker(c, logger);

  let aParar = false;
  const sair = async () => {
    if (aParar) return;
    aParar = true;
    await worker.parar();
    await desligarPrisma();
    await fecharSentry();
    process.exit(0);
  };
  process.on("SIGTERM", () => void sair());
  process.on("SIGINT", () => void sair());
}

main().catch((erro) => {
  logger.fatal({ err: erro }, "falha no arranque do worker");
  process.exit(1);
});
