# GuloCord-main-final.zip — deploy no Render

## 1. O conteudo e a estrutura corretos

Baixe `Gulocord-main-final.zip` e extraia. O arquivo contem uma pasta chamada
`Gulocord-main/`. Envie **o conteudo dela** para a raiz do repositorio GitHub.

```text
raiz do repositorio/
  android/
  salas-chat/
    server/
    src/
    package.json
    package-lock.json
    README.md
    tsconfig.json
    vite.config.ts
  src/                     frontend servido pelo Render
  .gitignore
  .node-version
  DEPLOY.md
  index.html
  package.json
  package-lock.json
  render.yaml
  start.mjs
  tsconfig.json
  vite.config.ts
```

Nao envie uma pasta a mais, nao renomeie `salas-chat/` e nao coloque o
`package.json` dentro de `src/`. Nao sao enviados `node_modules/`, `dist/` ou
arquivos `.env` com segredos.

## 2. Render — um unico Web Service

Crie/conecte um Web Service Node e configure:

| Campo | Valor |
| --- | --- |
| Root Directory | *(vazio)* |
| Build Command | `npm install && npm run build && cd salas-chat/server && npm install --omit=dev` |
| Start Command | `node start.mjs` |
| Health Check Path | `/api/health` |
| Node | `22.16.0` (arquivo `.node-version`) |

Esse serviço serve o frontend, API REST, Socket.IO e WebRTC signaling na mesma
origem. Nao crie um Static Site separado para este pacote.

## 3. Variaveis de ambiente

Configure no Environment do Web Service:

| Variavel | Uso |
| --- | --- |
| `DATABASE_URL` | Connection string do Neon/Postgres com SSL |
| `ADMIN_PASSWORD` | Senha do painel administrativo |
| `TURN_URL` | URL(s) TURN, separadas por virgula |
| `TURN_USERNAME` | Usuario do seu servidor TURN |
| `TURN_CREDENTIAL` | Credencial do seu servidor TURN |

Twilio pode ser usado como alternativa via `TWILIO_ACCOUNT_SID` e
`TWILIO_AUTH_TOKEN`. Render fornece `PORT` e `RENDER_EXTERNAL_URL`.
Nunca coloque valores reais no `.env.example` ou no GitHub.

## 4. Build e inicializacao

O frontend ativo esta em `src/` e o Vite gera `dist/` na raiz. O backend
Express/Socket.IO fica em `salas-chat/server/` e serve esse mesmo `dist/`.
O `start.mjs` confirma que o build e as dependencias do servidor existem antes
de iniciar:

1. Instala as dependencias do frontend na raiz.
2. Compila o Vite para `dist/` na raiz.
3. Instala dependencias de producao em `salas-chat/server/`.
4. `node start.mjs` inicia `salas-chat/server/index.js`.

O backend escuta em `process.env.PORT` no host `0.0.0.0`, como exigido pelo
Render. O servico usa um unico Web Service para frontend, API e Socket.IO.

## 5. Persistencia, Neon e verificacao

As tabelas do GuloCord usam prefixo `gc_`: `gc_users`, `gc_messages` e
`gc_sessions`, para nao colidirem com tabelas preexistentes no mesmo Neon.
As migracoes de senha e marcador de entrada/saida sao aplicadas no startup.

Depois do deploy:

- `/` deve abrir a tela do GuloCord.
- `/api/health` deve responder `ok: true`.
- `persistent: true` significa que o backend conectou ao Neon. Se for false,
  os dados ficam apenas em memoria e desaparecem quando o processo reinicia.
- `turnConfigured: true` confirma que foram informadas variaveis de TURN,
  mas nao comprova que usuario, senha e conectividade estejam corretos.

## 6. Conexao, free tier e shutdown

- Socket.IO usa heartbeat de 20s/30s e reconexao continua: tentativas ilimitadas,
  atraso inicial de 500 ms e maximo de 3 s.
- Com `RENDER_EXTERNAL_URL`, o processo consulta `/api/health` a cada 10 min
  para manter atividade no plano free.
- Ao receber SIGTERM, o servidor fecha Socket.IO, o pool do Neon e encerra com
  calma. Chamadas dinamicas em memoria desaparecem se o Render reiniciar.
- Sessoes, perfis e mensagens sao persistidos no Neon; chamadas temporarias e
  presenca online nao sao.

## 7. Desenvolvimento local

Depois de extrair `Gulocord-main/`:

```sh
npm install
npm run build
cd salas-chat/server && npm install --omit=dev
cd ../.. && node start.mjs
```

Abra `http://localhost:8787`. Sem `DATABASE_URL`, o backend usa memoria apenas
para testes locais. Para validar o fonte antes de empacotar, `npm run build` e
`npx tsc --noEmit -p .` no projeto de desenvolvimento.

## 8. Android

A pasta `android/` foi copiada sem alteracoes do material disponivel e nao faz
parte da execucao do Render. O WebView abre o site; o app web atual ainda nao
tem uma ponte Android nativa para controles nativos de chamada/compartilhamento
de tela.