# Deploy no Render + Neon + TURN

Agora o app tem um **servidor real** (`server/index.mjs`): serve o frontend (`dist/`), WebSocket para chat/presença/sinalização e grava usuários, canais e mensagens no **Neon (PostgreSQL)**. A voz usa **WebRTC mesh** com as credenciais do seu servidor **TURN**.

## 1. Neon (banco)
1. Crie o projeto no [Neon](https://neon.tech) e copie a **connection string** (com `?sslmode=require`).
2. Rode o schema uma vez (SQL Editor do Neon ou `psql`):
   ```bash
   psql "SUA_CONNECTION_STRING" -f server/schema.sql
   ```

## 2. Render (um único Web Service)
1. New → **Web Service**, conecte este repositório.
2. **Build Command**: `npm install && npm run build` (gera `dist/`)
3. **Start Command**: `node server/index.mjs`
4. Variáveis de ambiente:
   - `DATABASE_URL` = connection string do Neon
   - `ADMIN_PASSWORD` = `EU!` (ou a senha que quiser para o painel admin)
   - `TURN_URL` = `turn:seu-turn:3478` (também pode usar `turns:` para TLS)
   - `TURN_USERNAME` = usuário do TURN
   - `TURN_CREDENTIAL` = senha do TURN
   - `STUN_URL` = opcional (padrão: Google STUN)
5. Deploy. O Render mantém WebSocket aberto nesse serviço — o frontend conecta em `wss://<seu-app>.onrender.com` automaticamente (mesma origem).

## 3. TURN (voz entre amigos)
- Rode um `coturn` (ex.: container no Render/Fly/VM) com `lt-cred-mech` e gere usuário/senha estáticos.
- Sem TURN, a voz só funciona na mesma rede local; com TURN público, funciona entre amigos em redes diferentes.
- Limite de anexo no chat: ~15 MB por arquivo (o servidor aceita payloads até 60 MB por causa do base64).

## Desenvolvimento local
```bash
npm install
npm run build          # gera dist/
DATABASE_URL=postgres://localhost:5432/gulocord node server/index.mjs
# abra http://localhost:8080
```

## Como funciona
- **Login**: nome + foto (sem senha para usuários comuns, como você pediu). Nome novo cria a conta no Neon. Admin entra com `ADMIN_PASSWORD` (`EU!` por padrão).
- **Chat**: mensagens vão por WebSocket e são persistidas no Neon; ao abrir, o servidor manda o histórico.
- **Presença**: a lista "Na sala" é quem está conectado agora (evento `online`).
- **Voz**: entrar no canal avisa o servidor (`voice`), que transmite a lista para todos; cada par cria uma conexão WebRTC direta (o servidor só relay de sinalização `rtc`), usando seu TURN como relay de mídia quando necessário.
- **Admin na sala**: botão direito em uma pessoa → silenciar/ensurdecer no servidor, mover de canal, desconectar, expulsar.

## Observações de segurança
- Sessões ficam em memória do servidor (reiniciar o serviço desloga todo mundo; os dados no Neon persistem).
- O login por nome sem senha é só para demo — em produção, coloque senha de verdade de volta.
- `ADMIN_PASSWORD` em variável de ambiente; nunca commite `.env`.
