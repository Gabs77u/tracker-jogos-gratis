import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseEpicMobileDiscover,
  parseGogGiveaway,
  parseSteamAppPage,
  parseSteamSearchCandidates,
} from "../shared/collectors.mjs";
import { updateOffers } from "../scripts/update-offers.mjs";

const NOW = Date.parse("2026-12-30T21:00:00.000Z");

test("gog: extrai giveaway da home oficial (endDate + product)", () => {
  const html = `...{"properties":{"endDate":"2027-01-02T16:00:59.000+02:00","product":{"id":"1434460532","title":"Anna's Quest","productState":"default","coverHorizontal":"https://images.gog-statics.com/abc.png","slug":"annas_quest","productType":"game","price":{"base":"$19.99","final":"$1.99"}}}}...`;
  const offers = parseGogGiveaway(html, NOW);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].title, "Anna's Quest");
  assert.equal(offers[0].endsAt, "2027-01-02T14:00:59.000Z");
  assert.equal(offers[0].claimUrl, "https://www.gog.com/en/game/annas_quest");
  assert.equal(offers[0].imageUrl, "https://images.gog-statics.com/abc.png");
});

test("gog: sem giveaway ou expirado devolve []", () => {
  assert.deepEqual(parseGogGiveaway("<html>sem banner</html>", NOW), []);
  const expired = `{"endDate":"2026-12-01T16:00:00.000+02:00","product":{"id":"1","title":"Velho","productState":"default","coverHorizontal":"https://x/y.png","slug":"velho","productType":"game"}}`;
  assert.deepEqual(parseGogGiveaway(expired, NOW), []);
});

test("steam: candidatos vêm do appid no logo da busca", () => {
  const json = {
    items: [
      { name: "Train Simulator Classic", logo: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/24010/abc/capsule_sm_120.jpg" },
      { name: "Sem appid", logo: "https://example.com/x.jpg" },
    ],
  };
  assert.deepEqual(parseSteamSearchCandidates(json), [
    { appid: "24010", name: "Train Simulator Classic" },
  ]);
});

test("steam: página com -100% e free_to_keep_ends vira oferta", () => {
  const ends = Math.floor(Date.parse("2027-01-05T18:00:00.000Z") / 1000);
  const html = `&quot;purchase_option_name&quot;:&quot;Jogo X&quot;,&quot;final_price_in_cents&quot;:&quot;0&quot;,&quot;original_price_in_cents&quot;:&quot;4999&quot;,&quot;formatted_final_price&quot;:&quot;Grátis&quot;,&quot;formatted_original_price&quot;:&quot;R$49,99&quot;,&quot;discount_pct&quot;:100,&quot;is_free_to_keep&quot;:true,&quot;active_discounts&quot;:[{&quot;discount_end_date&quot;:${ends}}],&quot;free_to_keep_ends&quot;:${ends}`;
  const offer = parseSteamAppPage(html, { appid: "123", name: "Jogo X" }, NOW);
  assert.equal(offer.title, "Jogo X");
  assert.equal(offer.endsAt, "2027-01-05T18:00:00.000Z");
  assert.equal(offer.originalPriceLabel, "R$49,99");
});

test("steam: jogo base só com desconto parcial (DLC grátis) não vira oferta", () => {
  const html = `"purchase_option_name":"Train Simulator Classic","final_price_in_cents":"1779","original_price_in_cents":"8899","formatted_final_price":"R$17,79","formatted_original_price":"R$88,99","discount_pct":80,"is_free_to_keep":null,"active_discounts":[{"discount_end_date":1799085600}],"free_to_keep_ends":null`;
  assert.equal(parseSteamAppPage(html, { appid: "24010" }, NOW), null);
});

test("epic mobile: prateleira freeGame com Claim vigente vira oferta", () => {
  const json = {
    data: [
      { type: "banner", offers: [] },
      {
        type: "freeGame",
        offers: [
          {
            offerId: "abc",
            content: {
              title: "Calico",
              mapping: { slug: "calico-android-83faf9" },
              media: { card16x9: { imageSrc: "https://cdn.example/calico.jpg" } },
              purchase: [
                {
                  purchaseType: "Claim",
                  purchaseStateEffectiveDate: "2026-12-24T16:00:00.000Z",
                  discount: { discountEndDate: "2026-12-31T16:00:00.000Z" },
                },
                {
                  purchaseType: "Purchase",
                  purchaseStateEffectiveDate: "2026-12-31T16:00:00.000Z",
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const offers = parseEpicMobileDiscover(json, NOW);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].store, "epic_mobile");
  assert.equal(offers[0].endsAt, "2026-12-31T16:00:00.000Z");
  assert.equal(offers[0].imageUrl, "https://cdn.example/calico.jpg");
});

test("epic mobile: sem prateleira = []; formato inesperado lança erro", () => {
  assert.deepEqual(parseEpicMobileDiscover({ data: [] }, NOW), []);
  assert.throws(() => parseEpicMobileDiscover({ nope: true }, NOW));
});

test("updateOffers: fonte que cai preserva oferta anterior vigente e registra erro", async () => {
  const previous = {
    checkedAt: "2026-12-30T21:32:06.000Z",
    checks: [],
    offers: [
      {
        title: "Calico",
        store: "epic_mobile",
        endsAt: "2026-12-31T16:00:00.000Z",
        claimUrl: "https://store.epicgames.com/p/calico-android-83faf9",
        effort: "app",
        note: null,
        originalPriceLabel: "R$ 13,49",
        imageUrl: null,
      },
      {
        title: "Expirado",
        store: "gog",
        endsAt: "2026-12-29T16:00:00.000Z",
        claimUrl: "https://www.gog.com/en/game/expirado",
        effort: "1 clique",
        note: null,
        originalPriceLabel: null,
        imageUrl: null,
      },
    ],
  };
  const next = await updateOffers({
    now: NOW,
    previous,
    collectors: {
      epic_mobile: async () => { throw new Error("HTTP 403"); },
      gog: async () => ({ offers: [], note: "nenhum giveaway" }),
    },
  });
  assert.deepEqual(next.offers.map((o) => o.title), ["Calico"]);
  const mobileCheck = next.checks.find((c) => c.store === "epic_mobile");
  assert.equal(mobileCheck.status, "error");
  assert.equal(mobileCheck.checkedAt, new Date(NOW).toISOString());
  assert.match(mobileCheck.note, /mantidas as ofertas anteriores/);
});
