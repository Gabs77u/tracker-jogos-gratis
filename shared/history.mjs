// Histórico de jogos que já foram grátis (ponto 4).
// O seed (src/data/history.json) só tem ofertas realmente verificadas desde
// 29/12/2026; a coleta diária (scripts/update-offers.mjs) acrescenta as novas
// e a página mistura o histórico com as ofertas atuais.
import { dedupeOffers, offerKey } from "./offers.mjs";

/** Acrescenta ofertas novas ao histórico, sem duplicar (jogo+loja+prazo). */
export function mergeHistory(history, offers, seenAt) {
  const byKey = new Map(history.map((entry) => [offerKey(entry), entry]));
  for (const offer of offers) {
    const key = offerKey(offer);
    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, {
        ...existing,
        imageUrl: existing.imageUrl ?? offer.imageUrl ?? null,
        originalPriceLabel:
          existing.originalPriceLabel ?? offer.originalPriceLabel ?? null,
      });
    } else {
      byKey.set(key, { ...offer, firstSeenAt: seenAt });
    }
  }
  return [...byKey.values()].sort(
    (a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt),
  );
}

/** "R$ 1.234,56" -> 1234.56; outra moeda/formato -> null (não inventa câmbio). */
export function parseBrlPrice(label) {
  const match = String(label ?? "").match(/R\$\s*([\d.]+,\d{2})/);
  if (!match) return null;
  const value = Number(match[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** Total economizado somando só preços originais confirmados em reais. */
export function totalSavedBrl(entries) {
  let total = 0;
  let priced = 0;
  for (const entry of dedupeOffers(entries)) {
    const price = parseBrlPrice(entry.originalPriceLabel);
    if (price !== null) {
      total += price;
      priced += 1;
    }
  }
  return { total, priced, totalEntries: dedupeOffers(entries).length };
}

export function searchHistory(entries, query) {
  const q = String(query ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  const sorted = [...entries].sort(
    (a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt),
  );
  if (!q) return sorted;
  return sorted.filter((entry) =>
    entry.title
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .includes(q),
  );
}
