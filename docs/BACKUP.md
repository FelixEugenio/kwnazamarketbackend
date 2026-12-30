# Backup e recuperação

- **Backup lógico diário**: `pg_dump -Fc -h HOST -U USER kwanzamarket > kwanza_$(date +%F).dump` (guardar fora do servidor, cifrado; manter p.ex. 30 diários + 12 mensais).
- **Recuperação**: `createdb kwanza_restore && pg_restore -d kwanza_restore --no-owner kwanza_AAAA-MM-DD.dump`. **Teste a restauração regularmente** — um backup nunca restaurado não é um backup.
- Para perda de dados mínima, ative arquivo WAL/PITR (serviços geridos normalmente têm isto).
- Antes de qualquer migração em produção: backup + ensaio numa cópia.
- Ao restaurar, o worker deve estar parado; ao reiniciá-lo, entregas `PROCESSING` presas voltam à fila e a `dedupeKey` evita notificações repetidas.
- Os documentos de venda e a auditoria são o registo de negócio: não os apague.
