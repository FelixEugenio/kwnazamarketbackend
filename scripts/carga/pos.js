// Teste de carga com k6 (https://k6.io). Simula caixas a vender, pesquisar produtos e um gerente a ver relatórios.
// Pré-requisitos: dados de volume (`npm run seed:volume`) e a API a correr com limites altos de rate limit:
//   RATE_LIMIT_MAX=1000000 RATE_LIMIT_LOGIN_MAX=100000   (só para testes! nunca em produção)
// Correr (sem instalar nada, com Docker):
//   docker run --rm -i --network host -e BASE_URL=http://localhost:3000/api/v1 -e SENHA='…' grafana/k6 run - < scripts/carga/pos.js
import http from "k6/http";
import { check, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

const BASE = __ENV.BASE_URL || "http://localhost:3000/api/v1";
const SENHA = __ENV.SENHA;
const CAIXAS = Number(__ENV.CAIXAS || 10);
const DURACAO = __ENV.DURACAO || "2m";
const tVenda = new Trend("duracao_venda", true);
// Vendas recusadas por stock insuficiente: é uma regra de negócio correta (422), não uma falha de desempenho.
const semStock = new Counter("vendas_sem_stock");

// Regista (no máximo 3 vezes por utilizador virtual) o estado HTTP e o corpo das respostas que falham,
// para se perceber PORQUÊ falharam (429 = limite de pedidos; 422 = regra de negócio; 5xx = erro do servidor).
let registadas = 0;
function falhou(r, nome) {
  if (registadas++ < 3) console.warn(`FALHA ${nome}: HTTP ${r.status} ${String(r.body).slice(0, 200)}`);
}

export const options = {
  scenarios: {
    vendas: { executor: "constant-vus", exec: "vender", vus: CAIXAS, duration: DURACAO },
    pesquisa: { executor: "constant-vus", exec: "pesquisar", vus: CAIXAS, duration: DURACAO },
    relatorios: { executor: "constant-vus", exec: "relatorios", vus: 2, duration: DURACAO },
  },
  // Metas do pedido: venda < ~200–300 ms, listagens < ~300 ms (percentil 95). Ajuste ao seu hardware.
  thresholds: {
    http_req_failed: ["rate<0.01"],
    duracao_venda: ["p(95)<300"],
    "http_req_duration{pedido:listar}": ["p(95)<300"],
    "http_req_duration{pedido:barras}": ["p(95)<150"],
    "http_req_duration{pedido:relatorio}": ["p(95)<1500"],
  },
};

function entrar(email) {
  const r = http.post(`${BASE}/auth/login`, JSON.stringify({ email, password: SENHA }), { headers: { "Content-Type": "application/json" } });
  if (r.status !== 200) throw new Error(`login falhou (${r.status}): ${r.body}`);
  return r.json("sessao.accessToken");
}

export function setup() {
  if (!SENHA) throw new Error("Defina SENHA (palavra-passe do administrador).");
  const admin = entrar(__ENV.EMAIL || (() => { throw new Error("Defina EMAIL (administrador) e SENHA."); })());
  const h = { headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" } };
  // A venda exige caixa aberta (cria uma se não houver).
  const atual = http.get(`${BASE}/cash/current`, h);
  if (atual.status !== 200 || !atual.json("id")) http.post(`${BASE}/cash/open`, JSON.stringify({ fundoInicial: "0.00" }), h);
  const lista = http.get(`${BASE}/products?limite=100&pesquisa=CARGA-`, h).json("itens");
  if (!lista || lista.length === 0) throw new Error("Sem produtos de carga. Corra `npm run seed:volume`.");
  // Só produtos com stock: a venda é recusada se o stock for insuficiente (stock negativo desativado).
  const ids = lista.filter((p) => Number(p.stock) >= 50).map((p) => ({ id: p.id, preco: p.preco, barras: p.barras }));
  return { token: admin, produtos: ids.length ? ids : lista.map((p) => ({ id: p.id, preco: p.preco, barras: p.barras })) };
}

const cab = (d) => ({ headers: { Authorization: `Bearer ${d.token}`, "Content-Type": "application/json" } });
const um = (a) => a[Math.floor(Math.random() * a.length)];

export function vender(d) {
  const itens = [um(d.produtos), um(d.produtos)].map((p) => ({ produtoId: p.id, qtd: "1" }));
  // O servidor calcula o total; pagamos com um valor alto em dinheiro (o troco é calculado).
  const corpo = { idempotencyKey: `k6-${__VU}-${__ITER}-${Date.now()}`, tipo: "FATURA_RECIBO", itens, pagamentos: [{ metodo: "DINHEIRO", valor: "100000.00" }] };
  // 422 (ex.: stock insuficiente) conta como resposta esperada: o servidor respondeu corretamente.
  const r = http.post(`${BASE}/sales`, JSON.stringify(corpo), { ...cab(d), tags: { pedido: "venda" }, responseCallback: http.expectedStatuses(201, 422) });
  tVenda.add(r.timings.duration);
  if (r.status === 422 && String(r.body).includes("Stock insuficiente")) semStock.add(1);
  else if (r.status !== 201) falhou(r, "venda");
  check(r, { "venda criada ou recusada por regra (201/422)": (x) => x.status === 201 || (x.status === 422 && String(x.body).includes("Stock insuficiente")) });
  sleep(1);
}

export function pesquisar(d) {
  const p = um(d.produtos);
  const a = http.get(`${BASE}/products?limite=20&pesquisa=${encodeURIComponent("Produto de carga " + Math.floor(Math.random() * 1000))}`, { ...cab(d), tags: { pedido: "listar" } });
  const b = http.get(`${BASE}/products/by-barcode/${p.barras}`, { ...cab(d), tags: { pedido: "barras" } });
  if (a.status !== 200) falhou(a, "listar");
  if (b.status !== 200) falhou(b, "barras");
  check(a, { "listar 200": (x) => x.status === 200 });
  check(b, { "barras 200": (x) => x.status === 200 });
  sleep(0.5);
}

export function relatorios(d) {
  const ate = new Date().toISOString();
  const de = new Date(Date.now() - 30 * 86_400_000).toISOString();
  for (const rota of ["summary", "top-products", "sales-by-day"]) {
    const r = http.get(`${BASE}/reports/${rota}?de=${encodeURIComponent(de)}&ate=${encodeURIComponent(ate)}`, { ...cab(d), tags: { pedido: "relatorio" } });
    check(r, { [`${rota} 200`]: (x) => x.status === 200 });
  }
  sleep(5);
}
