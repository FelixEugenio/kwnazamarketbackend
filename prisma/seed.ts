// ARRANQUE INICIAL (sem dados fictícios). Cria, uma única vez, o que a aplicação precisa para funcionar:
//   • a sua empresa e a loja principal;
//   • as taxas de imposto base (IVA 14% e Isento);
//   • as permissões predefinidas dos perfis (gerente, operador, stock);
//   • UM utilizador administrador, que depois cria os restantes em Utilizadores.
// Não cria produtos, clientes, fornecedores nem movimentos: esses são os seus, introduzidos na aplicação.
//
// Credenciais iniciais por omissão (só fora de produção), para a aplicação arrancar já utilizável:
//   email: admin@kwanzamarket.ao   palavra-passe: Kwanza@2026   empresa: KwanzaMarket
// MUDE a palavra-passe no primeiro acesso. Em NODE_ENV=production NÃO há valores por omissão: ADMIN_EMAIL, ADMIN_PASSWORD
// e EMPRESA_NOME passam a ser obrigatórios (uma senha pública conhecida num servidor real seria uma falha de segurança).
//
// Uso (variáveis de ambiente; todas substituem os valores por omissão):
//   ADMIN_EMAIL, ADMIN_PASSWORD, EMPRESA_NOME
//   opcionais:     ADMIN_NOME, EMPRESA_RAZAO_SOCIAL, EMPRESA_NIF, EMPRESA_ENDERECO, EMPRESA_MUNICIPIO, EMPRESA_PROVINCIA,
//                  EMPRESA_TELEFONE, EMPRESA_EMAIL, LOJA_NOME, LOJA_CODIGO, DOCUMENT_PREFIX
// Se já existir uma empresa na base de dados, não faz nada (é seguro repetir).
import { PrismaClient } from "@prisma/client";
import { criarDadosIniciais, dadosDoAmbiente } from "../src/bootstrap/inicial";

const db = new PrismaClient();
const PRODUCAO = process.env.NODE_ENV === "production";

async function main() {
  // Fora de produção, sem variáveis, usa as credenciais por omissão (ver cabeçalho). Em produção são obrigatórias.
  const dados = dadosDoAmbiente(!PRODUCAO);
  if (!dados) throw new Error("Faltam ADMIN_EMAIL, ADMIN_PASSWORD e EMPRESA_NOME (em produção não existem credenciais por omissão).");
  const r = await criarDadosIniciais(db, dados);
  if (!r.criada) {
    console.log("A base de dados já tem uma empresa. Nada a fazer.");
    return;
  }
  console.log(`\nEmpresa «${r.empresa}» criada, com a loja «${r.loja}».`);
  console.log(`Administrador: ${r.admin}`);
  if (!PRODUCAO && !process.env.ADMIN_PASSWORD?.trim()) console.log("Palavra-passe inicial: Kwanza@2026  (mude-a no primeiro acesso)");
  console.log("Entre na aplicação e defina o PIN do gerente em Configurações, crie os utilizadores, as categorias e os produtos.");
  console.log("Taxas criadas: IVA 14% e Isento — confirme-as com o seu contabilista.\n");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
