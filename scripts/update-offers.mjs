#!/usr/bin/env node
// Atualização automática das ofertas (ponto 1 da checklist de melhorias).
// Roda diariamente via GitHub Actions (.github/workflows/update-offers.yml),
// logo depois das 13h de Brasília, e também pode ser rodado à mão:
//   npm run update-offers            # coleta e grava src/data/verified-offers.json
//   npm run update-offers -- --dry-run
//
// Fontes (públicas, oficiais, sem login, 1x/dia):
// - Epic PC: feed público freeGamesPromotions (o mesmo da /api/offers).
//   Promoções de editora já verificadas e ainda vigentes são preservadas.
// - Epic mobile: endpoint público de descoberta da loja mobile (Android).
// - Steam: busca oficial em JSON + validação na página de cada candidato.
// - GOG: seção de giveaway embutida na home oficial.
// Se uma fonte cair (rede, anti-bot, formato novo), as ofertas anteriores
// daquela loja que ainda não expiraram são preservadas e o check registra
// o erro — a página nunca quebra por causa de uma fonte.
import { readFile, writeFile } from "node:fs/promises";
import { dedupeOffers, epicFeedToOffers, splitByExpiry } from "../shared/offers.mjs";
import {
  parseEpicMobileDiscover,
  parseGogGiveaway,
  parseSteamAppPage,
  parseSteamSearchCandidates,
} from "../shared/collectors.mjs";

const DRY_RUN = process.argv.includes("--dry-run");
const DATA_URL = new URL("../src/data/verified-offers.json", import.meta.url);
const UA =
  "tracker-jogos-gratis/1.0 (+https://github.com/Gabs77u/tracker-jogos-gratis; coleta diaria de ofertas publicas)";

const EPIC_FEED =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR";
const EPIC_MOBILE =
  "https://egs-platform-service.store.epicgames.com/api/v2/public/discover/home?count=10&country=BR&locale=pt-BR&platform=android&start=0&store=EGS";
const STEAM_SEARCH =
  "https://store.steampowered.com/search/results/?query&start=0&count=50&sort_by=Price_ASC&specials=1&maxprice=free&category1=998&ignore_preferences=1&cc=BR&l=brazilian&json=1";
const GOG_HOME = "https://www.gog.com/en/";

async function fetchText(url, accept) {
  const res = await fetch(url, {
    headers: { "user-agent": UA, accept },
    signal: AbortSignal.timeout(20000),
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

async function collectEpicPc(previous, now) {
  const feed = await fetchJson(EPIC_FEED);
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
}

async function collectEpicMobile(_previous, now) {
  const json = await fetchJson(EPIC_MOBILE);
  const offers = parseEpicMobileDiscover(json, now);
  return {
    offers,
    note:
      offers.length === 0
        ? "Nenhum jogo mobile semanal resgatável na prateleira oficial da Epic mobile nesta verificação."
        : null,
  };
}

async function collectSteam(_previous, now) {
  const search = await fetchJson(STEAM_SEARCH);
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
        ? "Nenhum jogo base free-to-keep com prazo exato na Steam BR nesta verificação (candidatos da busca validados um a um na página oficial; DLC grátis não entra)."
        : null,
  };
}

async function collectGog(_previous, now) {
  const html = await fetchText(GOG_HOME, "text/html");
  const offers = parseGogGiveaway(html, now);
  return {
    offers,
    note:
      offers.length === 0
        ? "Nenhum giveaway ativo no banner oficial da GOG nesta verificação."
        : null,
  };
}

const COLLECTORS = {
  epic_pc: collectEpicPc,
  epic_mobile: collectEpicMobile,
  steam: collectSteam,
  gog: collectGog,
};

export async function updateOffers({ now = Date.now(), previous, collectors = COLLECTORS } = {}) {
  const previousOffers = previous?.offers ?? [];
  const previousChecks = new Map((previous?.checks ?? []).map((c) => [c.store, c]));
  const allOffers = [];
  const checks = [];
  for (const [store, collect] of Object.entries(collectors)) {
    const checkedAt = new Date(now).toISOString();
    try {
      const { offers, note } = await collect(previousOffers, now);
      const active = splitByExpiry(dedupeOffers(offers), now).active;
      allOffers.push(...active);
      checks.push({ store, offersFound: active.length, note, checkedAt, status: "ok" });
      console.log(`${store}: ok, ${active.length} oferta(s)`);
    } catch (err) {
      const preserved = previousOffers.filter(
        (o) => o.store === store && Date.parse(o.endsAt) > now,
      );
      allOffers.push(...preserved);
      checks.push({
        store,
        offersFound: preserved.length,
        note: `Fonte indisponível nesta verificação (${err.message}); mantidas as ofertas anteriores ainda vigentes. Última verificação registrada: ${previousChecks.get(store)?.checkedAt ?? previous?.checkedAt ?? "desconhecida"}.`,
        checkedAt,
        status: "error",
      });
      console.error(`${store}: ERRO ${err.message} — preservadas ${preserved.length}`);
    }
  }
  const offers = splitByExpiry(dedupeOffers(allOffers), now).active;
  return { checkedAt: new Date(now).toISOString(), checks, offers };
}

const isMain =
  process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const previous = JSON.parse(await readFile(DATA_URL, "utf8"));
  const next = await updateOffers({ previous });
  console.log(`\nTotal: ${next.offers.length} oferta(s) ativa(s) em ${next.checkedAt}`);
  for (const o of next.offers) console.log(`  ${o.store} · ${o.title} até ${o.endsAt}`);
  if (DRY_RUN) {
    console.log("\n--dry-run: nada gravado.");
  } else {
    await writeFile(DATA_URL, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    console.log("\nGravado em src/data/verified-offers.json");
  }
}
