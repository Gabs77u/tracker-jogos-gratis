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
  - **Steam, GOG, Epic mobile e promoções de editora** vêm de [`src/data/verified-offers.json`](src/data/verified-offers.json), atualizado automaticamente todo dia (ver abaixo).
  - As duas fontes são mescladas com **deduplicação por jogo + loja + prazo** (a mesma oferta com URL diferente não aparece duas vezes) e ofertas expiradas são removidas.
  - Se o feed da Epic cair, a API responde só com o seed verificado — o site não quebra. Se a API inteira falhar, o front usa o seed embutido no bundle.
- **“Já resgatei”** fica em `localStorage`, por oferta. Sem conta, sem banco.

## Atualização automática das ofertas

A produção coleta **ao vivo** na `GET /api/offers` (cache de borda de
10 minutos), então o site se atualiza sozinho — inclusive logo depois das
13h, quando a Epic troca o jogo. O seed `src/data/verified-offers.json`
serve de fallback e guarda promoções de editora verificadas.

Para manter o seed fresco no repositório, há um GitHub Actions
([`.github/workflows/update-offers.yml`](.github/workflows/update-offers.yml))
para rodar **todo dia às 13:05 de Brasília** (16:05 UTC): executa
`npm run update-offers`, roda os testes e commita o seed se algo mudou.
⚠️ O arquivo do workflow ainda precisa ser adicionado ao GitHub pelo dono
do repo (a integração do Muse não tem permissão de workflows — 403);
enquanto isso, dá para rodar à mão: `npm run update-offers`
(ou `-- --dry-run` para só mostrar).

Fontes, todas públicas e oficiais, sem login, uma coleta por dia:

- **Epic PC:** feed público `freeGamesPromotions` (o mesmo da API).
  Promoções de editora já verificadas e ainda vigentes são preservadas.
- **Epic mobile:** endpoint público de descoberta da loja mobile (Android),
  prateleira de jogos grátis. Esse endpoint às vezes responde desafio
  anti-bot (403) para IPs de datacenter; nesse caso a oferta anterior ainda
  vigente é mantida e o erro fica registrado no check da loja.
- **Steam:** busca oficial em JSON (promoções, preço grátis, só jogos) e
  validação de cada candidato na página oficial do app — só entra jogo base
  a -100% com prazo de free-to-keep. Jogo base com DLC grátis não entra.
- **GOG:** seção de giveaway embutida na home oficial (prazo, jogo e capa).

Se qualquer fonte cair, as ofertas anteriores daquela loja que ainda não
expiraram são preservadas, o check da loja registra o erro e a página segue
no ar. Ofertas expiradas são removidas a cada coleta (e também no cliente,
se vencerem com a página aberta). O site mostra a última verificação por loja.

Verificação manual continua possível: edite `src/data/verified-offers.json`
(mesmo formato) e faça push; a próxima coleta automática parte dele.

## Alertas de jogo novo

Sem backend e sem conta, duas vias honestas:

- **Notificação no navegador (aba aberta):** botão "Ativar alertas" usa a
  Notification API. A página reconsulta as ofertas a cada 15 minutos e avisa
  jogo novo e oferta prestes a expirar (1h/6h/24h/48h, por loja escolhida).
  Preferências e histórico de avisos ficam no `localStorage` do aparelho;
  desativar é um clique. **Limite:** com a aba fechada, não avisa.
- **Feed RSS/Atom:** [`/feed.xml`](https://tracker-jogos-gratis.vercel.app/feed.xml)
  lista as ofertas atuais para qualquer leitor de feeds, que avisa no ritmo dele.

**O que exigiria backend (decisão futura):** push web com o site fechado e
alerta por e-mail precisam de servidor guardando assinaturas/endereços
(banco + chaves VAPID ou provedor de e-mail), com custo e responsabilidade
de dados pessoais. Não foi feito agora de propósito.

## Deploy

Projeto novo na Vercel (plano Hobby), ligado a este repositório: push na branch principal = deploy de produção. Sem variáveis de ambiente, sem custo, sem banco.

## Limitações conhecidas (v1)

- Epic mobile: o endpoint público pode responder 403 anti-bot para o IP do GitHub Actions; quando isso acontece, vale a última oferta verificada ainda vigente (o site mostra o erro no check da loja).
- Promoções de editora da Epic PC fora do feed semanal só entram por verificação manual no JSON; depois disso a coleta automática as preserva até expirar.
- “Já resgatei” é por navegador/dispositivo (localStorage), sem sincronização.
- Preços/prazos são os das lojas oficiais no Brasil e podem mudar; a página de resgate é a fonte final.
