# GlobalFlow Spy API

1. `npm install`
2. Copie `.env.example` para `.env` e preencha (`DATABASE_URL` = string de conexão do Supabase).
3. `npm run migrate` (cria as tabelas; também pode colar `schema.sql` no SQL Editor do Supabase).
4. `npm start`. O robô roda na subida e a cada 6 h (`0 */6 * * *`, UTC). Para forçar: `POST /api/admin/run` com o header `x-admin-token`.
5. No front-end, antes do app carregar: `<script>window.SPY_API_ENDPOINT="https://SEU-SERVIDOR/api/offers"</script>` e ajuste `CORS_ORIGIN`.

Precisa de processo sempre ligado (Railway, Render, Fly.io, VPS). Não funciona em serverless (o cron não dispara).

Status: o histórico de 24h só existe depois de ~24 h de coletas; na primeira execução tudo fica ESTÁVEL.
