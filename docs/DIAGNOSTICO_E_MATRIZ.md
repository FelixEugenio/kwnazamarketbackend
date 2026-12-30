# Diagnóstico do front-end e matriz de funcionalidades

## Diagnóstico (ficheiros reais analisados)

- **Web**: Next.js (App Router) + TypeScript, ~12 mil linhas, 14 módulos em `src/app/(app)/`. **Mobile**: Expo/React Native, ~3,9 mil linhas, só vendas. Os tipos de domínio (`lib/types.ts` ↔ `domain/types.ts`) são **idênticos** nos dois.
- Toda a lógica de negócio está no cliente (`StoreProvider.tsx`, `lib/calc.ts`) e os dados vivem em `localStorage`/AsyncStorage com dados de demonstração (`lib/seed.ts`). Não existia backend, autenticação real nem autorização no servidor.
- Chamadas simuladas: `services/multicaixa.ts` (gateway simulado) e `app/api/multicaixa/webhook/route.ts`.

## Riscos encontrados e como o backend os resolve

| Risco no front-end atual | Correção no backend |
|---|---|
| Totais, impostos, troco e stock calculados no browser | Calculados no servidor com decimal.js; `totalVisto` do cliente só serve para detetar preço divergente |
| `pinGerente` em texto no estado do cliente e comparado no cliente | Hash Argon2id em `Store.managerPinHash`; validado no servidor; nunca devolvido |
| Permissões só na UI | `exigirPermissao` em todas as rotas + validação nos serviços |
| Numeração por contador local | `DocumentSequence` atómica (INSERT … ON CONFLICT) por loja/tipo/ano |
| Stock como número editável | `StockLevel` só muda via `StockMovement` na mesma transação |
| Dinheiro em `number` (float) | `NUMERIC(14,2)`; API serializa em **strings** (`"1234.50"`) |
| Multicaixa apenas simulado | adaptador `PaymentGateway` (desativado; real recusado em produção) |
| Sem multi-tenant | `companyId` e `storeId` vêm do JWT validado; nunca do corpo |

## Matriz funcionalidade → endpoint → serviço → modelo

| Funcionalidade do front-end | Endpoint(s) `/api/v1` | Serviço | Modelos |
|---|---|---|---|
| Login, utilizador atual, trocar utilizador | `/auth/login`, `/refresh`, `/logout`, `/me` | AuthService | User, RefreshToken |
| Utilizadores e permissões (Utilizadores) | `/users`, `/users/roles/permissions` | UsersService | User, RolePermission |
| Configurações (empresa, loja, PIN, stock negativo) | `GET/PUT /store` | store.routes | Company, Store |
| Produtos (lista, ficha, importação) | `/products`, `/products/by-barcode/:codigo` | CatalogService | Product, ProductBarcode, StockLevel |
| Categorias / taxas | `/categories`, `/tax-rates` | CatalogService | Category, TaxRate |
| Clientes / fornecedores | `/customers`, `/suppliers` | PartiesService | Customer, Supplier |
| POS: finalizar venda | `POST /sales` | SalesService | Sale, SaleLine, Payment, StockMovement, CashMovement |
| Vendas suspensas | **cliente** (local); não é facto fiscal/stock | — | — |
| Vendas: histórico, impressão | `GET /sales`, `/sales/:id` | SalesService | Sale… |
| Receber fatura pendente (recibo) | `POST /sales/:id/receipts` | SalesService | Sale (RECIBO), Payment, CashMovement |
| Anular → nota de crédito | `POST /sales/:id/void` | SalesService | Sale (NOTA_CREDITO), StockMovement |
| Pagamento Multicaixa QR/Referência | `/payments/multicaixa/webhook`, `/payments/:id` | PaymentsService | Payment |
| Stock: movimentos, transferência, inventário | `/stock/levels`, `/movements`, `/transfers`, `/counts` | StockService | StockLevel, StockMovement |
| Caixa: abrir, fechar, movimentos | `/cash/sessions`, `/cash/movements` | CashService | CashSession, CashMovement |
| Compras e receção | `/purchases`, `/purchases/:id/receive` | PurchasesService | Purchase, PurchaseLine |
| Despesas | `/expenses` | ExpensesService | Expense, CashMovement |
| Relatórios / dashboard | `/reports/summary`, `/top-products`, `/sales-by-day` | ReportsService | (leitura) |
| Auditoria | `/audit-logs` | AuditService | AuditLog |
| Offline / sincronização | `/sync/push`, `/pull`, `/status`, `/conflicts` | SyncService | SyncOperation |
| Notificações (sino, histórico, preferências, admin) | `/notifications*`, `/notification-preferences`, `/admin/notification-deliveries*` | Notification* | Notification, Recipient, Preference, Delivery, Template, Outbox, AuditLog |

## Vocabulário

Papéis e permissões mantêm os nomes do front (`administrador|gerente|operador|stock`; `produtos.editar`, `precos.alterar`, `descontos.aplicar`, `vendas.cancelar`, `despesas.registar`, `relatorios.ver`, `caixa.gerir`, `utilizadores.gerir`, `configuracoes.aceder`). Os métodos de pagamento aceitam o rótulo do front (`"Multicaixa Express (QR)"`) **ou** o código (`MULTICAIXA_QR`). O "Administrador da plataforma" do prompt **não foi criado**: o front só tem papéis de empresa/loja.
