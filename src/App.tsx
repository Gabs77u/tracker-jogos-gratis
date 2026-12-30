import { useEffect, useMemo, useState } from "react";
import {
  STORES,
  dedupeOffers,
  formatCountdown,
  formatDeadlineBRT,
  offerKey,
  splitByExpiry,
  type Offer,
} from "../shared/offers.mjs";
import verified from "./data/verified-offers.json";

type StoreFilter = "all" | Offer["store"];

interface Payload {
  generatedAt: string;
  verifiedCheckedAt: string | null;
  checks: {
    store: string;
    offersFound: number;
    note: string | null;
    checkedAt?: string;
    status?: string;
  }[];
  offers: Offer[];
  expiredCount: number;
  epicError: string | null;
}

const CLAIMED_KEY = "tracker-jogos-gratis:claimed:v1";

function loadClaimed(): Set<string> {
  try {
    const raw = localStorage.getItem(CLAIMED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function seedPayload(): Payload {
  const offers = dedupeOffers(verified.offers as Offer[]);
  const { active, expired } = splitByExpiry(offers);
  return {
    generatedAt: new Date().toISOString(),
    verifiedCheckedAt: verified.checkedAt,
    checks: verified.checks,
    offers: active,
    expiredCount: expired.length,
    epicError: "offline-seed",
  };
}

export default function App() {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [usingSeed, setUsingSeed] = useState(false);
  const [filter, setFilter] = useState<StoreFilter>("all");
  const [claimed, setClaimed] = useState<Set<string>>(loadClaimed);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/offers")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Payload>;
      })
      .then((data) => {
        if (!cancelled) setPayload(data);
      })
      .catch(() => {
        if (!cancelled) {
          setPayload(seedPayload());
          setUsingSeed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CLAIMED_KEY, JSON.stringify([...claimed]));
    } catch {
      // localStorage indisponível (modo privado): o botão só não persiste.
    }
  }, [claimed]);

  const offers = useMemo(() => {
    if (!payload) return [];
    // Revalida expiração no cliente: oferta que vence com a página aberta some.
    return splitByExpiry(dedupeOffers(payload.offers), now).active;
  }, [payload, now]);

  const visible = useMemo(
    () => (filter === "all" ? offers : offers.filter((o) => o.store === filter)),
    [offers, filter],
  );
  const next = offers[0] ?? null;
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: offers.length };
    for (const o of offers) c[o.store] = (c[o.store] ?? 0) + 1;
    return c;
  }, [offers]);

  const toggleClaimed = (offer: Offer) =>
    setClaimed((prev) => {
      const nextSet = new Set(prev);
      const key = offerKey(offer);
      if (nextSet.has(key)) nextSet.delete(key);
      else nextSet.add(key);
      return nextSet;
    });

  return (
    <main className="page">
      <header className="hero">
        <p className="eyebrow">Free-to-keep · resgatou, ficou seu</p>
        <h1>Tracker de Jogos Grátis</h1>
        <p className="subtitle">
          Jogos base grátis para manter na biblioteca — Epic PC e mobile, Steam
          e GOG — com contagem regressiva e prazo em horário de Brasília.
          Sem free weekend, sem demo, sem DLC solta.
        </p>
        {payload && (
          <p className="meta">
            {offers.length}{" "}
            {offers.length === 1 ? "oferta ativa" : "ofertas ativas"}
            {payload.verifiedCheckedAt &&
              ` · lojas verificadas em ${formatDeadlineBRT(payload.verifiedCheckedAt)}`}
            {usingSeed && " · mostrando dados salvos (API indisponível agora)"}
          </p>
        )}
      </header>

      {!payload && <p className="status">Carregando ofertas…</p>}

      {payload && offers.length === 0 && (
        <section className="empty">
          <h2>Nenhuma oferta ativa agora</h2>
          <p>
            Nenhum jogo base free-to-keep com prazo aberto nas lojas
            acompanhadas neste momento. A Epic troca o jogo grátis todo dia às
            13h (Brasília) na maratona de fim de ano, e toda quinta no resto do
            ano — volta depois das 13h.
          </p>
        </section>
      )}

      {next && (
        <section className="next" aria-label="Próximo a expirar">
          <Cover offer={next} className="next-cover" />
          <div className="next-content">
            <p className="next-label">⏳ Próximo a expirar</p>
            <div className="next-body">
              <div>
                <h2>{next.title}</h2>
                <p className="store">{STORES[next.store]}</p>
                <PriceLine offer={next} />
                <p className="deadline">Até {formatDeadlineBRT(next.endsAt)}</p>
              </div>
              <div className="countdown" aria-live="off">
                {formatCountdown(next.endsAt, now)}
              </div>
            </div>
            <OfferActions
              offer={next}
              claimed={claimed.has(offerKey(next))}
              onToggle={() => toggleClaimed(next)}
            />
          </div>
        </section>
      )}

      {payload && offers.length > 0 && (
        <nav className="filters" aria-label="Filtrar por loja">
          {(["all", "epic_pc", "epic_mobile", "steam", "gog"] as StoreFilter[]).map(
            (f) => (
              <button
                key={f}
                className={filter === f ? "chip active" : "chip"}
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
              >
                {f === "all" ? "Todas" : STORES[f]} ({counts[f] ?? 0})
              </button>
            ),
          )}
        </nav>
      )}

      {payload && offers.length > 0 && visible.length === 0 && (
        <section className="empty">
          <h2>Nada na {filter === "all" ? "lista" : STORES[filter]} agora</h2>
          <p>
            {payload.checks.find((c) => c.store === filter)?.note ??
              "Nenhuma oferta free-to-keep ativa nesta loja na última verificação."}
          </p>
        </section>
      )}

      <section className="grid">
        {visible.map((offer) => {
          const isClaimed = claimed.has(offerKey(offer));
          return (
            <article
              key={offerKey(offer)}
              className={isClaimed ? "card claimed" : "card"}
            >
              <Cover offer={offer} className="cover" />
              <div className="card-body">
                <p className="store">{STORES[offer.store]}</p>
                <h3>{offer.title}</h3>
                <PriceLine offer={offer} />
                <p className="deadline">
                  Até {formatDeadlineBRT(offer.endsAt)} ·{" "}
                  <strong>{formatCountdown(offer.endsAt, now)}</strong>
                </p>
                <p className="effort">{offer.effort}</p>
                {offer.note && <p className="note">{offer.note}</p>}
                <OfferActions
                  offer={offer}
                  claimed={isClaimed}
                  onToggle={() => toggleClaimed(offer)}
                />
              </div>
            </article>
          );
        })}
      </section>

      {payload && payload.checks.length > 0 && (
        <section className="checks" aria-label="Última verificação por loja">
          <h2>Última verificação por loja</h2>
          <ul>
            {payload.checks.map((check) => (
              <li key={check.store}>
                <strong>{STORES[check.store as Offer["store"]] ?? check.store}</strong>
                {" · "}
                {check.checkedAt
                  ? formatDeadlineBRT(check.checkedAt)
                  : payload.verifiedCheckedAt
                    ? formatDeadlineBRT(payload.verifiedCheckedAt)
                    : "horário desconhecido"}
                {" · "}
                {check.offersFound}{" "}
                {check.offersFound === 1 ? "oferta" : "ofertas"}
                {check.status === "error" &&
                  " · fonte indisponível na última coleta (ofertas anteriores mantidas)"}
              </li>
            ))}
          </ul>
          <p>
            Coleta automática diária logo depois das 13h (Brasília), nas
            fontes oficiais das lojas. Oferta expirada sai da lista sozinha.
          </p>
        </section>
      )}

      <footer className="footer">
        <p>
          Escopo: só jogo base free-to-keep com prazo. Preços e prazos são os
          das lojas oficiais no Brasil e podem mudar — confira na página do
          resgate. O “já resgatei” fica salvo só neste navegador, sem login.
        </p>
      </footer>
    </main>
  );
}

function Cover({ offer, className }: { offer: Offer; className: string }) {
  const [failed, setFailed] = useState(false);
  if (!offer.imageUrl || failed) {
    return (
      <div className={`${className} placeholder`} aria-hidden="true">
        <span>{offer.title.slice(0, 1)}</span>
        <span className="badge">-100%</span>
      </div>
    );
  }
  return (
    <div className={`${className} cover-wrap`}>
      <img
        src={offer.imageUrl}
        alt={`Capa de ${offer.title}`}
        loading="lazy"
        onError={() => setFailed(true)}
      />
      <span className="badge">-100%</span>
    </div>
  );
}

function PriceLine({ offer }: { offer: Offer }) {
  return (
    <p className="price">
      {offer.originalPriceLabel && (
        <s className="original-price">{offer.originalPriceLabel}</s>
      )}{" "}
      <strong className="free-price">Grátis</strong>
    </p>
  );
}

function OfferActions({
  offer,
  claimed,
  onToggle,
}: {
  offer: Offer;
  claimed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="actions">
      <a
        className="claim"
        href={offer.claimUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        Resgatar na loja oficial ↗
      </a>
      <button
        className={claimed ? "claimed-btn on" : "claimed-btn"}
        onClick={onToggle}
        aria-pressed={claimed}
      >
        {claimed ? "✓ Já resgatei (desfazer)" : "Já resgatei"}
      </button>
    </div>
  );
}
