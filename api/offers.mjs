// GET /api/offers — ofertas free-to-keep atuais, coletadas ao vivo das
// fontes públicas oficiais (Epic PC/mobile, Steam, GOG) com cache de borda.
// src/data/verified-offers.json é o seed/fallback: promoções de editora da
// Epic e a última oferta verificada de cada loja, usados se uma fonte cair.
// Sem banco, sem login, sem custo.
import verified from "../src/data/verified-offers.json" with { type: "json" };
import { collectAll } from "../shared/collect.mjs";
import { splitByExpiry } from "../shared/offers.mjs";

// Cache em memória da instância: mesmo variando a query string para furar
// o cache de borda, as lojas oficiais são consultadas no máximo 1x/5min
// por instância (proteção contra abuso/amplificação).
let instanceCache = { at: 0, payload: null };

export async function buildOffersPayload({ fetchFn = fetch, now = Date.now() } = {}) {
  const useCache = fetchFn === fetch;
  if (useCache && instanceCache.payload && now - instanceCache.at < 5 * 60 * 1000) {
    return instanceCache.payload;
  }
  const collected = await collectAll({ now, previous: verified, fetchFn });
  const expiredCount = splitByExpiry(verified.offers ?? [], now).expired.length;
  const epicCheck = collected.checks.find((c) => c.store === "epic_pc");
  const payload = {
    generatedAt: new Date(now).toISOString(),
    verifiedCheckedAt: collected.checkedAt,
    checks: collected.checks,
    epicLiveCount: epicCheck?.status === "ok" ? epicCheck.offersFound : 0,
    epicError: epicCheck?.status === "error" ? epicCheck.note : null,
    offers: collected.offers,
    expiredCount,
  };
  if (useCache) instanceCache = { at: now, payload };
  return payload;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  const payload = await buildOffersPayload();
  // Cache de borda: fontes oficiais são consultadas no máximo a cada
  // 10 minutos por região, mesmo com muita visita. A Epic troca às 13h BRT.
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  res.status(200).json(payload);
}
