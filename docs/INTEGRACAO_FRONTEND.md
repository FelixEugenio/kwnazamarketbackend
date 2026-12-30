# Integração com o front-end Next.js

O front-end atual ainda grava tudo em `localStorage` (`services/repositorio.ts`). Esta página descreve como o ligar à API **sem mudar o design**.

## Passos

1. Variável `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1` e `CORS_ORIGINS` do backend com a origem do front.
2. Criar `services/api.ts` com `fetch` + `Authorization: Bearer`, guardando o `accessToken` em memória e o `refreshToken` (idealmente em armazenamento protegido); em `401` tentar `POST /auth/refresh` **uma vez** e repetir o pedido (a rotação invalida o token antigo: serializar as renovações).
3. Substituir, módulo a módulo, as ações de `StoreProvider` por chamadas à API (matriz em `DIAGNOSTICO_E_MATRIZ.md`). O POS passa a enviar **só** `linhas[{produtoId,qtd}]`, `pagamentos`, `desconto`, `pinGerente?`, `idempotencyKey` (gerar um UUID por tentativa de venda e reutilizá-lo em repetições) e `totalVisto`.
4. Mostrar sempre os totais **devolvidos pelo servidor** (o front pode calcular uma pré-visualização, mas não é autoridade).

## Mapeamento de campos (front → API)

| Front | API |
|---|---|
| `preco`, `custo`, `valor`, `total`… (number) | strings decimais `"1234.50"` — converter com cuidado (não somar como float) |
| `categoriaId`, `taxaId`, `fornecedorId` (ids `p1`, `c1`) | UUIDs |
| `barras` | `codigosBarras: string[]` (o primeiro é o principal) |
| `stock`, `stockReserva` | `GET /stock/levels` e `produto.stock*` |
| `metodo: "Multicaixa Express (QR)"` | aceite como rótulo **ou** `MULTICAIXA_QR` |
| `tipo: "fatura-recibo"` | `FATURA_RECIBO` (maiúsculas, `_`) |
| `estado: "Paga"` | `PAGA` |
| `Config.pinGerente` | **removido**: só `PUT /store { pinGerente }` e o servidor guarda hash |
| Vendas suspensas | continuam locais (não afetam stock) |
| Datas `DD/MM/AAAA` | a API usa ISO 8601; formatar no front |

## Erros

Formato `{ "erro": { "codigo", "mensagem", "detalhes", "correlationId" } }`. Códigos: `PEDIDO_INVALIDO` (400, `detalhes[]` por campo), `NAO_AUTENTICADO` (401), `PROIBIDO` (403), `NAO_ENCONTRADO` (404), `CONFLITO` (409), `REGRA_NEGOCIO` (422), `LIMITE_PEDIDOS` (429), `ERRO_INTERNO` (500). Mostre `mensagem` ao utilizador e guarde `correlationId` para suporte.

## Primeiro acesso

`npm run seed` cria o administrador com o `ADMIN_EMAIL`/`ADMIN_PASSWORD` que definir. PIN do gerente de demonstração: `1234`.

## Imagem do produto

Os produtos devolvem `imagemUrl` (string ou `null`). Criar com imagem: `POST /api/v1/products` em `multipart/form-data` com os mesmos campos do JSON e o ficheiro em `imagem` (JPEG, PNG ou WebP, até `IMAGE_MAX_MB`). Em multipart, listas como `codigosBarras` podem repetir o campo. Substituir: `PUT /products/:id/image`; remover: `DELETE /products/:id/image`. O envio de ficheiros tem rate limit por utilizador (`429`). Sem ficheiro, o pedido JSON continua a funcionar.


## Recursos Humanos
Ver `docs/RH_E_SALARIOS.md`. Rotas em `/api/v1/hr/*`; salários só são devolvidos a quem tem a permissão `rh.salarios`.
