// Documento OpenAPI 3.0 da API. Mantido à mão numa tabela compacta para ficar fácil de rever
// (cada linha = método, caminho, resumo, permissão exigida). Os esquemas detalhados de cada corpo
// vivem nos ficheiros *.schemas.ts (Zod) junto de cada módulo.

type Metodo = "get" | "post" | "put" | "patch" | "delete";
type Linha = [Metodo, string, string, string?, boolean?]; // método, caminho, resumo, permissão, público

const ROTAS: Record<string, Linha[]> = {
  Autenticação: [
    ["post", "/auth/login", "Iniciar sessão (devolve access + refresh token)", undefined, true],
    ["post", "/auth/refresh", "Renovar sessão (rotação do refresh token)", undefined, true],
    ["post", "/auth/logout", "Terminar a sessão atual"],
    ["post", "/auth/logout-all", "Terminar todas as sessões do utilizador"],
    ["post", "/auth/change-password", "Alterar a própria palavra-passe"],
    ["get", "/auth/me", "Utilizador autenticado e permissões"],
  ],
  Utilizadores: [
    ["get", "/users", "Listar utilizadores", "utilizadores.gerir"],
    ["post", "/users", "Criar utilizador", "utilizadores.gerir"],
    ["patch", "/users/{id}", "Atualizar utilizador", "utilizadores.gerir"],
    ["post", "/users/{id}/reset-password", "Redefinir palavra-passe", "utilizadores.gerir"],
    ["get", "/users/roles/permissions", "Permissões por papel", "utilizadores.gerir"],
    ["put", "/users/roles/{papel}/permissions", "Definir permissões de um papel", "utilizadores.gerir"],
  ],
  Loja: [
    ["get", "/store", "Dados da empresa e da loja"],
    ["put", "/store", "Atualizar configurações", "configuracoes.aceder"],
  ],
  Catálogo: [
    ["get", "/products", "Listar produtos (pesquisa por nome/código/barras)"],
    ["get", "/products/by-barcode/{codigo}", "Obter produto por código de barras"],
    ["get", "/products/{id}", "Obter produto"],
    ["post", "/products", "Criar produto (JSON ou multipart/form-data com ficheiro no campo \"imagem\": JPEG/PNG/WebP, guardado no Cloudinary)", "produtos.editar"],
    ["put", "/products/{id}/image", "Definir/substituir a imagem do produto (multipart, campo \"imagem\")", "produtos.editar"],
    ["delete", "/products/{id}/image", "Remover a imagem do produto", "produtos.editar"],
    ["patch", "/products/{id}", "Atualizar produto (preço exige precos.alterar; controlo de versão)", "produtos.editar"],
    ["get", "/categories", "Listar categorias"],
    ["post", "/categories", "Criar categoria", "produtos.editar"],
    ["put", "/categories/{id}", "Atualizar categoria", "produtos.editar"],
    ["delete", "/categories/{id}", "Remover categoria", "produtos.editar"],
    ["get", "/tax-rates", "Listar taxas de imposto"],
    ["post", "/tax-rates", "Criar taxa", "configuracoes.aceder"],
    ["put", "/tax-rates/{id}", "Atualizar taxa", "configuracoes.aceder"],
  ],
  "Clientes e fornecedores": [
    ["get", "/customers", "Listar clientes"],
    ["post", "/customers", "Criar cliente"],
    ["put", "/customers/{id}", "Atualizar cliente"],
    ["get", "/suppliers", "Listar fornecedores", "produtos.editar"],
    ["post", "/suppliers", "Criar fornecedor", "produtos.editar"],
    ["put", "/suppliers/{id}", "Atualizar fornecedor", "produtos.editar"],
  ],
  Stock: [
    ["get", "/stock/levels", "Saldos de stock da loja"],
    ["get", "/stock/movements", "Histórico de movimentos", "produtos.editar"],
    ["post", "/stock/movements", "Registar movimento (entrada, saída, perda, ajuste)", "produtos.editar"],
    ["post", "/stock/transfers", "Transferir entre loja e reserva", "produtos.editar"],
    ["post", "/stock/counts", "Inventário físico", "produtos.editar"],
  ],
  Caixa: [
    ["get", "/cash/sessions/current", "Sessão de caixa aberta"],
    ["get", "/cash/sessions", "Listar sessões", "caixa.gerir"],
    ["post", "/cash/sessions", "Abrir caixa", "caixa.gerir"],
    ["post", "/cash/sessions/{id}/close", "Fechar caixa", "caixa.gerir"],
    ["get", "/cash/sessions/{id}/movements", "Movimentos da sessão", "caixa.gerir"],
    ["post", "/cash/movements", "Movimento manual (entrada/saída)", "caixa.gerir"],
  ],
  Vendas: [
    ["get", "/sales", "Listar documentos de venda"],
    ["get", "/sales/{id}", "Obter documento"],
    ["post", "/sales", "Registar venda (idempotente via idempotencyKey; totais calculados no servidor)"],
    ["post", "/sales/{id}/receipts", "Registar recibo sobre fatura pendente"],
    ["post", "/sales/{id}/void", "Anular venda (nota de crédito)", "vendas.cancelar"],
  ],
  Pagamentos: [
    ["post", "/payments/multicaixa/webhook", "Webhook Multicaixa (assinatura HMAC)", undefined, true],
    ["get", "/payments/{id}", "Estado de um pagamento"],
  ],
  Compras: [
    ["get", "/purchases", "Listar compras", "produtos.editar"],
    ["get", "/purchases/{id}", "Obter compra", "produtos.editar"],
    ["post", "/purchases", "Criar compra", "produtos.editar"],
    ["put", "/purchases/{id}", "Atualizar compra não recebida", "produtos.editar"],
    ["post", "/purchases/{id}/receive", "Receber mercadoria (atualiza stock uma só vez)", "produtos.editar"],
  ],
  Despesas: [
    ["get", "/expenses", "Listar despesas", "despesas.registar"],
    ["post", "/expenses", "Registar despesa", "despesas.registar"],
  ],
  "Recursos Humanos": [
    ["get", "/hr/dashboard", "Painel de RH", "rh.ver"],
    ["get", "/hr/settings", "Parâmetros legais de RH (com estado de validação)", "rh.ver"],
    ["put", "/hr/settings", "Atualizar parâmetros legais / marcar como validados", "rh.salarios"],
    ["get", "/hr/holidays", "Feriados nacionais do ano", "rh.ver"],
    ["get", "/hr/absence-reasons", "Catálogo de motivos de falta", "rh.ver"],
    ["get", "/hr/employees", "Listar funcionários (salários só com rh.salarios)", "rh.ver"],
    ["post", "/hr/employees", "Criar funcionário", "rh.gerir"],
    ["get", "/hr/employees/{id}", "Obter funcionário", "rh.ver"],
    ["patch", "/hr/employees/{id}", "Atualizar funcionário", "rh.gerir"],
    ["post", "/hr/employees/{id}/terminate", "Cessar contrato", "rh.gerir"],
    ["post", "/hr/employees/{id}/reactivate", "Reativar funcionário", "rh.gerir"],
    ["get", "/hr/employees/{id}/leave-balance", "Saldo de férias do ano", "rh.ver"],
    ["get", "/hr/leaves", "Listar marcações de férias", "rh.ver"],
    ["post", "/hr/leaves", "Pedir/marcar férias", "rh.gerir"],
    ["post", "/hr/leaves/{id}/approve", "Aprovar férias", "rh.gerir"],
    ["post", "/hr/leaves/{id}/reject", "Rejeitar férias", "rh.gerir"],
    ["post", "/hr/leaves/{id}/cancel", "Cancelar férias", "rh.gerir"],
    ["get", "/hr/absences", "Listar faltas", "rh.ver"],
    ["post", "/hr/absences", "Registar falta", "rh.gerir"],
    ["delete", "/hr/absences/{id}", "Apagar falta", "rh.gerir"],
    ["get", "/hr/days-off", "Listar folgas", "rh.ver"],
    ["post", "/hr/days-off", "Registar folga", "rh.gerir"],
    ["delete", "/hr/days-off/{id}", "Apagar folga", "rh.gerir"],
    ["get", "/hr/overtime", "Listar horas extra", "rh.ver"],
    ["post", "/hr/overtime", "Registar horas extra", "rh.gerir"],
    ["delete", "/hr/overtime/{id}", "Apagar horas extra", "rh.gerir"],
    ["get", "/hr/adjustments", "Listar prémios/descontos do mês", "rh.salarios"],
    ["post", "/hr/adjustments", "Registar prémio/desconto", "rh.salarios"],
    ["delete", "/hr/adjustments/{id}", "Apagar prémio/desconto", "rh.salarios"],
    ["get", "/hr/payroll", "Listar folhas salariais", "rh.salarios"],
    ["post", "/hr/payroll", "Criar folha do mês (rascunho)", "rh.salarios"],
    ["get", "/hr/payroll/{id}", "Detalhe da folha com recibos", "rh.salarios"],
    ["get", "/hr/payroll/{id}/summary", "Resumo INSS/IRT do mês", "rh.salarios"],
    ["post", "/hr/payroll/{id}/recalculate", "Recalcular rascunho", "rh.salarios"],
    ["post", "/hr/payroll/{id}/close", "Fechar folha (numera os recibos)", "rh.salarios"],
    ["post", "/hr/payroll/{id}/pay", "Marcar folha como paga", "rh.salarios"],
    ["delete", "/hr/payroll/{id}", "Apagar folha em rascunho", "rh.salarios"],
    ["get", "/hr/payslips", "Listar recibos", "rh.salarios"],
    ["get", "/hr/payslips/{id}", "Recibo de vencimento completo", "rh.salarios"],
  ],
  Relatórios: [
    ["get", "/reports/summary", "Resumo do período", "relatorios.ver"],
    ["get", "/reports/top-products", "Produtos mais vendidos", "relatorios.ver"],
    ["get", "/reports/sales-by-day", "Vendas por dia", "relatorios.ver"],
  ],
  Auditoria: [["get", "/audit-logs", "Registos de auditoria", "configuracoes.aceder"]],
  Sincronização: [
    ["post", "/sync/push", "Enviar operações pendentes (resultado individual por operação)"],
    ["get", "/sync/pull", "Obter alterações desde um cursor"],
    ["get", "/sync/status", "Estado da sincronização"],
    ["get", "/sync/conflicts", "Listar conflitos", "vendas.cancelar"],
    ["post", "/sync/conflicts/{id}/resolve", "Resolver conflito", "vendas.cancelar"],
  ],
  Notificações: [
    ["get", "/notifications", "Histórico paginado (filtros: estado, categoria, prioridade, período)"],
    ["get", "/notifications/unread-count", "Contador de não lidas"],
    ["patch", "/notifications/read-all", "Marcar todas como lidas"],
    ["patch", "/notifications/{id}/read", "Marcar como lida/não lida"],
    ["patch", "/notifications/{id}/archive", "Arquivar"],
    ["get", "/notification-preferences", "Preferências do utilizador"],
    ["put", "/notification-preferences", "Atualizar preferências"],
    ["get", "/admin/notification-deliveries", "Monitorizar entregas", "configuracoes.aceder"],
    ["get", "/admin/notification-deliveries/metrics", "Métricas da fila", "configuracoes.aceder"],
    ["post", "/admin/notification-deliveries/{id}/retry", "Reprocessar entrega falhada (auditado)", "configuracoes.aceder"],
    ["post", "/admin/notification-outbox/{id}/retry", "Reprocessar evento da outbox", "configuracoes.aceder"],
    ["post", "/admin/notifications/announcements", "Enviar comunicado", "configuracoes.aceder"],
    ["post", "/webhooks/email", "Webhook de estado de email (HMAC)", undefined, true],
    ["post", "/webhooks/sms", "Webhook de estado de SMS (HMAC)", undefined, true],
  ],
};

function construirPaths() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [tag, linhas] of Object.entries(ROTAS)) {
    for (const [metodo, caminho, resumo, permissao, publico] of linhas) {
      const params = [...caminho.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
      (paths[`/api/v1${caminho}`] ??= {})[metodo] = {
        tags: [tag],
        summary: resumo,
        description: permissao ? `Permissão exigida: \`${permissao}\`` : undefined,
        security: publico ? [] : [{ bearerAuth: [] }],
        parameters: params.length ? params : undefined,
        requestBody: ["post", "put", "patch"].includes(metodo) ? { content: { "application/json": { schema: { type: "object" } } } } : undefined,
        responses: {
          "200": { description: "Sucesso" },
          "400": { $ref: "#/components/responses/Erro" },
          "401": { $ref: "#/components/responses/Erro" },
          "403": { $ref: "#/components/responses/Erro" },
          "422": { $ref: "#/components/responses/Erro" },
        },
      };
    }
  }
  paths["/health"] = { get: { tags: ["Infra"], summary: "Liveness", security: [], responses: { "200": { description: "ok" } } } };
  paths["/ready"] = { get: { tags: ["Infra"], summary: "Readiness (verifica a base de dados)", security: [], responses: { "200": { description: "pronto" }, "503": { description: "indisponível" } } } };
  return paths;
}

export const openApiDocument = {
  openapi: "3.0.3",
  info: {
    title: "KwanzaMarket POS — API",
    version: "0.1.0",
    description:
      "API do KwanzaMarket POS. Valores monetários são strings decimais (\"1234.50\"). Datas em ISO 8601 UTC. " +
      "Os documentos emitidos não têm certificação fiscal AGT.",
  },
  servers: [{ url: "http://localhost:4000" }],
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    responses: {
      Erro: {
        description: "Erro",
        content: {
          "application/json": {
            schema: {
              type: "object",
              properties: {
                erro: {
                  type: "object",
                  properties: { codigo: { type: "string" }, mensagem: { type: "string" }, detalhes: {}, correlationId: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
  },
  paths: construirPaths(),
};
