// GET /feed.xml (rewrite em vercel.json) — feed Atom público das ofertas
// atuais, para acompanhar em leitor de RSS sem conta e sem backend.
import { buildOffersPayload } from "./offers.mjs";
import { offersToAtom } from "../shared/alerts.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  const payload = await buildOffersPayload();
  const rawHost = String(req.headers?.host ?? "");
  const host = /^[a-z0-9.-]+(:\d+)?$/i.test(rawHost)
    ? rawHost
    : "tracker-jogos-gratis.vercel.app";
  const xml = offersToAtom(payload.offers, {
    siteUrl: `https://${host}`,
    updatedAt: payload.generatedAt,
  });
  res.setHeader("Content-Type", "application/atom+xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  res.status(200).send(xml);
}
