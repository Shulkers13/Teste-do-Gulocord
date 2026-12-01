# GuloCord

Chat de comunidade com canais de voz, mensagens e anexos — React + Vite no
frontend, Node + Socket.IO no backend, Neon para persistência e TURN para
chamadas.

## Estrutura (importante para o deploy)

```
.
├── package.json          ← frontend (precisa estar na RAIZ do repositório)
├── index.html
├── vite.config.ts
├── tsconfig.json
├── render.yaml
├── src/                  ← código React
└── server/
    ├── package.json      ← backend
    └── index.js
```

> No Render, o caminho `/opt/render/project/src` mostrado em logs é o
> **diretório de checkout do repositório**, não a pasta `src/` do projeto.
> Se o npm reclamar de `package.json` ausente nesse caminho, o `package.json`
> não está na raiz do repositório.

## Rodar localmente

```bash
# frontend
npm install
npm run dev

# backend (outro terminal)
cd server
npm install
npm start
```

Sem `VITE_SERVER_URL` o app funciona só no navegador (modo local). Com a URL
da API, entra em tempo real.

## Publicar

Resumo:

| Serviço | Root Directory | Build | Start / Publish |
| --- | --- | --- | --- |
| Web Service (API) | `server` | `npm install` | `npm start` |
| Static Site (site) | *(vazio)* | `npm install && npm run build` | `dist` |

Variáveis da API: `DATABASE_URL` (Neon), `ADMIN_PASSWORD`, `CLIENT_ORIGIN`,
`TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` (ou `TWILIO_*`).

Variável do site: `VITE_SERVER_URL`.

Detalhes completos em [DEPLOY.md](./DEPLOY.md).
