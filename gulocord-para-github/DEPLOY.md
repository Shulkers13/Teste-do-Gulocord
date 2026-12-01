# GuloCord no Render (um único serviço, grátis)

O servidor Node serve o site e a API juntos. Você só cria **um** Web Service.

## 1. Suba para o GitHub

Extraia o zip e envie **o conteúdo** para a **raiz** do repositório
(`package.json`, `src/`, `server/`, `render.yaml` etc. no primeiro nível,
sem pasta envolvendo tudo).

## 2. Crie o serviço no Render

**Opção A (automática):** New → Blueprint → escolha o repositório. O
`render.yaml` já traz tudo configurado.

**Opção B (manual):** New → Web Service → conecte o repositório e preencha:

| Campo | Valor |
| --- | --- |
| Root Directory | *(vazio)* |
| Runtime | Node |
| Build Command | `npm install --include=dev && npm run build && cd server && npm install` |
| Start Command | `node server/index.js` |
| Health Check Path | `/api/health` |
| Variável `NODE_VERSION` | `22` |

> O `--include=dev` é obrigatório: o Render usa `NODE_ENV=production` e, sem
> ele, o Vite não é instalado e o build falha.

## 3. Variáveis de ambiente

| Variável | Para quê |
| --- | --- |
| `DATABASE_URL` | Postgres (Neon, string com `?sslmode=require`). Sem ela, mensagens e contas somem a cada reinício. |
| `ADMIN_PASSWORD` | Senha do acesso administrativo. Troque a padrão. |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Servidor TURN (ex.: Metered). Sem TURN, a voz falha para muita gente. |
| *(alternativa)* `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | TURN via Twilio. |

Não precisa de `VITE_SERVER_URL` nem `CLIENT_ORIGIN`: o site e a API estão na
mesma origem.

## 4. Conferir

Abra `https://SEU-SERVICO.onrender.com/api/health`. Deve aparecer
`"ok": true`, `"persistent": true` e `"turnConfigured": true`.

## Sobre reinícios e demora no plano grátis

- O plano free dorme após ~15 min sem requisições. O servidor se pinga
  sozinho a cada 10 min para evitar isso (usa `RENDER_EXTERNAL_URL`).
- O cliente agora tenta reconectar para sempre e volta para a call
  automaticamente depois de um reinício.
- Mesmo assim o Render pode reiniciar o serviço (deploy, manutenção). Para
  zero reinícios, só no plano pago.

## Limitações

- Call em malha P2P: bom para ~4–6 pessoas.
- Anexos ficam como data URL no Postgres; para muitos arquivos grandes, use
  S3/Cloudinary.
- A senha admin viaja no frontend; para uso sério, mova o login admin para o
  servidor.
