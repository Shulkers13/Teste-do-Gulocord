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

## 2.4 Estrutura plana — a que está funcionando

O repositório foi publicado assim:

```
package.json          package-lock.json     index.html
vite.config.ts        tsconfig.json         render.yaml
.env.example          README.md             DEPLOY.md
server/               src/                  .github/
```

Com `package.json` na raiz, os Root Directory são:

| Serviço | Root Directory | Build | Start / Publish |
| --- | --- | --- | --- |
| Web Service (API) | `server` | `npm install` | `npm start` |
| Static Site (site) | *(vazio)* | `npm install && npm run build` | `dist` |

A pasta `.github`, `.node-version`, `salas-chat` e os arquivos `.md` não
atrapalham o build. Confira que `.node-version` contém `20` (ou superior).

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

## 2.6 Erro `Cannot find package 'express' imported from .../server/index.js`

Esse erro significa que o arquivo foi encontrado, mas as **dependências do
backend não foram instaladas**. O `npm install` rodou só na pasta do frontend.

A configuração correta é a da **§2.4** (estrutura plana):

| Campo | Web Service (API) | Static Site (site) |
| --- | --- | --- |
| Root Directory | `server` | *(vazio)* |
| Build Command | `npm install` | `npm install && npm run build` |
| Start / Publish | `npm start` | `dist` |

Regras importantes:

- No serviço da **API**, o build deve ser **apenas `npm install`**. Se você pôs
  `npm install && npm run build`, o build quebra (o backend não tem script
  `build`).
- O **Start Command da API** é `npm start`. Como o Root Directory é `server`,
  o comando `node server/index.js` não funcionaria — não existe `server/server`.
- No log de build da API precisa aparecer algo como `added 9x packages`.
- Salve e use **Manual Deploy → Clear build cache & deploy**.

### Alternativa: tudo em um único Web Service

Se preferir não ter dois serviços:

- Root Directory: *(vazio)*
- Build Command:
  `npm install && npm run build && npm --prefix server install`
- Start Command: `node server/index.js`
- Variáveis: `DATABASE_URL`, `ADMIN_PASSWORD`, `TURN_*`.

Nesse modo o próprio backend serve o site e o frontend detecta a API sozinho
(não precisa de Static Site nem de `VITE_SERVER_URL`).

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

Aí sim o Root Directory precisa do prefixo:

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

use `Gulocord_Arena` como Root do site e `Gulocord_Arena/server` como Root da API.

Se o repositório estiver assim **sem** a pasta extra, use vazio para o site e
`server` para a API (é o que o `render.yaml` deste projeto assume — estrutura plana da §2.4).

## 7. Chat: marcadores, mensagens privadas e anexos

- **Marcadores de presença**: quando alguém entra ou sai, o servidor grava uma
  mensagem do tipo `system` no canal `geral` (`Fulano entrou na sala` /
  `Fulano saiu da sala`). Ela aparece centralizada, com ícone e horário, e
  fica no histórico do Neon. Um `ALTER TABLE` no `initDb` adiciona a coluna
  `kind` em bancos já existentes.
- **Mensagem privada**: botão direito em uma pessoa → **Mensagem privada**.
  Abre um painel só entre os dois. O canal é `dm:<uid1>:<uid2>` (ordem fixa),
  validado no servidor: só os participantes recebem e leem o histórico.
- **Anexos**: continuam funcionando no geral e na DM. O arquivo vai para o
  Neon e qualquer participante pode abrir a imagem em tela cheia ou baixar o
  arquivo pelo botão de download.

## 8. Calls temporárias

As calls criadas por pessoas (pela barra lateral ou pelo painel admin) agora
são **compartilhadas pelo servidor** e **desaparecem quando ficam vazias**:

- `Voz 1`, `Voz 2` e `Voz 3` são fixas e nunca somem.
- Uma call nova é transmitida para todos (`voice:channels`).
- O servidor remove a call assim que o último participante sai, desloga, é
  desconectado por admin ou cai a conexão. O cliente que estava nela volta ao
  chat com o aviso "A call ficou vazia e foi encerrada."
- Calls criadas mas nunca ocupadas têm 20s de tolerância antes de sumir.
- O painel admin também pode excluir uma call temporária para todos; as fixas
  são protegidas.
- `/api/health` informa `dynamicCalls` (quantas existem agora).
- **Sem servidor**, a mesma regra vale localmente: ao sair, a call criada é
  removida da lista e do `localStorage`.

Calls dinâmicas vivem na memória do processo: se o Render reiniciar, elas somem
(mas as mensagens/contas continuam no Neon). É o comportamento esperado para
uma call temporária.

## 9. Chamadas privadas pela DM

Na conversa privada há botões de **ligar** (voz) e **chamada de vídeo**; também
dá para ligar pelo menu de botão direito → **Ligar em chamada privada**.

- Quem liga vê a tela **"Chamando…"** com toque de discagem e pode cancelar.
- Quem recebe vê um aviso em tela cheia com toque, **Aceitar** ou **Recusar**
  (Esc recusa). Sem resposta em 35s, vira chamada perdida.
- A chamada usa um canal oculto `priv:<uidA>:<uidB>`. O servidor só deixa os
  dois participantes entrarem; ela não aparece em "Canais de voz" nem no painel
  admin. Quem está em ligação privada ganha um ícone de telefone em "Na sala".
- Quando um dos dois desliga, a chamada termina para ambos.
- O histórico da DM registra: chamada encerrada (com duração), recusada ou
  perdida — gravado no Neon como mensagem `system` da conversa.
- Exige servidor conectado (no modo local o botão fica desativado).

## 10. Caixa de mensagens diretas

- Botão **Mensagens diretas** na barra lateral e ícone no topo do chat, com
  contador de não lidas.
- A caixa lista as conversas (última mensagem, horário, online/offline e não
  lidas) e, abaixo, quem está online para começar uma conversa nova. Tem busca
  por nome.
- O servidor devolve a lista via `dm:list` (Neon). Quantas estão não lidas é
  calculado com a marca de leitura que cada navegador guarda no `localStorage`.
- Dá para mandar mensagem para quem está offline: fica salva e aparece como não
  lida quando a pessoa entrar.
- Chegou mensagem com a DM fechada: aviso "Nova mensagem de Fulano" e som.

## 11. Senha do perfil

- O login pede **nome + senha** (mínimo 3 caracteres). Nome novo cria o perfil
  já protegido; nome existente só entra com a senha certa.
- No servidor, a senha é guardada com **scrypt + salt** (`users.password_hash`,
  `users.password_salt`). As colunas e a tabela `sessions` são criadas sozinhas
  no próximo deploy (`ALTER TABLE ... IF NOT EXISTS`).
- Ao entrar, o servidor devolve um **token de sessão** (válido por 90 dias). No
  banco fica só o hash do token. O Socket.IO recusa conexões sem sessão válida.
- A foto de perfil fica salva na conta e aparece em qualquer aparelho.
- **Trocar senha** (Configurações → Conta e segurança) pede a senha atual e
  desconecta os outros aparelhos.
- **Proteção contra força bruta**: 8 senhas erradas seguidas para o mesmo nome
  bloqueiam novas tentativas por 10 minutos.
- **Perfis antigos** (criados antes das senhas) ficam sem senha até alguém entrar
  com eles: a primeira senha usada passa a protegê-los. Peça para seus amigos
  entrarem logo depois do deploy.
- Rotas: `POST /api/auth/login`, `POST /api/auth/password`, `POST /api/auth/logout`.
- **Sem servidor**, a senha é verificada com SHA-256 + salt no próprio navegador
  (serve só para aquele aparelho).
- Não existe "esqueci minha senha": um admin pode apagar o perfil no painel para
  o nome ficar livre de novo (isso apaga a conta).

## 12. Limitações e segurança

- **Malha P2P**: indicado para ~4–6 pessoas por call. Para grupos maiores use
  um SFU (LiveKit, Daily) — o sinal de voz atual precisaria ser trocado.
- O login é por nome, sem senha, e o nome "Administrador" é reservado. A senha
  admin viaja no frontend; para produção real, mova o login admin para o
  servidor (JWT/sessão) e troque `ADMIN_PASSWORD`.
- Anexos são guardados como data URL no Postgres. Para arquivos grandes, use
  S3/Cloudinary e salve só a URL.
- Sem `VITE_SERVER_URL` (ou sem conectar pela tela de configurações), o app
  segue 100% local, como antes.
