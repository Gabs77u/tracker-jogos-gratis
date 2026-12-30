import { test } from "node:test";
import assert from "node:assert/strict";
import {
  expiryRemindersDue,
  newOffersToNotify,
  offersToAtom,
} from "../shared/alerts.mjs";
import { offerKey } from "../shared/offers.mjs";

const NOW = Date.parse("2026-12-30T21:00:00.000Z");
const offer = (title, store, endsAt) => ({
  title,
  store,
  endsAt,
  claimUrl: "https://store.epicgames.com/p/x",
  effort: "1 clique",
  note: null,
  originalPriceLabel: "R$ 10,00",
  imageUrl: null,
});
const A = offer("Jogo A", "epic_pc", "2026-12-31T16:00:00.000Z");
const B = offer("Jogo B & <Cia>", "steam", "2027-01-05T16:00:00.000Z");

test("alertas: só jogo novo e só das lojas escolhidas", () => {
  assert.deepEqual(
    newOffersToNotify([A, B], { seenKeys: [offerKey(A)] }).map((o) => o.title),
    ["Jogo B & <Cia>"],
  );
  assert.deepEqual(
    newOffersToNotify([A, B], { seenKeys: [], stores: ["steam"] }).map((o) => o.title),
    ["Jogo B & <Cia>"],
  );
});

test("alertas: lembrete só dentro da janela, sem repetir nem avisar resgatado", () => {
  const due = expiryRemindersDue([A, B], { now: NOW, remindHours: 24 });
  assert.deepEqual(due.map((o) => o.title), ["Jogo A"]);
  assert.deepEqual(
    expiryRemindersDue([A], { now: NOW, remindHours: 24, notifiedKeys: [offerKey(A)] }),
    [],
  );
  assert.deepEqual(
    expiryRemindersDue([A], { now: NOW, remindHours: 24, claimedKeys: [offerKey(A)] }),
    [],
  );
});

test("feed Atom: escapa XML e traz link de resgate", () => {
  const xml = offersToAtom([B], {
    siteUrl: "https://tracker-jogos-gratis.vercel.app",
    updatedAt: "2026-12-30T21:00:00.000Z",
  });
  assert.match(xml, /Jogo B &amp; &lt;Cia&gt; grátis na Steam/);
  assert.match(xml, /<link href="https:\/\/store\.epicgames\.com\/p\/x" \/>/);
  assert.match(xml, /rel="self"/);
});
