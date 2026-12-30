// Ambiente mínimo para testes: nada de segredos reais, nada de fornecedores externos.
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET ??= "segredo-de-teste-com-mais-de-32-caracteres-xxxxxxxx";
process.env.DATABASE_URL ??= "postgresql://kwanza:kwanza@localhost:5432/kwanzamarket_test?schema=public";
process.env.MULTICAIXA_MODE = "desativado";
process.env.EMAIL_PROVIDER = "desativado";
process.env.SMS_PROVIDER = "desativado";
process.env.MULTICAIXA_WEBHOOK_SECRET = "segredo-webhook-de-teste-0123456789";
// Os testes fazem muitos logins seguidos a partir do mesmo IP: sem isto o rate limiting devolveria 429.
process.env.RATE_LIMIT_MAX = "100000";
process.env.RATE_LIMIT_LOGIN_MAX = "100000";
