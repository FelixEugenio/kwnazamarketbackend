// Ferramenta de TESTE DE CARGA: gera volume de dados sintéticos para medir desempenho. NÃO usar em produção.
// Pré-requisito: `npm run seed` (cria a empresa/loja/administrador).
// Uso:   PRODUTOS=50000 VENDAS=500000 DIAS=365 npm run seed:volume
//        npm run seed:volume -- --limpar        (remove tudo o que este script criou)
// Tudo o que cria tem o prefixo "CARGA-" (código do produto e número da venda), por isso é fácil de apagar.
// NÃO use numa base de dados de produção.
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const PRODUTOS = Number(process.env.PRODUTOS ?? 50_000);
const VENDAS = Number(process.env.VENDAS ?? 500_000);
const DIAS = Number(process.env.DIAS ?? 365);
const LOTE = 5_000;
const uuid = () => crypto.randomUUID();
const entre = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

async function limpar(companyId: string): Promise<void> {
  console.log("A remover dados de carga…");
  // Linhas e pagamentos saem em cascata com a venda.
  const v = await db.sale.deleteMany({ where: { companyId, number: { startsWith: "CARGA-" } } });
  const ids = (await db.product.findMany({ where: { companyId, code: { startsWith: "CARGA-" } }, select: { id: true } })).map((p) => p.id);
  for (let i = 0; i < ids.length; i += LOTE) {
    const parte = ids.slice(i, i + LOTE);
    await db.stockLevel.deleteMany({ where: { productId: { in: parte } } });
    await db.product.deleteMany({ where: { id: { in: parte } } });
  }
  console.log(`Removidas ${v.count} vendas e ${ids.length} produtos.`);
}

async function main(): Promise<void> {
  const nomeEmpresa = process.env.EMPRESA_NOME;
  const empresa = await db.company.findFirst({ where: nomeEmpresa ? { name: nomeEmpresa } : {}, orderBy: { createdAt: "asc" } });
  if (!empresa) throw new Error("Corra primeiro `npm run seed` (empresa não encontrada). Ferramenta de teste de carga: NÃO use em produção.");
  if (process.argv.includes("--limpar")) return limpar(empresa.id);

  const loja = await db.store.findFirstOrThrow({ where: { companyId: empresa.id } });
  const admin = await db.user.findFirstOrThrow({ where: { companyId: empresa.id, role: "administrador" } });
  const taxa = await db.taxRate.findFirstOrThrow({ where: { companyId: empresa.id, name: "IVA 14%" } });
  const categorias = await db.category.findMany({ where: { companyId: empresa.id }, select: { id: true } });
  if ((await db.product.count({ where: { companyId: empresa.id, code: { startsWith: "CARGA-" } } })) > 0) throw new Error("Já existem dados de carga. Use --limpar primeiro.");

  // ---- Produtos (+ código de barras + stock)
  console.log(`A criar ${PRODUTOS} produtos…`);
  const produtos: { id: string; code: string; name: string; price: number; cost: number }[] = [];
  for (let i = 0; i < PRODUTOS; i += LOTE) {
    const n = Math.min(LOTE, PRODUTOS - i);
    const lote = Array.from({ length: n }, (_, k) => {
      const preco = entre(100, 20_000);
      return { id: uuid(), code: `CARGA-${String(i + k + 1).padStart(7, "0")}`, name: `Produto de carga ${i + k + 1}`, price: preco, cost: Math.round(preco * 0.7) };
    });
    produtos.push(...lote);
    await db.product.createMany({ data: lote.map((p) => ({ id: p.id, companyId: empresa.id, code: p.code, name: p.name, categoryId: categorias[entre(0, categorias.length - 1)]?.id, cost: String(p.cost), price: String(p.price), minStock: "5", taxRateId: taxa.id })) });
    await db.productBarcode.createMany({ data: lote.map((p, k) => ({ companyId: empresa.id, productId: p.id, barcode: `9${String(i + k + 1).padStart(12, "0")}`, isPrimary: true })) });
    await db.stockLevel.createMany({ data: lote.map((p) => ({ companyId: empresa.id, storeId: loja.id, productId: p.id, qtyStore: String(entre(0, 200)) })) });
    process.stdout.write(`\r  ${Math.min(i + n, PRODUTOS)}/${PRODUTOS}`);
  }
  console.log();

  // ---- Vendas (FATURA_RECIBO pagas em dinheiro, distribuídas pelos últimos DIAS dias)
  console.log(`A criar ${VENDAS} vendas…`);
  const agora = Date.now();
  for (let i = 0; i < VENDAS; i += LOTE) {
    const n = Math.min(LOTE, VENDAS - i);
    const vendas: Parameters<typeof db.sale.createMany>[0]["data"] = [];
    const linhas: Parameters<typeof db.saleLine.createMany>[0]["data"] = [];
    const pagamentos: Parameters<typeof db.payment.createMany>[0]["data"] = [];
    for (let k = 0; k < n; k++) {
      const id = uuid();
      const quando = new Date(agora - Math.random() * DIAS * 86_400_000);
      let total = 0;
      for (let l = entre(1, 6); l > 0; l--) {
        const p = produtos[entre(0, produtos.length - 1)];
        const qtd = entre(1, 4);
        total += p.price * qtd;
        linhas.push({ saleId: id, productId: p.id, name: p.name, code: p.code, qty: String(qtd), unitPrice: String(p.price), unitCost: String(p.cost), taxPct: "14" });
      }
      const imposto = Math.round((total * 14) / 114);
      vendas.push({ id, companyId: empresa.id, storeId: loja.id, number: `CARGA-${String(i + k + 1).padStart(8, "0")}`, type: "FATURA_RECIBO", status: "PAGA", issuedAt: quando, userId: admin.id, subtotal: String(total - imposto), total: String(total), tax: String(imposto), received: String(total) });
      pagamentos.push({ companyId: empresa.id, saleId: id, method: "DINHEIRO", amount: String(total), status: "REGISTADO" });
    }
    await db.sale.createMany({ data: vendas });
    await db.saleLine.createMany({ data: linhas });
    await db.payment.createMany({ data: pagamentos });
    process.stdout.write(`\r  ${Math.min(i + n, VENDAS)}/${VENDAS}`);
  }
  console.log();
  await db.$executeRawUnsafe("ANALYZE"); // atualiza as estatísticas do planeador para as medições serem realistas
  console.log("Concluído. Para remover: npm run seed:volume -- --limpar");
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());
