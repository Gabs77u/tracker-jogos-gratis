// Coleta ao vivo das fontes públicas oficiais (ponto 1).
// Usado pela /api/offers (produção, com cache de borda) e pelo script
// scripts/update-offers.mjs (coleta diária que grava o seed no repo).
// Fonte que cai não derruba nada: preserva ofertas anteriores vigentes
// daquela loja e registra o erro no check.
import { dedupeOffers, epicFeedToOffers, splitByExpiry } from "./offers.mjs";
import {
  parseEpicMobileDiscover,
  parseGogGiveaway,
  parseSteamAppPage,
  parseSteamSearchCandidates,
} from "./collectors.mjs";

export const SOURCE_URLS = {
  epicFeed:
    "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR",
  epicMobile:
    "https://egs-platform-service.store.epicgames.com/api/v2/public/discover/home?count=10&country=BR&locale=pt-BR&platform=android&start=0&store=EGS",
  steamSearch:
    "https://store.steampowered.com/search/results/?query&start=0&count=50&sort_by=Price_ASC&specials=1&maxprice=free&category1=998&ignore_preferences=1&cc=BR&l=brazilian&json=1",
  gogHome: "https://www.gog.com/en/",
};

const UA =
  "tracker-jogos-gratis/1.0 (+https://github.com/Gabs77u/tracker-jogos-gratis; coleta de ofertas publicas)";

function makeFetchers(fetchFn) {
  async function fetchText(url, accept) {
    const res = await fetchFn(url, {
      headers: { "user-agent": UA, accept },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }
  async function fetchJson(url) {
    const text = await fetchText(url, "application/json");
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("resposta não é JSON (possível desafio anti-bot)");
    }
  }
  return { fetchText, fetchJson };
}

export function makeCollectors(fetchFn = fetch) {
  const { fetchText, fetchJson } = makeFetchers(fetchFn);
  return {
    async epic_pc(previous, now) {
      const feed = await fetchJson(SOURCE_URLS.epicFeed);
      const live = epicFeedToOffers(feed, now);
      const liveTitles = new Set(live.map((o) => o.title.toLowerCase()));
      const preserved = previous.filter(
        (o) =>
          o.store === "epic_pc" &&
          !liveTitles.has(o.title.toLowerCase()) &&
          Date.parse(o.endsAt) > now,
      );
      return {
        offers: [...live, ...preserved],
        note:
          preserved.length > 0
            ? `Feed oficial da Epic + ${preserved.length} promoção(ões) de editora verificada(s) ainda vigente(s).`
            : null,
      };
    },
    async epic_mobile(_previous, now) {
      const json = await fetchJson(SOURCE_URLS.epicMobile);
      const offers = parseEpicMobileDiscover(json, now);
      return {
        offers,
        note:
          offers.length === 0
            ? "Nenhum jogo mobile semanal resgatável na prateleira oficial da Epic mobile nesta verificação."
            : null,
      };
    },
    async steam(_previous, now) {
      const search = await fetchJson(SOURCE_URLS.steamSearch);
      const candidates = parseSteamSearchCandidates(search).slice(0, 20);
      const offers = [];
      for (const candidate of candidates) {
        let details = null;
        try {
          const data = await fetchJson(
            `https://store.steampowered.com/api/appdetails?appids=${candidate.appid}&cc=BR&l=brazilian`,
          );
          details = data?.[candidate.appid]?.data ?? null;
        } catch {
          // Sem detalhes, a página do app ainda valida a oferta.
        }
        if (details && details.type !== "game") continue;
        const page = await fetchText(
          `https://store.steampowered.com/app/${candidate.appid}/?cc=BR&l=brazilian`,
          "text/html",
        );
        const offer = parseSteamAppPage(
          page,
          {
            appid: candidate.appid,
            name: details?.name ?? candidate.name,
            imageUrl: details?.header_image ?? null,
          },
          now,
        );
        if (offer) offers.push(offer);
      }
      return {
        offers,
        note:
          offers.length === 0
            ? "Nenhum jogo base free-to-keep com prazo exato na Steam BR nesta verificação (candidatos validados um a um na página oficial; DLC grátis não entra)."
            : null,
      };
    },
    async gog(_previous, now) {
      const html = await fetchText(SOURCE_URLS.gogHome, "text/html");
      const offers = parseGogGiveaway(html, now);
      return {
        offers,
        note:
          offers.length === 0
            ? "Nenhum giveaway ativo no banner oficial da GOG nesta verificação."
            : null,
      };
    },
  };
}

export async function collectAll({ now = Date.now(), previous, fetchFn = fetch, collectors } = {}) {
  const previousOffers = previous?.offers ?? [];
  const previousChecks = new Map((previous?.checks ?? []).map((c) => [c.store, c]));
  const activeCollectors = collectors ?? makeCollectors(fetchFn);
  const entries = await Promise.all(
    Object.entries(activeCollectors).map(async ([store, collect]) => {
      const checkedAt = new Date(now).toISOString();
      try {
        const { offers, note } = await collect(previousOffers, now);
        const active = splitByExpiry(dedupeOffers(offers), now).active;
        return {
          offers: active,
          check: { store, offersFound: active.length, note, checkedAt, status: "ok" },
        };
      } catch (err) {
        const preserved = previousOffers.filter(
          (o) => o.store === store && Date.parse(o.endsAt) > now,
        );
        return {
          offers: preserved,
          check: {
            store,
            offersFound: preserved.length,
            note: `Fonte indisponível nesta verificação (${err.message}); mantidas as ofertas anteriores ainda vigentes. Última verificação registrada: ${previousChecks.get(store)?.checkedAt ?? previous?.checkedAt ?? "desconhecida"}.`,
            checkedAt,
            status: "error",
          },
        };
      }
    }),
  );
  const order = ["epic_pc", "epic_mobile", "steam", "gog"];
  entries.sort((a, b) => order.indexOf(a.check.store) - order.indexOf(b.check.store));
  const previousByTitleStore = new Map(
    previousOffers.map((o) => [`${o.title.toLowerCase()}|${o.store}`, o]),
  );
  const enriched = entries.flatMap((e) => e.offers).map((offer) => {
    const prev = previousByTitleStore.get(
      `${offer.title.toLowerCase()}|${offer.store}`,
    );
    if (!prev) return offer;
    return {
      ...offer,
      imageUrl: offer.imageUrl ?? prev.imageUrl ?? null,
      originalPriceLabel:
        offer.originalPriceLabel ?? prev.originalPriceLabel ?? null,
    };
  });
  const offers = splitByExpiry(dedupeOffers(enriched), now).active;
  return {
    checkedAt: new Date(now).toISOString(),
    checks: entries.map((e) => e.check),
    offers,
  };
}
