// Gera um ficheiro HTML por tipo de email em ./email-preview/ para ver o desenho no browser (sem enviar nada).
// Uso: npm run email:preview   (depois abra email-preview/index.html)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CATALOGO } from "../src/modules/notifications/notification.catalog";
import { montarEmail } from "../src/modules/notifications/email/email.design";
import { renderizar } from "../src/modules/notifications/notification.types";

const EXEMPLO: Record<string, string | number> = {
  nome: "Arroz Tio Lucas 1kg", codigo: "ARZ001", saldo: "3", minimo: "10", numero: "FR 2026/0042", total: "12500.00", notaCredito: "NC 2026/0003",
  fundo: "20000.00", diferenca: "-500.00", metodo: "Multicaixa Express", vendaNumero: "FR 2026/0042", motivo: "Cliente cancelou", dispositivo: "Caixa 1",
  canal: "EMAIL", erro: "timeout", descricao: "Início de sessão num dispositivo novo.", papel: "gerente", data: "28/10/2026", vendas: 37, despesas: "8500.00",
  titulo: "Aviso de manutenção", mensagem: "O sistema ficará indisponível domingo às 03:00.", empresa: "Minimercado Sol", email: "ana@exemplo.ao",
  quando: "28/10/2026 20:15", minutos: 15,
};

const pasta = join(process.cwd(), "email-preview");
mkdirSync(pasta, { recursive: true });
const links: string[] = [];
for (const def of Object.values(CATALOGO)) {
  const titulo = renderizar(def.titulo, EXEMPLO);
  const corpo = renderizar(def.corpo, EXEMPLO);
  const { html } = montarEmail({ tipo: def.tipo, titulo, corpo, vars: EXEMPLO, rota: def.rota });
  const ficheiro = `${def.tipo.replace(/[^a-z0-9]+/gi, "_")}.html`;
  writeFileSync(join(pasta, ficheiro), html);
  links.push(`<li><a href="${ficheiro}">${def.tipo}</a> — ${titulo}</li>`);
}
writeFileSync(join(pasta, "index.html"), `<!doctype html><meta charset="utf-8"><title>Pré-visualização de emails</title><h1>Emails do KwanzaMarket</h1><ul>${links.join("")}</ul>`);
console.log(`Gerados ${links.length} emails em ${pasta}`);
