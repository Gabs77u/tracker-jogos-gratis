// GET /api/offers — ofertas free-to-keep atuais.
// Epic PC vem ao vivo do feed público oficial da Epic; Steam, GOG, Epic mobile
// e promoções de editora vêm de src/data/verified-offers.json (verificado à mão,
// ver README "Como atualizar as ofertas"). Sem banco, sem login, sem custo.
import verified from "../src/data/verified-offers.json" with { type: "json" };
import { dedupeOffers, epicFeedToOffers, splitByExpiry } from "../shared/offers.mjs";

const EPIC_FEED =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR";

export async function buildOffersPayload({ fetchFn = fetch, now = Date.now() } = {}) {
  let epicLive = [];
  let epicError = null;
  try {
    const res = await fetchFn(EPIC_FEED, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Epic feed HTTP ${res.status}`);
    epicLive = epicFeedToOffers(await res.json(), now);
  } catch (err) {
    // Feed fora do ar não derruba o produto: cai para o seed verificado.
    epicError = String(err?.message ?? err);
  }
  // Ao vivo primeiro: em duplicata (jogo+loja+prazo), a versão do feed vence.
  const merged = dedupeOffers([...epicLive, ...(verified.offers ?? [])]);
  const { active, expired } = splitByExpiry(merged, now);
  return {
    generatedAt: new Date(now).toISOString(),
    verifiedCheckedAt: verified.checkedAt ?? null,
    checks: verified.checks ?? [],
    epicLiveCount: epicLive.length,
    epicError,
    offers: active,
    expiredCount: expired.length,
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  const payload = await buildOffersPayload();
  // Cache de borda curto: o feed da Epic troca às 13h BRT; 10 min é seguro.
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  res.status(200).json(payload);
}
