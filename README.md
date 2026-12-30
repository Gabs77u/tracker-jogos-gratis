# Tracker de Jogos Grátis

Jogos **base free-to-keep** (resgatou, ficou seu) da **Epic PC e mobile, Steam e GOG**, com destaque do próximo a expirar, contagem regressiva, prazo em **horário de Brasília**, esforço de resgate em linguagem simples, link oficial da loja e botão “já resgatei” salvo no navegador (sem login).

Escopo estrito: nada de free weekend, demo, free-to-play permanente ou DLC solta. Só jogo base grátis para manter, com prazo.

## Como rodar

```bash
npm install
npm run dev      # http://localhost:5173 (sem /api, usa o seed verificado)
npm test         # testes de datas, contagem, deduplicação e do feed Epic
npm run build    # typecheck + build de produção em dist/
```

Para rodar com a API igual à produção: `npx vercel dev`.

## Como funciona

- **Front:** Vite + React + TypeScript, página única, responsiva.
- **`GET /api/offers`** (função serverless na Vercel):
  - **Epic PC ao vivo** pelo feed público oficial da Epic (`freeGamesPromotions`, locale pt-BR, país BR). Só entra promoção vigente a 100% de desconto. Cache de borda de 10 minutos.
  - **Steam, GOG, Epic mobile e promoções de editora** vêm de [`src/data/verified-offers.json`](src/data/verified-offers.json), verificado nas páginas oficiais das lojas.
  - As duas fontes são mescladas com **deduplicação por jogo + loja + prazo** (a mesma oferta com URL diferente não aparece duas vezes) e ofertas expiradas são removidas.
  - Se o feed da Epic cair, a API responde só com o seed verificado — o site não quebra. Se a API inteira falhar, o front usa o seed embutido no bundle.
- **“Já resgatei”** fica em `localStorage`, por oferta. Sem conta, sem banco.

## Como atualizar as ofertas

1. Rode `npm run update-offers` para ver o feed da Epic ao vivo e quais ofertas do seed já expiraram.
2. Verifique Steam, GOG e Epic mobile nas páginas oficiais (busca de promoções a -100% na Steam BR, banner de giveaway na GOG, jogo mobile semanal no app/página da Epic). Confirme: jogo base, -100%, prazo exato, link oficial.
3. Edite `src/data/verified-offers.json`: atualize `checkedAt`, `checks` (o que foi verificado em cada loja, inclusive “nenhuma oferta” com a nota do porquê) e `offers`.
4. `npm test && npm run build`, commit e push — a Vercel faz deploy automático.

A Epic PC **não** precisa de atualização manual: o feed ao vivo cobre o jogo grátis vigente. O seed só precisa acompanhar as outras lojas e promoções de editora.

## Deploy

Projeto novo na Vercel (plano Hobby), ligado a este repositório: push na branch principal = deploy de produção. Sem variáveis de ambiente, sem custo, sem banco.

## Limitações conhecidas (v1)

- Steam/GOG/Epic mobile dependem de verificação manual no JSON — não há feed público confiável equivalente ao da Epic para free-to-keep com prazo.
- “Já resgatei” é por navegador/dispositivo (localStorage), sem sincronização.
- Preços/prazos são os das lojas oficiais no Brasil e podem mudar; a página de resgate é a fonte final.
