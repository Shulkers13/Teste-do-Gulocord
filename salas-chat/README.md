# Sala de Chat (texto, voz e tela)

Uma sala só. Quem entra pode digitar, falar (voz), compartilhar a tela,
silenciar outras pessoas só para si e silenciar o próprio microfone ou o som.

### Supressão de ruído (tipo Discord)

No microfone há um botão **🎚️ Ruído** (e o mesmo botão na barra da call) com três
níveis, salvos no navegador:

- **Desligado**: sem processamento de ruído.
- **Padrão** (padrão): ativa a supressão de ruído nativa do navegador
  (WebRTC Noise Suppression / Voice Isolation) — remove ruído de fundo comum
  tipo ventilador, teclado e ar-condicionado.
- **Forte**: além da supressão nativa, adiciona um "portão de ruído"
  (noise gate) com agressividade ajustável pelo slider "Agressividade do ruído".
  Só abre o microfone quando detecta voz na faixa de 300-3400 Hz, cortando
  ruído contínuo entre falas.

O botão fica destacado (fundo escuro) quando a supressão está **ligada**
(Padrão ou Forte).

## Testar no seu computador

1. Instale o Node.js 18 ou mais novo.
2. Na pasta do projeto: `npm install` e depois `npm start`.
3. Abra http://localhost:3000 em duas abas e converse entre elas.

O microfone e a tela só funcionam em `localhost` ou em HTTPS.

## Colocar no Render (plano grátis)

1. Crie um repositório no GitHub e envie estes arquivos
   (`server.js`, `package.json`, a pasta `public` e este README).
2. No Render: **New +** → **Web Service** → escolha o repositório.
3. Preencha:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Em **Environment**, adicione (opcional):
   - `ADMIN_PASSWORD` = uma senha sua. Quem entrar informando essa senha em
     "Sou administrador" vê o botão ⛔ para mutar os outros.
5. Clique em **Create Web Service**. Quando terminar, o Render mostra o
   endereço (algo como `https://seu-app.onrender.com`). Mande esse link
   para os amigos.

## O que esperar do plano grátis

- O serviço "dorme" depois de uns 15 minutos sem ninguém. A primeira pessoa
  que abrir o link espera algum tempo até ele acordar.
- Nada fica salvo no servidor: as mensagens somem e o histórico não existe.
  O apelido e a cor ficam salvos no navegador de cada pessoa.
- Voz e tela vão direto entre os computadores. Em algumas redes (por exemplo
  de empresas) isso falha. Se acontecer, é preciso um servidor TURN: coloque
  `TURN_URL`, `TURN_USER` e `TURN_PASS` nas variáveis de ambiente.
- Funciona bem para poucas pessoas na voz ao mesmo tempo (até uns 6).
- O limite do servidor é de 30 pessoas na sala.

## Arquivos

- `server.js`: servidor (Express + WebSocket). Repassa mensagens e sinais.
- `public/index.html`: o site inteiro (interface, voz, tela).
