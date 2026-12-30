// Lógica pura dos alertas locais (ponto 3). Sem backend: as notificações
// usam a Notification API do navegador com a aba aberta; o feed RSS/Atom
// cobre quem usa leitor de feeds. Push com o site fechado exigiria backend
// de assinaturas (decisão futura, ver README).
import { offerKey } from "./offers.mjs";

export function newOffersToNotify(offers, { seenKeys = [], stores = null } = {}) {
  const seen = new Set(seenKeys);
  return offers.filter(
    (offer) =>
      !seen.has(offerKey(offer)) && (!stores || stores.includes(offer.store)),
  );
}

export function expiryRemindersDue(
  offers,
  { now = Date.now(), remindHours = 24, notifiedKeys = [], stores = null, claimedKeys = [] } = {},
) {
  const notified = new Set(notifiedKeys);
  const claimed = new Set(claimedKeys);
  const windowMs = remindHours * 60 * 60 * 1000;
  return offers.filter((offer) => {
    const key = offerKey(offer);
    const ends = Date.parse(offer.endsAt);
    return (
      ends > now &&
      ends - now <= windowMs &&
      !notified.has(key) &&
      !claimed.has(key) &&
      (!stores || stores.includes(offer.store))
    );
  });
}

function escapeXml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const STORE_LABELS = {
  epic_pc: "Epic Games (PC)",
  epic_mobile: "Epic Games (mobile)",
  steam: "Steam",
  gog: "GOG",
};

/** Feed Atom público das ofertas atuais (para leitor de RSS). */
export function offersToAtom(offers, { siteUrl, updatedAt }) {
  const entries = offers
    .map((offer) => {
      const deadline = new Date(offer.endsAt).toISOString();
      const price = offer.originalPriceLabel
        ? ` Era ${offer.originalPriceLabel}.`
        : "";
      return `  <entry>
    <title>${escapeXml(offer.title)} grátis na ${escapeXml(STORE_LABELS[offer.store] ?? offer.store)}</title>
    <id>${escapeXml(offerKey(offer))}</id>
    <link href="${escapeXml(offer.claimUrl)}" />
    <updated>${escapeXml(updatedAt)}</updated>
    <summary>Free-to-keep até ${deadline} (UTC).${escapeXml(price)} ${escapeXml(offer.effort)}</summary>
  </entry>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Tracker de Jogos Grátis</title>
  <subtitle>Jogos free-to-keep da Epic, Steam e GOG, com prazo de resgate</subtitle>
  <id>${escapeXml(siteUrl)}/feed.xml</id>
  <link href="${escapeXml(siteUrl)}" />
  <link rel="self" href="${escapeXml(siteUrl)}/feed.xml" />
  <updated>${escapeXml(updatedAt)}</updated>
${entries}
</feed>
`;
}
