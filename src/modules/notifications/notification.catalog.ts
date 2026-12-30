import type { Papel, PrioridadeNotificacao } from "@prisma/client";

// Catálogo de eventos: para cada tipo define prioridade, destinatários e modelos por omissão.
// Modelos por canal podem ser sobrepostos por empresa na tabela NotificationTemplate.

export interface DefinicaoEvento {
  tipo: string;
  categoria: "stock" | "vendas" | "caixa" | "compras" | "pagamentos" | "sincronizacao" | "seguranca" | "sistema" | "relatorios" | "comunicados";
  prioridade: PrioridadeNotificacao;
  /** Papéis que recebem (dentro da empresa; e da loja do evento quando existir storeId). */
  papeis: Papel[];
  /** true = só chega a quem ativar explicitamente nas preferências (evita ruído, ex.: cada venda). */
  optIn?: boolean;
  /** Notificar também o utilizador indicado em payload.userId. */
  incluirUtilizadorDoEvento?: boolean;
  titulo: string;
  corpo: string;
  /** Modelos curtos de SMS (sem dados sensíveis). Sem modelo SMS → nunca se envia SMS deste tipo. */
  sms?: string;
  /** true = email transacional de conta/segurança: enviado SEMPRE (as preferências não o desligam). */
  transacional?: boolean;
  /** Rota do front-end associada (navegação a partir da notificação). */
  rota?: string;
}

const ADMIN_GERENTE: Papel[] = ["administrador", "gerente"];

export const CATALOGO: Record<string, DefinicaoEvento> = {
  "stock.low": { tipo: "stock.low", categoria: "stock", prioridade: "HIGH", papeis: [...ADMIN_GERENTE, "stock"], titulo: "Stock baixo: {{nome}}", corpo: "O produto {{nome}} ({{codigo}}) tem {{saldo}} em stock (mínimo {{minimo}}).", rota: "/stock" },
  "stock.out": { tipo: "stock.out", categoria: "stock", prioridade: "CRITICAL", papeis: [...ADMIN_GERENTE, "stock"], titulo: "Produto esgotado: {{nome}}", corpo: "O produto {{nome}} ({{codigo}}) está esgotado.", sms: "KwanzaMarket: produto esgotado - {{nome}}.", rota: "/stock" },
  "sale.completed": { tipo: "sale.completed", categoria: "vendas", prioridade: "LOW", papeis: ["administrador"], optIn: true, titulo: "Venda concluída {{numero}}", corpo: "Venda {{numero}} no valor de {{total}} Kz.", rota: "/vendas" },
  "sale.voided": { tipo: "sale.voided", categoria: "vendas", prioridade: "HIGH", papeis: ADMIN_GERENTE, titulo: "Venda anulada {{numero}}", corpo: "A venda {{numero}} foi anulada (nota de crédito {{notaCredito}}).", rota: "/vendas" },
  "cash.opened": { tipo: "cash.opened", categoria: "caixa", prioridade: "LOW", papeis: ADMIN_GERENTE, optIn: true, titulo: "Caixa aberta", corpo: "Foi aberta uma caixa com fundo inicial de {{fundo}} Kz.", rota: "/caixa" },
  "cash.closed": { tipo: "cash.closed", categoria: "caixa", prioridade: "LOW", papeis: ADMIN_GERENTE, optIn: true, titulo: "Caixa fechada", corpo: "Uma sessão de caixa foi fechada.", rota: "/caixa" },
  "cash.difference": { tipo: "cash.difference", categoria: "caixa", prioridade: "HIGH", papeis: ADMIN_GERENTE, titulo: "Diferença de caixa", corpo: "O fecho de caixa apresentou uma diferença de {{diferenca}} Kz.", rota: "/caixa" },
  "purchase.received": { tipo: "purchase.received", categoria: "compras", prioridade: "NORMAL", papeis: [...ADMIN_GERENTE, "stock"], titulo: "Compra recebida {{numero}}", corpo: "A compra {{numero}} ({{total}} Kz) foi recebida e o stock atualizado.", rota: "/compras" },
  "payment.failed": { tipo: "payment.failed", categoria: "pagamentos", prioridade: "HIGH", papeis: ADMIN_GERENTE, titulo: "Problema num pagamento", corpo: "O pagamento {{metodo}} da venda {{vendaNumero}} não foi concluído ({{motivo}}).", rota: "/vendas" },
  "sync.conflict": { tipo: "sync.conflict", categoria: "sincronizacao", prioridade: "HIGH", papeis: ADMIN_GERENTE, titulo: "Conflito de sincronização", corpo: "Uma operação do dispositivo {{dispositivo}} precisa de resolução ({{motivo}}).", rota: "/sincronizacao" },
  "sync.stock_negative": { tipo: "sync.stock_negative", categoria: "sincronizacao", prioridade: "HIGH", papeis: [...ADMIN_GERENTE, "stock"], titulo: "Stock negativo após sincronização", corpo: "A venda offline {{numero}} deixou o produto {{nome}} com stock negativo. Reveja o inventário.", rota: "/stock" },
  "notification.delivery_failed": { tipo: "notification.delivery_failed", categoria: "sistema", prioridade: "HIGH", papeis: ["administrador"], titulo: "Falha repetida no envio de notificações", corpo: "Uma entrega por {{canal}} falhou após várias tentativas: {{erro}}.", rota: "/notificacoes/entregas" },
  "security.alert": { tipo: "security.alert", categoria: "seguranca", prioridade: "CRITICAL", papeis: ["administrador"], incluirUtilizadorDoEvento: true, titulo: "Alerta de segurança", corpo: "{{descricao}}", sms: "KwanzaMarket: alerta de seguranca na sua conta. Abra a aplicacao.", rota: "/seguranca" },
  "permissions.changed": { tipo: "permissions.changed", categoria: "seguranca", prioridade: "NORMAL", papeis: ["administrador"], incluirUtilizadorDoEvento: true, titulo: "Permissões alteradas", corpo: "As permissões do papel {{papel}} foram alteradas.", rota: "/utilizadores" },
  "daily.summary": { tipo: "daily.summary", categoria: "relatorios", prioridade: "NORMAL", papeis: ADMIN_GERENTE, titulo: "Resumo do dia {{data}}", corpo: "Vendas: {{vendas}} documentos, total {{total}} Kz. Despesas: {{despesas}} Kz.", rota: "/relatorios" },
  // Emails de conta: destinatário = o próprio utilizador (payload.userId); papéis vazios.
  "user.invited": { tipo: "user.invited", categoria: "seguranca", prioridade: "NORMAL", papeis: [], incluirUtilizadorDoEvento: true, transacional: true, titulo: "Bem-vindo ao KwanzaMarket, {{nome}}", corpo: "Foi criada uma conta para si na empresa {{empresa}}. Já pode entrar com o seu email.", rota: "/login" },
  "auth.password_changed": { tipo: "auth.password_changed", categoria: "seguranca", prioridade: "HIGH", papeis: [], incluirUtilizadorDoEvento: true, transacional: true, titulo: "A sua palavra-passe foi alterada", corpo: "A palavra-passe da sua conta foi alterada.", rota: "/login" },
  "auth.account_locked": { tipo: "auth.account_locked", categoria: "seguranca", prioridade: "HIGH", papeis: [], incluirUtilizadorDoEvento: true, transacional: true, titulo: "Conta temporariamente bloqueada", corpo: "Houve várias tentativas de acesso falhadas e a sua conta foi bloqueada por segurança." },
  announcement: { tipo: "announcement", categoria: "comunicados", prioridade: "NORMAL", papeis: ["administrador", "gerente", "operador", "stock"], titulo: "{{titulo}}", corpo: "{{mensagem}}" },
};

export function definicaoDoEvento(tipo: string): DefinicaoEvento | undefined {
  return CATALOGO[tipo];
}
