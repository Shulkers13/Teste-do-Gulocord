# GuloCord Arena

## Download final

Use **`Gulocord-main-final.zip`**. Ao extrair, ele cria uma pasta `Gulocord-main`
com a estrutura abaixo; o conteudo dessa pasta vai para a raiz do repositorio.

```text
Gulocord-main/
├── .github/                 preservado sem alteracoes
├── android/                 preservado sem alteracoes
├── salas-chat/
│   ├── server/
│   ├── src/
│   ├── .env.example
│   ├── .node-version
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── README.md
│   ├── tsconfig.json
│   └── vite.config.ts
├── .gitignore
├── .node-version
├── DEPLOY.md
├── package.json
├── render.yaml
└── start.mjs
```

O `package.json` da raiz encaminha os comandos do site para `salas-chat/`.
O `start.mjs` verifica o build e as dependencias do servidor antes de iniciar.

## Render

- Root Directory: vazio
- Build Command: `npm install`
- Start Command: `npm start`
- Health Check: `/api/health`
- Node: `22.16.0`

Configure `DATABASE_URL`, `ADMIN_PASSWORD`, `TURN_URL`, `TURN_USERNAME` e
`TURN_CREDENTIAL` no Environment do Web Service. Veja [DEPLOY.md](./DEPLOY.md).