# Resolução de problemas

| Sintoma | Causa provável / ação |
|---|---|
| Arranque falha com "Configuração inválida" | `.env` incompleto: ver a lista de variáveis na mensagem; `JWT_ACCESS_SECRET` ≥ 32 caracteres |
| `prisma generate` ou `migrate` dá erro de esquema | o esquema nunca foi validado pelo Prisma; corrigir e reportar (ver `MIGRACOES.md`) |
| `/ready` devolve 503 | PostgreSQL inacessível; verificar `DATABASE_URL` e o *healthcheck* da BD |
| 401 em todos os pedidos após logout/alterar palavra-passe | normal: as sessões foram revogadas; iniciar sessão de novo |
| 401 depois de um refresh | token de refresh reutilizado → a sessão foi revogada por segurança; novo login. Serializar os refresh no cliente |
| 429 | rate limiting (`RATE_LIMIT_*`); no login são `RATE_LIMIT_LOGIN_MAX` por 5 janelas |
| 403 `PROIBIDO` | falta a permissão; ver `GET /auth/me` e `GET /users/roles/permissions` |
| `SEM_CAIXA_ABERTA` | abrir caixa antes de vender (`POST /cash/sessions`) |
| `PRECO_DIVERGENTE` | o preço mudou no servidor; atualizar produtos (`sync/pull`) e confirmar com o cliente |
| Notificações não chegam por email/SMS | o **worker** está a correr? (`docker compose logs worker`); `EMAIL_PROVIDER` ainda `desativado` (não envia); ver `/admin/notification-deliveries` e `lastError` |
| Entregas em `FAILED` | corrigir a causa e `POST /admin/notification-deliveries/:id/retry` |
| Fila a crescer | worker parado ou lento; ver `/admin/notification-deliveries/metrics` |
| Vendas offline com `CONFLITO` | `GET /sync/conflicts` e resolver (gerência) |
| Câmara não abre na PWA | exige HTTPS (exceto `localhost`) e permissão do utilizador; usar pesquisa manual |
| Docker: porta 5432/4000 ocupada | alterar o mapeamento em `docker-compose.yml` |

Pedidos com erro devolvem `correlationId`: pesquise-o nos logs (`docker compose logs api | grep <id>`) e no Sentry (etiqueta `correlation_id`).
