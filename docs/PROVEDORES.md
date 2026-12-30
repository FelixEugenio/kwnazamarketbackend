# Fornecedores de email e SMS

O sistema só conhece as interfaces `EmailProvider` e `SmsProvider` (`src/modules/notifications/providers.ts`). Há dois adaptadores:

| Adaptador | Quando | Estado |
|---|---|---|
| `desativado` (por omissão) | não envia nada e **falha visivelmente** (sem fingir sucesso) | testado em lógica |
| `http` genérico | produção: `POST` JSON com `Authorization: Bearer` para `EMAIL_HTTP_URL`/`SMS_HTTP_URL` | **nunca testado contra um fornecedor real** |

Contrato do adaptador HTTP — email: `{ from, to, subject, html, text, reference }`; SMS: `{ sender, to, text, reference }`; resposta esperada `{ "id": "…" }`. Quase nenhum fornecedor usa exatamente este formato: **escreva um adaptador** (uma classe com `enviar()`) para o escolhido e registe-o em `criarEmailProvider/criarSmsProvider`.

## O que verificar antes de escolher (não foi verificado por mim)

- **Email**: domínio próprio verificado (SPF, DKIM, DMARC), limites e preços, webhooks de entrega/devolução (*bounce*), gestão de *unsubscribe* se houver mensagens não transacionais.
- **SMS em Angola**: cobertura nas operadoras (Unitel, Africell, Movicel), preços por mensagem, **registo/aprovação de *sender ID***, limites, suporte a caracteres acentuados (GSM-7 vs. UCS-2 muda o tamanho/custo), API e webhooks de estado.
- Pedir contas de teste e enviar para números reais **antes** de afirmar que funciona.

Nunca coloque chaves no repositório: use variáveis de ambiente/gestor de segredos.
