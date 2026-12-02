# GuloCord Arena

## Pacote para publicar

O ZIP `Gulocord_Arena.zip` usa a estrutura dos prints: um pacote de comandos
na raiz, e o aplicativo inteiro dentro de `salas-chat/`.

```text
package.json
package-lock.json
render.yaml
.node-version
.gitignore
README.md
DEPLOY.md
.github/workflows/build.yml
scripts/
salas-chat/
  package.json
  package-lock.json
  .node-version
  .env.example
  index.html
  vite.config.ts
  tsconfig.json
  README.md
  src/
    App.tsx
    ...
  server/
    package.json
    package-lock.json
    .env.example
    index.js
    db.js
    auth.js
```

Nao mova `src/` ou `server/` para fora de `salas-chat/` no pacote.
Os scripts da raiz encontram essa pasta e instalam os pacotes do site e da API.

## Render: um Web Service

| Campo | Valor |
| --- | --- |
| Runtime | Node |
| Root Directory | vazio (raiz do repositorio) |
| Build Command | `npm run render:build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

O mesmo servico entrega o site, a API e o Socket.IO. Nao precisa de Static Site
separado nem de `VITE_SERVER_URL`. Configure Neon e TURN nas variaveis do
Render, conforme [DEPLOY.md](./DEPLOY.md).

## Testar o pacote localmente

Com Node 22 instalado, execute na pasta que contem o `package.json` da raiz:

```sh
npm run render:build
npm start
```

Abra `http://localhost:8787`. O build instala primeiro as dependencias do site,
depois as do servidor (incluindo Express), e gera `salas-chat/dist/index.html`.

## Gerar novamente o ZIP no projeto do editor

```sh
npm run package:render
```

Saida: `public/downloads/Gulocord_Arena.zip`.
O empacotador inclui os fontes, os lockfiles e os exemplos de configuracao,
mas nunca inclui `node_modules/`, `dist/` ou arquivos `.env` com senhas.
O editor continua usando `src/App.tsx`; essa organizacao nao altera o visual
ou as funcionalidades do aplicativo. A pasta `salas-chat/` e montada no ZIP.
