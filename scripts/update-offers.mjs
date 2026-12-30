#!/usr/bin/env node
// Mostra o que o feed oficial da Epic diz agora e o estado do seed verificado.
// Uso: npm run update-offers
// Para atualizar Steam/GOG/Epic mobile/promoções de editora: verifique nas
// páginas oficiais e edite src/data/verified-offers.json (ver README).
import { readFile } from "node:fs/promises";
import { dedupeOffers, epicFeedToOffers, splitByExpiry } from "../shared/offers.mjs";

const EPIC_FEED =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR";

const verified = JSON.parse(
  await readFile(new URL("../src/data/verified-offers.json", import.meta.url), "utf8"),
);
console.log(`Seed verificado: ${verified.offers.length} ofertas, checado em ${verified.checkedAt}`);
const { active, expired } = splitByExpiry(dedupeOffers(verified.offers));
console.log(`  ativas: ${active.length} · expiradas: ${expired.length}`);
for (const o of expired) console.log(`  EXPIRADA: ${o.title} (${o.store}) até ${o.endsAt}`);

try {
  const res = await fetch(EPIC_FEED, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const live = epicFeedToOffers(await res.json());
  console.log(`\nFeed Epic ao vivo: ${live.length} oferta(s) grátis vigente(s)`);
  for (const o of live) console.log(`  ${o.title} até ${o.endsAt} — ${o.claimUrl}`);
} catch (err) {
  console.error(`\nFeed Epic indisponível agora: ${err.message}`);
  process.exitCode = 1;
}
