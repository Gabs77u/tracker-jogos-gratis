#!/usr/bin/env node
// Coleta diária que grava o seed (src/data/verified-offers.json).
// A produção já coleta ao vivo na /api/offers; este script mantém o seed
// fresco para fallback e histórico. Roda via GitHub Actions todo dia às
// 13:05 de Brasília (ver .github/workflows/update-offers.yml) ou à mão:
//   npm run update-offers            # coleta e grava
//   npm run update-offers -- --dry-run
import { readFile, writeFile } from "node:fs/promises";
import { collectAll } from "../shared/collect.mjs";
import { mergeHistory } from "../shared/history.mjs";

const DRY_RUN = process.argv.includes("--dry-run");
const DATA_URL = new URL("../src/data/verified-offers.json", import.meta.url);
const HISTORY_URL = new URL("../src/data/history.json", import.meta.url);

export async function updateOffers({ now = Date.now(), previous, collectors } = {}) {
  const next = await collectAll({ now, previous, collectors });
  for (const check of next.checks) {
    const line = `${check.store}: ${check.status}, ${check.offersFound} oferta(s)`;
    if (check.status === "error") console.error(line);
    else console.log(line);
  }
  return next;
}

const isMain =
  process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const previous = JSON.parse(await readFile(DATA_URL, "utf8"));
  const next = await updateOffers({ previous });
  console.log(`\nTotal: ${next.offers.length} oferta(s) ativa(s) em ${next.checkedAt}`);
  for (const o of next.offers) console.log(`  ${o.store} · ${o.title} até ${o.endsAt}`);
  if (DRY_RUN) {
    console.log("\n--dry-run: nada gravado.");
  } else {
    await writeFile(DATA_URL, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    const history = JSON.parse(await readFile(HISTORY_URL, "utf8"));
    history.entries = mergeHistory(
      history.entries ?? [],
      next.offers,
      next.checkedAt.slice(0, 10),
    );
    await writeFile(HISTORY_URL, `${JSON.stringify(history, null, 2)}\n`, "utf8");
    console.log(
      `\nGravado em src/data/verified-offers.json e histórico com ${history.entries.length} jogo(s).`,
    );
  }
}
