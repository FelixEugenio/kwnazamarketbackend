// Redefine a palavra-passe de um utilizador (por omissão, o administrador mais antigo) quando ela foi esquecida.
// Também desbloqueia a conta (tentativas falhadas) e reativa-a. Corre contra a base de dados indicada em DATABASE_URL.
//
// Variáveis: NOVA_SENHA (obrigatória, mín. 10 caracteres com letra e número); EMAIL (opcional: sem ele usa o administrador mais antigo).
// Uso (ver docs): npx tsx prisma/redefinir-senha.ts
import { PrismaClient } from "@prisma/client";
import { hashSegredo } from "../src/shared/security";

async function main(): Promise<void> {
  const nova = (process.env.NOVA_SENHA ?? "").trim();
  if (nova.length < 10 || !/[A-Za-z]/.test(nova) || !/\d/.test(nova)) throw new Error("NOVA_SENHA deve ter pelo menos 10 caracteres, com letra e número.");
  const email = (process.env.EMAIL ?? "").trim().toLowerCase();
  const db = new PrismaClient();
  try {
    const alvo = email
      ? await db.user.findUnique({ where: { email } })
      : await db.user.findFirst({ where: { role: "administrador" }, orderBy: { createdAt: "asc" } });
    if (!alvo) throw new Error(email ? `Não existe utilizador com o email ${email}.` : "Não existe nenhum administrador. Corra primeiro o seed.");
    await db.user.update({ where: { id: alvo.id }, data: { passwordHash: await hashSegredo(nova), failedLogins: 0, lockedUntil: null, active: true } });
    console.log(`Palavra-passe redefinida para: ${alvo.email}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
