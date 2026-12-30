// Parsers das fontes públicas oficiais usados pela atualização automática.
// Cada parser é puro (sem rede) para poder ser testado com fixtures.
// Se uma fonte mudar de formato, o parser devolve [] ou lança erro — quem
// chama (scripts/update-offers.mjs) preserva as ofertas anteriores da loja.

function decodeHtml(text) {
  return String(text ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * GOG: a home oficial embute o estado da seção de giveaway no HTML (SSR),
 * com endDate + product (title, slug, coverHorizontal, price.base).
 * Sem giveaway ativo, não há essa seção e devolvemos [].
 */
export function parseGogGiveaway(html, now = Date.now()) {
  const text = decodeHtml(html);
  const offers = [];
  const re =
    /"endDate":"([^"]+)","product":\{"id":"[^"]+","title":"([^"]+)","productState":"[^"]*","coverHorizontal":"([^"]+)"/g;
  for (const match of text.matchAll(re)) {
    const [, endDate, title, cover] = match;
    const end = Date.parse(endDate);
    if (!Number.isFinite(end) || end <= now) continue;
    const window = text.slice(match.index, match.index + 4000);
    const slug = window.match(/"slug":"([^"]+)"/)?.[1];
    const productType = window.match(/"productType":"([^"]+)"/)?.[1];
    if (!slug || (productType && productType !== "game")) continue;
    const basePrice = window.match(/"price":\{"base":"([^"]+)"/)?.[1] ?? null;
    offers.push({
      title,
      store: "gog",
      endsAt: new Date(end).toISOString(),
      claimUrl: `https://www.gog.com/en/game/${slug}`,
      effort:
        "1 clique na GOG: entrar com sua conta e clicar em adicionar à biblioteca no banner do giveaway na página inicial (ou na página do jogo). Fica na biblioteca sem precisar baixar.",
      note: "Giveaway da GOG detectado automaticamente no banner oficial da página inicial. Resgatar pode inscrever em e-mails de marketing da GOG.",
      originalPriceLabel: basePrice,
      imageUrl: cover,
      source: "gog-home",
    });
  }
  return offers;
}

/**
 * Steam: a busca oficial em JSON (specials + maxprice=free + só jogos)
 * devolve candidatos; o appid vem da URL do logo. Candidato NÃO é oferta:
 * precisa validar na página do app (parseSteamAppPage), porque a busca
 * também lista jogo base cujo DLC está grátis.
 */
export function parseSteamSearchCandidates(json) {
  const items = json?.items ?? [];
  const candidates = [];
  for (const item of items) {
    const appid = String(item?.logo ?? "").match(/\/apps\/(\d+)\//)?.[1];
    if (appid && item?.name) candidates.push({ appid, name: item.name });
  }
  return candidates;
}

/**
 * Steam: a página oficial do app embute as opções de compra com
 * discount_pct, is_free_to_keep, free_to_keep_ends e active_discounts.
 * Só vira oferta se houver opção a 100% de desconto E prazo de
 * free-to-keep (ou fim de desconto) no futuro.
 */
export function parseSteamAppPage(html, { appid, name, imageUrl = null } = {}, now = Date.now()) {
  const text = decodeHtml(html);
  const optionRe =
    /"purchase_option_name":"([^"]+)","final_price_in_cents":"(\d+)","original_price_in_cents":"(\d+)","formatted_final_price":"([^"]*)","formatted_original_price":"([^"]*)","discount_pct":(\d+)[^}]*?"is_free_to_keep":(true|false|null)[\s\S]*?"free_to_keep_ends":(\d+|null)/g;
  for (const match of text.matchAll(optionRe)) {
    const [, optionName, finalCents, , , originalFormatted, discountPct, , freeToKeepEnds] = match;
    if (Number(discountPct) !== 100 || Number(finalCents) !== 0) continue;
    let endMs = freeToKeepEnds && freeToKeepEnds !== "null" ? Number(freeToKeepEnds) * 1000 : null;
    if (!endMs) {
      const window = text.slice(match.index, match.index + 1500);
      const discountEnd = window.match(/"discount_end_date":(\d+)/)?.[1];
      if (discountEnd) endMs = Number(discountEnd) * 1000;
    }
    if (!endMs || endMs <= now) continue;
    return {
      title: name || optionName,
      store: "steam",
      endsAt: new Date(endMs).toISOString(),
      claimUrl: `https://store.steampowered.com/app/${appid}/`,
      effort:
        "1 clique na Steam: abrir a página logado e clicar em adicionar à conta enquanto estiver grátis. Fica na biblioteca sem precisar baixar.",
      note: "Jogo base a -100% (free-to-keep) detectado automaticamente na loja brasileira da Steam.",
      originalPriceLabel: originalFormatted || null,
      imageUrl,
      source: "steam-store",
    };
  }
  return null;
}

/**
 * Epic mobile: endpoint público de descoberta da loja mobile da Epic.
 * A prateleira type=freeGame lista ofertas; só entra purchaseType=Claim
 * vigente, com prazo do desconto ou do próximo estado de compra.
 * (O endpoint pode responder desafio anti-bot para alguns IPs; quem chama
 * trata o erro e preserva a oferta anterior ainda vigente.)
 */
export function parseEpicMobileDiscover(json, now = Date.now()) {
  const modules = json?.data;
  if (!Array.isArray(modules)) throw new Error("Epic mobile: resposta sem prateleiras");
  const shelf = modules.find((m) => m?.type === "freeGame");
  if (!shelf) return [];
  const offers = [];
  for (const raw of shelf.offers ?? []) {
    const content = raw?.content;
    const slug = content?.mapping?.slug?.trim();
    const title = content?.title?.trim();
    const purchases = [...(content?.purchase ?? [])].sort(
      (a, b) =>
        Date.parse(a.purchaseStateEffectiveDate ?? 0) -
        Date.parse(b.purchaseStateEffectiveDate ?? 0),
    );
    if (!slug || !title || purchases.length === 0) continue;
    const started = purchases.filter(
      (p) => Date.parse(p.purchaseStateEffectiveDate ?? 0) <= now,
    );
    const current = started[started.length - 1] ?? purchases[0];
    const next = purchases[purchases.indexOf(current) + 1];
    if (current.purchaseType !== "Claim") continue;
    const endRaw =
      current.discount?.discountEndDate ?? next?.purchaseStateEffectiveDate;
    const end = Date.parse(endRaw ?? "");
    if (!Number.isFinite(end) || end <= now) continue;
    offers.push({
      title,
      store: "epic_mobile",
      endsAt: new Date(end).toISOString(),
      claimUrl: `https://store.epicgames.com/p/${slug}`,
      effort:
        "Resgate dentro do app da Epic no Android: abrir a seção de jogos grátis, pegar o jogo e confirmar. Fica na biblioteca mobile sem precisar baixar.",
      note: "Jogo mobile semanal da Epic (Android), detectado automaticamente na loja mobile oficial. A versão de PC não está incluída.",
      originalPriceLabel: null,
      imageUrl:
        content.media?.card16x9?.imageSrc ??
        content.media?.appIcon?.imageSrc ??
        null,
      source: "epic-mobile",
    });
  }
  return offers;
}
