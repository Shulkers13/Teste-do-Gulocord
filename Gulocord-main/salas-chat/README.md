# GuloCord (React + Socket.IO)

App de chat com texto, voz e tela. Fica na pasta `salas-chat` do repositório.

## Render

- Root Directory: vazio (ou `salas-chat`, os dois funcionam)
- Build Command: `npm install` (o `postinstall` instala o servidor e gera o site)
- Start Command: `npm start`
- Health Check Path: `/api/health`
- Variável `NODE_VERSION` = `22`
- Variáveis: `DATABASE_URL` (Neon), `ADMIN_PASSWORD`, `TURN_URL`,
  `TURN_USERNAME`, `TURN_CREDENTIAL` (ou `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN`)

Confira em `/api/health`: deve mostrar `"persistent": true` e `"turnConfigured": true`.

O banco usa as tabelas `gc_users` e `gc_messages`, então não mexe na tabela
`messages` do app antigo.

## Local

```bash
npm install
npm start      # http://localhost:8787
```
