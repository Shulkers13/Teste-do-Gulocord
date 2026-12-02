# Publicar o GuloCord no Render

## Estrutura do ZIP corrigido

O print mostra duas pastas diferentes: a raiz do repositorio e o conteudo de
`salas-chat/`. O pacote `Gulocord_Arena.zip` preserva esses dois niveis.

```text
raiz do repositorio/
  .github/
  .gitignore
  .node-version
  package.json
  package-lock.json
  render.yaml
  README.md
  DEPLOY.md
  scripts/
    project-layout.mjs
    render-build.mjs
    start-server.mjs
    check.mjs
  salas-chat/
    .env.example
    .node-version
    index.html
    package.json
    package-lock.json
    tsconfig.json
    vite.config.ts
    README.md
    src/
    server/
      .env.example
      package.json
      package-lock.json
      index.js
      auth.js
      db.js
```

O `package.json` da raiz inicia os scripts de deploy. O de `salas-chat/` instala
React/Vite. O de `salas-chat/server/` instala Express, Socket.IO e Postgres.
Todos sao necessarios. Nao substitua um pelo outro.

## Atualizar o repositorio

1. Extraia `Gulocord_Arena.zip` para uma pasta nova.
2. Envie o conteudo extraido para a raiz do repositorio no GitHub.
3. Mantenha `salas-chat/` com esse nome e nessa posicao.
4. Inclua os arquivos ocultos `.github`, `.gitignore` e `.node-version`.
5. Nao envie `node_modules`, `dist` ou arquivos `.env` com credenciais.

O ZIP nao possui uma pasta extra envolvendo tudo: o `package.json` da raiz
aparece logo que voce abre o arquivo. Nao e preciso apagar o repositorio nem
recriar o banco. Preserve suas variaveis no painel do Render.

No Windows, `index` e `vite.config` podem aparecer sem extensao. Os nomes
reais no pacote sao `index.html` e `vite.config.ts`; nao renomeie esses arquivos.

## Configuracao unica no Render

Use um **Web Service Node** para site, API e WebSockets na mesma URL.
No servico existente, ajuste estes campos:

| Campo | Valor |
| --- | --- |
| Root Directory | vazio |
| Build Command | `npm run render:build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |
| Node | `22.16.0` (definido em `.node-version`) |

O `render.yaml` do pacote usa exatamente esses comandos. Se usar um Blueprint,
sincronize as alteracoes dele. Em um servico criado manualmente, salve os campos
no painel. Alterar o YAML sozinho nao reconfigura um servico manual.

Depois, use **Manual Deploy > Deploy latest commit**. Limpar o cache e opcional;
nao corrige arquivo ou dependencia faltando por si so.

## Neon e TURN

Mantenha suas credenciais nas variaveis do Web Service:

| Variavel | Conteudo |
| --- | --- |
| `DATABASE_URL` | Connection string do Neon com SSL |
| `ADMIN_PASSWORD` | Senha administrativa configurada para o app |
| `TURN_URL` | Enderecos TURN, separados por virgula |
| `TURN_USERNAME` | Usuario fornecido pelo seu TURN |
| `TURN_CREDENTIAL` | Senha fornecida pelo seu TURN |

Se voce usa Twilio, mantenha `TWILIO_ACCOUNT_SID` e `TWILIO_AUTH_TOKEN` como
alternativa ao TURN estatico. Nao publique esses valores no GitHub.

No modo de um servico, deixe `VITE_SERVER_URL` sem valor. O site encontra a API
na propria URL. Se `CLIENT_ORIGIN` ja estiver configurado, confira se contem a
URL atual do site. O Render fornece `PORT`; nao precisa defini-la manualmente.

## O que o build faz

1. Localiza `salas-chat/package.json`.
2. Instala as dependencias do site com o lockfile.
3. Instala as dependencias de `salas-chat/server/`, incluindo Express.
4. Executa o Vite e verifica `salas-chat/dist/index.html`.
5. `npm start` inicia `salas-chat/server/index.js`, que serve o site e a API.

Isso evita os erros anteriores: `package.json` ausente e `Cannot find package
'express'`. Os caminhos sao calculados a partir do script, sem depender do
nome da pasta que voce usou no seu computador.

## Conferir depois do deploy

- `/` deve abrir a tela de login, nao um JSON da API.
- `/api/health` deve responder JSON com `ok: true`.
- `persistent: true` indica que o banco foi inicializado. Se for `false`,
  o backend esta em memoria: corrija o Neon antes de confiar na persistencia.
- `turnConfigured: true` indica configuracao de TURN, nao garante que suas
  credenciais funcionam. Teste a call com dois dispositivos em redes diferentes.
- O plano gratuito pode suspender o servico quando ocioso. As calls temporarias
  em memoria sao perdidas quando o processo reinicia.

O pacote nao inclui dados ou senhas do seu Neon. A alteracao aqui e de
empacotamento e deploy; os recursos do chat foram preservados.