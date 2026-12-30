// Lógica compartilhada entre o app (Vite) e a função /api/offers (Vercel).
// Sem dependências: roda no navegador, no Node e nos testes.

export const STORES = {
  epic_pc: "Epic · PC",
  epic_mobile: "Epic · Mobile",
  steam: "Steam",
  gog: "GOG",
};

/** Chave de deduplicação: jogo + loja + prazo (o bug histórico do tracker). */
export function offerKey(offer) {
  const title = String(offer.title ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${title}|${offer.store}|${offer.endsAt}`;
}

const CLAIM_HOSTS = {
  epic_pc: ["store.epicgames.com"],
  epic_mobile: ["store.epicgames.com"],
  steam: ["store.steampowered.com"],
  gog: ["www.gog.com", "gog.com"],
};
const IMAGE_HOST_SUFFIXES = [
  ".epicgames.com",
  ".gog-statics.com",
  ".steamstatic.com",
];

function isHttpsUrlOnHosts(url, hosts) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && hosts.includes(parsed.hostname);
  } catch {
    return false;
  }
}

/** Capa só de CDN oficial das lojas; qualquer outra vira placeholder. */
export function sanitizeImageUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const ok =
      parsed.protocol === "https:" &&
      IMAGE_HOST_SUFFIXES.some((suffix) => parsed.hostname.endsWith(suffix));
    return ok ? url : null;
  } catch {
    return null;
  }
}

export function isValidOffer(offer) {
  if (!offer || typeof offer !== "object") return false;
  if (!offer.title || !STORES[offer.store]) return false;
  // Link de resgate só para o domínio oficial da loja: uma fonte
  // comprometida não consegue mandar o visitante para phishing/XSS.
  if (!isHttpsUrlOnHosts(offer.claimUrl, CLAIM_HOSTS[offer.store])) return false;
  const ends = Date.parse(offer.endsAt);
  return Number.isFinite(ends);
}

/**
 * Remove duplicatas (mesmo jogo+loja+prazo, mesmo com URL diferente),
 * descarta inválidas e ordena por prazo crescente.
 * Em duplicata, mantém a primeira ocorrência (a fonte ao vivo vem antes do seed).
 */
export function dedupeOffers(offers) {
  const seen = new Map();
  for (const offer of offers ?? []) {
    if (!isValidOffer(offer)) continue;
    const key = offerKey(offer);
    if (!seen.has(key)) {
      seen.set(key, { ...offer, imageUrl: sanitizeImageUrl(offer.imageUrl) });
    }
  }
  return [...seen.values()].sort(
    (a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt),
  );
}

export function splitByExpiry(offers, now = Date.now()) {
  const active = [];
  const expired = [];
  for (const offer of offers ?? []) {
    (Date.parse(offer.endsAt) > now ? active : expired).push(offer);
  }
  return { active, expired };
}

/** Contagem regressiva legível: "2d 04h 12min", "04h 12min 09s", "12min 09s". */
export function formatCountdown(endsAt, now = Date.now()) {
  const diff = Date.parse(endsAt) - now;
  if (!Number.isFinite(diff)) return "prazo desconhecido";
  if (diff <= 0) return "expirado";
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}min`;
  if (hours > 0) return `${pad(hours)}h ${pad(minutes)}min ${pad(seconds)}s`;
  return `${pad(minutes)}min ${pad(seconds)}s`;
}

/** Prazo formatado em America/Sao_Paulo, independente do fuso do visitante. */
export function formatDeadlineBRT(endsAt) {
  const date = new Date(endsAt);
  if (Number.isNaN(date.getTime())) return "prazo desconhecido";
  const formatted = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted} (Brasília)`;
}

/**
 * Converte o feed público de jogos grátis da Epic em ofertas do tracker.
 * Só entra jogo base com promoção ativa a 100% de desconto (discountPercentage 0
 * no feed significa preço final zero) e janela vigente em `now`.
 */
export function epicFeedToOffers(feed, now = Date.now()) {
  const elements =
    feed?.data?.Catalog?.searchStore?.elements ?? [];
  const offers = [];
  for (const el of elements) {
    const groups = el?.promotions?.promotionalOffers ?? [];
    for (const group of groups) {
      for (const promo of group?.promotionalOffers ?? []) {
        const start = Date.parse(promo.startDate);
        const end = Date.parse(promo.endDate);
        const isFree =
          promo?.discountSetting?.discountPercentage === 0;
        if (!isFree || !(start <= now && now < end)) continue;
        const slug =
          el.productSlug ||
          el.catalogNs?.mappings?.find((m) => m.pageType === "productHome")
            ?.pageSlug;
        if (!slug || !el.title) continue;
        const image =
          el.keyImages?.find((i) => i.type === "OfferImageWide")?.url ??
          el.keyImages?.find((i) => i.type === "Thumbnail")?.url ??
          null;
        const original = el.price?.totalPrice?.fmtPrice?.originalPrice;
        offers.push({
          title: el.title,
          store: "epic_pc",
          endsAt: new Date(end).toISOString(),
          claimUrl: `https://store.epicgames.com/p/${slug}`,
          effort:
            "1 clique na Epic: abrir a página e clicar em Obter com sua conta. Fica na biblioteca sem precisar baixar.",
          note: "Jogo grátis da semana na Epic (PC), via feed oficial da loja.",
          originalPriceLabel:
            original && original !== "0" ? original : null,
          imageUrl: image,
          source: "epic-feed",
        });
      }
    }
  }
  return dedupeOffers(offers);
}
