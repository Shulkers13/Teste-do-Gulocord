# GuloCord — salas-chat

Frontend React/Vite (`src/`) e servidor Express/Socket.IO (`server/`).
Para publicar o conjunto, use `package.json` e `render.yaml` da pasta raiz
`Gulocord-main/` e leia `../DEPLOY.md`.

Em desenvolvimento, use Node 22 e rode `npm install && npm run dev` nesta pasta.

## Tela e notificações

- Câmera e compartilhamento de tela existem somente dentro da call, nos controles inferiores da tela de chamada. Ao clicar em **Compartilhar tela**, escolha resolução (480p a 1440p) e FPS (15, 30 ou 60) antes de selecionar a tela. Durante a transmissão, use a seta ao lado do botão de compartilhar para ajustar os limites sem parar a captura. As opções também ficam em **Configurações > Transmissão de tela** e são lembradas neste navegador.
- A resolução e o FPS selecionados são limites. O navegador, o tamanho da tela e a conexão podem reduzir a qualidade efetiva. A captura exige HTTPS ou localhost e um navegador com suporte a compartilhamento de tela.
- Na transmissão, use **Tela cheia** para ampliar a imagem e **Esc** ou **Sair da tela cheia** para voltar. **Ocultar prévia** desliga só a sua prévia, sem parar o compartilhamento. Na tela de outra pessoa, **Ocultar tela** e **Ver tela** afetam apenas a sua visualização e não alteram o áudio da chamada.
- Chamadas privadas tocam enquanto aguardam resposta. Mensagens recebidas no geral e nas DMs tocam uma vez, sem tocar ao carregar o histórico ou ao enviar uma mensagem. Use **Configurações > Efeitos sonoros > Testar som** para conferir o áudio. O navegador pode exigir um clique na página antes de liberar os efeitos.