import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dedupeOffers,
  epicFeedToOffers,
  formatCountdown,
  formatDeadlineBRT,
  splitByExpiry,
} from "../shared/offers.mjs";
import { buildOffersPayload } from "../api/offers.mjs";

const base = {
  title: "Together After Dark",
  store: "epic_pc",
  endsAt: "2027-01-02T03:03:00.000Z",
  claimUrl: "https://store.epicgames.com/p/together-after-dark-fa0ce0",
  effort: "1 clique",
  note: null,
  originalPriceLabel: "R$ 7,99",
  imageUrl: null,
};

test("dedupe: mesmo jogo+loja+prazo com URL diferente vira um só", () => {
  const dup = { ...base, claimUrl: "https://store.epicgames.com/p/together-after-dark-f0d37b" };
  assert.equal(dedupeOffers([base, dup]).length, 1);
});

test("dedupe: mesmo jogo em loja diferente ou prazo diferente não some", () => {
  const otherStore = { ...base, store: "gog", claimUrl: "https://www.gog.com/en/game/together_after_dark" };
  const otherDate = { ...base, endsAt: "2027-01-03T03:03:00.000Z" };
  assert.equal(dedupeOffers([base, otherStore, otherDate]).length, 3);
});

test("dedupe: acento/caixa no título não duplica; inválidas são descartadas", () => {
  const accented = { ...base, title: "Tôgether After Dark" };
  const invalid = { ...base, title: "X", claimUrl: "http://inseguro.example" };
  const noDate = { ...base, title: "Y", endsAt: "não é data" };
  assert.equal(dedupeOffers([base, accented, invalid, noDate]).length, 1);
});

test("ordenação por prazo crescente", () => {
  const later = { ...base, title: "Later", endsAt: "2027-02-01T00:00:00.000Z" };
  const sooner = { ...base, title: "Sooner", endsAt: "2027-01-01T00:00:00.000Z" };
  assert.deepEqual(dedupeOffers([later, sooner]).map((o) => o.title), ["Sooner", "Later"]);
});

test("splitByExpiry: fronteira exata conta como expirado", () => {
  const now = Date.parse("2026-12-31T16:00:00.000Z");
  const atBoundary = { ...base, endsAt: "2026-12-31T16:00:00.000Z" };
  const after = { ...base, title: "After", endsAt: "2026-12-31T16:00:01.000Z" };
  const { active, expired } = splitByExpiry([atBoundary, after], now);
  assert.equal(active.length, 1);
  assert.equal(expired.length, 1);
});

test("formatCountdown: dias, horas, minutos e expirado", () => {
  const now = Date.parse("2026-12-30T16:00:00.000Z");
  assert.equal(formatCountdown("2027-01-02T03:03:00.000Z", now), "2d 11h 03min");
  assert.equal(formatCountdown("2026-12-30T20:05:09.000Z", now), "04h 05min 09s");
  assert.equal(formatCountdown("2026-12-30T16:05:09.000Z", now), "05min 09s");
  assert.equal(formatCountdown("2026-12-30T15:59:59.000Z", now), "expirado");
});

test("formatDeadlineBRT: 16:00Z vira 13:00 em Brasília", () => {
  assert.match(formatDeadlineBRT("2026-12-31T16:00:00.000Z"), /31\/12\/2026, 13:00 \(Brasília\)/);
});

const epicFeed = {
  data: {
    Catalog: {
      searchStore: {
        elements: [
          {
            title: "Another Crab's Treasure",
            productSlug: "another-crabs-treasure-643c46",
            keyImages: [{ type: "OfferImageWide", url: "https://cdn.example/cover.jpg" }],
            price: { totalPrice: { fmtPrice: { originalPrice: "R$ 59,99" } } },
            promotions: {
              promotionalOffers: [
                {
                  promotionalOffers: [
                    {
                      startDate: "2026-12-30T16:00:00.000Z",
                      endDate: "2026-12-31T16:00:00.000Z",
                      discountSetting: { discountType: "PERCENTAGE", discountPercentage: 0 },
                    },
                  ],
                },
              ],
            },
          },
          {
            title: "Mystery Game",
            productSlug: "mystery",
            promotions: { promotionalOffers: [], upcomingPromotionalOffers: [] },
          },
          {
            title: "Só desconto, não grátis",
            productSlug: "desconto",
            promotions: {
              promotionalOffers: [
                {
                  promotionalOffers: [
                    {
                      startDate: "2026-12-30T16:00:00.000Z",
                      endDate: "2027-01-05T16:00:00.000Z",
                      discountSetting: { discountType: "PERCENTAGE", discountPercentage: 50 },
                    },
                  ],
                },
              ],
            },
          },
        ],
      },
    },
  },
};

test("epicFeedToOffers: só grátis vigente entra, com URL oficial", () => {
  const now = Date.parse("2026-12-30T21:00:00.000Z");
  const offers = epicFeedToOffers(epicFeed, now);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].title, "Another Crab's Treasure");
  assert.equal(offers[0].claimUrl, "https://store.epicgames.com/p/another-crabs-treasure-643c46");
  assert.equal(offers[0].endsAt, "2026-12-31T16:00:00.000Z");
});

test("api: feed fora do ar cai para o seed verificado sem derrubar", async () => {
  const payload = await buildOffersPayload({
    fetchFn: async () => { throw new Error("rede caiu"); },
    now: Date.parse("2026-12-30T21:00:00.000Z"),
  });
  assert.ok(payload.epicError);
  assert.equal(payload.offers.length, 6);
  assert.equal(payload.offers[0].endsAt, "2026-12-31T16:00:00.000Z");
});

test("api: feed ao vivo deduplica contra o seed (sem repetir Another Crab)", async () => {
  const payload = await buildOffersPayload({
    fetchFn: async () => ({ ok: true, json: async () => epicFeed }),
    now: Date.parse("2026-12-30T21:00:00.000Z"),
  });
  const crabs = payload.offers.filter((o) => o.title === "Another Crab's Treasure");
  assert.equal(crabs.length, 1);
  assert.equal(crabs[0].source, "epic-feed");
  assert.equal(payload.offers.length, 6);
});

test("api: depois de todos os prazos, lista ativa fica vazia (estado vazio)", async () => {
  const payload = await buildOffersPayload({
    fetchFn: async () => { throw new Error("sem rede"); },
    now: Date.parse("2027-02-01T00:00:00.000Z"),
  });
  assert.equal(payload.offers.length, 0);
  assert.equal(payload.expiredCount, 6);
});

test("segurança: link de resgate fora do domínio oficial é descartado", () => {
  const phishing = { ...base, title: "Phishing", claimUrl: "https://store.epicgames.com.evil.example/p/x" };
  const js = { ...base, title: "JS", claimUrl: "javascript:alert(1)" };
  const wrongStore = { ...base, title: "Troca", store: "steam" };
  assert.equal(dedupeOffers([base, phishing, js, wrongStore]).length, 1);
});

test("segurança: capa fora das CDNs oficiais vira placeholder", () => {
  const bad = { ...base, imageUrl: "https://evil.example/track.png" };
  const good = { ...base, title: "Outro", endsAt: "2027-01-04T03:03:00.000Z", imageUrl: "https://cdn1.epicgames.com/ok.jpg" };
  const [first, second] = dedupeOffers([bad, good]);
  assert.equal(first.imageUrl, null);
  assert.equal(second.imageUrl, "https://cdn1.epicgames.com/ok.jpg");
});
