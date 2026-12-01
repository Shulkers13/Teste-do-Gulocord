# GuloCord — Render + Neon + TURN

Este repositório tem duas partes:

| Pasta   | Serviço                        | Render              |
| ------- | ------------------------------ | ------------------- |
| `src/`  | React/Vite (site)              | **Static Site**     |
| `server/` | Node + Express + Socket.IO   | **Web Service**     |

O site funciona sozinho (modo local), mas para os amigos entrarem na mesma sala
e na mesma call ele precisa do backend e das variáveis abaixo.

---

## 1. Neon (mensagens e contas)

1. Crie um projeto no Neon e copie a connection string **pooled** com
   `?sslmode=require`.
2. O servidor cria as tabelas automaticamente na primeira execução
   (`users` e `messages`).
3. No Render, defina `DATABASE_URL` com essa string.
4. Sem `DATABASE_URL` o backend usa memória: funciona para testar, mas perde
   tudo ao reiniciar.

## 2. TURN (voz e vídeo)

Escolha **uma** opção:

**A. TURN estático (Metered, coturn, Xirsys…)**

```
TURN_URL=turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:443?transport=tcp
TURN_USERNAME=...
TURN_CREDENTIAL=...
```

**B. Twilio Network Traversal**

```
TWILIO_ACCOUNT_SID=AC...
TWILIO_AUTH_TOKEN=...
```

O backend expõe `GET /api/turn`; o cliente busca as credenciais e usa no WebRTC.
Sem TURN, só STUN é usado e muitas conexões 4G/redes corporativas falham.

## 2.5 Opção mais simples: UM único serviço

O backend agora serve o `dist/` automaticamente. Então dá para publicar tudo
em um só **Web Service**:

- Root Directory: *(vazio — a raiz do repositório)*
- Build Command:
  `npm install && npm run build && cd server && npm install`
- Start Command: `node server/index.js` (ou `cd server && npm start`)
- Variáveis: `DATABASE_URL`, `ADMIN_PASSWORD`, `TURN_*` (ou `TWILIO_*`).

O site detecta `/api/health` na mesma origem sozinho — não precisa de
`VITE_SERVER_URL` nesse modo. Acesse a URL do serviço e o app já abre
conectado.

> Esse modo também exige o `package.json` na raiz do repositório.

## 3. Backend no Render

1. **New → Web Service**, conecte o repositório.
2. Root directory: `server`
3. Build command: `npm install`
4. Start command: `npm start`
5. Health check: `/api/health`
6. Variáveis: `DATABASE_URL`, `ADMIN_PASSWORD`, `CLIENT_ORIGIN`, `TURN_*` (ou `TWILIO_*`).
   - `CLIENT_ORIGIN` = URL do site, ex.: `https://gulocord-web.onrender.com`
7. Confirme em `https://sua-api.onrender.com/api/health` que aparece
   `"persistent": true` e `"turnConfigured": true`.

> O Render precisa de plano com WebSockets (Web Service comum já suporta).
> Plano free hiberna: a primeira conexão depois de um tempo parado pode demorar.

## 4. Frontend no Render

1. **New → Static Site** apontando para o mesmo repositório.
2. Build: `npm install && npm run build`
3. Publish directory: `dist`
4. Variável `VITE_SERVER_URL=https://sua-api.onrender.com` e faça o deploy.

Alternativa sem rebuild: entre em **Configurações → Servidor e chamadas**,
cole a URL da API e clique em **Conectar**. A URL fica salva no navegador.
Útil para testar o backend sem publicar o site de novo.

## 5. Como funciona

- Conexão via **Socket.IO** autenticada pelo nome (mesmo login do app).
- Presença e mensagens são transmitidas em tempo real; mensagens e anexos vão
  para o **Neon**.
- Entrar em um canal de voz envia `voice:join`, o servidor devolve os peers e
  cria-se uma malha **WebRTC** (áudio do microfone, câmera e tela).
- O áudio remoto continua tocando mesmo voltando para o chat.
- Administradores (`EU!`) podem silenciar, ensurdecer, mover, desconectar e
  expulsar pelo menu de botão direito; o servidor valida a permissão.

## 6. Erro comum: `ENOENT ... /src/package.json`

Se o log do Render mostrar:

```
npm error path /opt/render/project/src/package.json
npm error enoent Could not read package.json
```

**Atenção:** `/opt/render/project/src` é o diretório onde o Render **clona o
repositório** — não é a sua pasta `src` do React. Esse caminho aparece em todo
log de build. O erro significa que, **no repositório**, o `package.json` não
está na raiz do checkout.

Abra o repositório no GitHub e confira o que aparece no primeiro nível.

### Caso A — o GitHub mostra uma pasta envolvendo tudo

```
Gulocord_Arena/
  package.json
  src/
  server/
```

Aí sim o Root Directory resolve:

| Serviço | Root Directory |
| --- | --- |
| Web Service (API) | `Gulocord_Arena/server` |
| Static Site (site) | `Gulocord_Arena` |

### Caso B — o GitHub não mostra `package.json` em lugar nenhum

```
src/
index.html
... (sem package.json)
```

Significa que o envio foi incompleto: só a pasta `src` subiu. Envie para a
**raiz** do repositório também `package.json`, `package-lock.json`,
`index.html`, `vite.config.ts`, `tsconfig.json`, `server/`, `render.yaml` e
`.gitignore`.

### Caso C — já existe `package.json` na raiz

Se o GitHub mostra `package.json` na raiz e mesmo assim o erro persiste, o
serviço está com um **Root Directory antigo salvo** ou o build foi feito em
outro branch. Limpe o campo Root Directory, confira o branch em
**Settings → Build & Deploy** e rode **Manual Deploy → Clear build cache &
deploy**.

### Configuração correta dos dois serviços

| Serviço | Root Directory | Build Command | Start / Publish |
| --- | --- | --- | --- |
| **Web Service** (API) | `server` | `npm install` | `npm start` |
| **Static Site** (site) | *(vazio)* | `npm install && npm run build` | `dist` |

Se o repositório estiver assim:

```
Gulocord_Arena/
  package.json
  src/
  server/
```

use `Gulocord_Arena` como Root do site e
`Gulocord_Arena/server` como Root da API.

Se o repositório estiver assim **sem** a pasta extra, use vazio para o site e
`server` para a API (é o que o `render.yaml` deste projeto assume).

## 7. Limitações e segurança

- **Malha P2P**: indicado para ~4–6 pessoas por call. Para grupos maiores use
  um SFU (LiveKit, Daily) — o sinal de voz atual precisaria ser trocado.
- O login é por nome, sem senha, e o nome "Administrador" é reservado. A senha
  admin viaja no frontend; para produção real, mova o login admin para o
  servidor (JWT/sessão) e troque `ADMIN_PASSWORD`.
- Anexos são guardados como data URL no Postgres. Para arquivos grandes, use
  S3/Cloudinary e salve só a URL.
- Sem `VITE_SERVER_URL` (ou sem conectar pela tela de configurações), o app
  segue 100% local, como antes.
