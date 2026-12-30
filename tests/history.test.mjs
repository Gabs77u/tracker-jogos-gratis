import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergeHistory,
  parseBrlPrice,
  searchHistory,
  totalSavedBrl,
} from "../shared/history.mjs";

const entry = (title, endsAt, price = null) => ({
  title,
  store: "epic_pc",
  endsAt,
  claimUrl: "https://store.epicgames.com/p/x",
  effort: "1 clique",
  note: null,
  originalPriceLabel: price,
  imageUrl: null,
  firstSeenAt: "2026-12-29",
});

test("histórico: merge não duplica e completa capa/preço", () => {
  const history = [entry("Alien: Isolation", "2026-12-29T16:00:00.000Z", "R$ 179,00")];
  const merged = mergeHistory(
    history,
    [
      { ...entry("Alien: Isolation", "2026-12-29T16:00:00.000Z"), imageUrl: "https://cdn.example/a.jpg" },
      entry("Novo Jogo", "2027-01-05T16:00:00.000Z"),
    ],
    "2026-12-30",
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].title, "Novo Jogo");
  assert.equal(merged[0].firstSeenAt, "2026-12-30");
  assert.equal(merged[1].imageUrl, "https://cdn.example/a.jpg");
});

test("histórico: total só soma preço confirmado em reais", () => {
  assert.equal(parseBrlPrice("R$ 1.234,56"), 1234.56);
  assert.equal(parseBrlPrice("$19.99"), null);
  assert.equal(parseBrlPrice(null), null);
  const saved = totalSavedBrl([
    entry("A", "2026-12-29T16:00:00.000Z", "R$ 179,00"),
    entry("B", "2026-12-30T16:00:00.000Z", "R$ 133,90"),
    entry("C", "2027-01-02T16:00:00.000Z", "$19.99"),
    entry("D", "2027-01-03T16:00:00.000Z"),
  ]);
  assert.equal(saved.total, 312.9);
  assert.equal(saved.priced, 2);
  assert.equal(saved.totalEntries, 4);
});

test("histórico: busca ignora acento e caixa", () => {
  const entries = [
    entry("Anna's Quest", "2027-01-02T16:00:00.000Z"),
    entry("Calico", "2026-12-31T16:00:00.000Z"),
  ];
  assert.deepEqual(searchHistory(entries, "anna").map((e) => e.title), ["Anna's Quest"]);
  assert.equal(searchHistory(entries, "").length, 2);
});
