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
import { expiryRemindersDue, newOffersToNotify } from "../shared/alerts.mjs";
import {
  mergeHistory,
  searchHistory,
  totalSavedBrl,
  type HistoryEntry,
} from "../shared/history.mjs";
import historyData from "./data/history.json";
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
const ALERTS_KEY = "tracker-jogos-gratis:alerts:v1";

interface AlertPrefs {
  enabled: boolean;
  stores: Offer["store"][];
  remindHours: number;
  seenKeys: string[];
  remindedKeys: string[];
}

const DEFAULT_ALERTS: AlertPrefs = {
  enabled: false,
  stores: ["epic_pc", "epic_mobile", "steam", "gog"],
  remindHours: 24,
  seenKeys: [],
  remindedKeys: [],
};

function loadAlerts(): AlertPrefs {
  try {
    const raw = localStorage.getItem(ALERTS_KEY);
    return raw ? { ...DEFAULT_ALERTS, ...(JSON.parse(raw) as AlertPrefs) } : DEFAULT_ALERTS;
  } catch {
    return DEFAULT_ALERTS;
  }
}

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
  const [alerts, setAlerts] = useState<AlertPrefs>(loadAlerts);
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [view, setView] = useState<"offers" | "history">("offers");
  const [historyQuery, setHistoryQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = () =>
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
            setPayload((prev) => prev ?? seedPayload());
            setUsingSeed(true);
          }
        });
    load();
    // Reconsulta a cada 15 min: jogo novo aparece (e alerta) sem recarregar.
    const id = setInterval(load, 15 * 60 * 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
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

  useEffect(() => {
    try {
      localStorage.setItem(ALERTS_KEY, JSON.stringify(alerts));
    } catch {
      // sem persistência, os alertas valem só nesta visita
    }
  }, [alerts]);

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

  const historyEntries = useMemo(
    () =>
      mergeHistory(
        historyData.entries as HistoryEntry[],
        offers,
        new Date(now).toISOString().slice(0, 10),
      ),
    [offers, now],
  );
  const saved = useMemo(() => totalSavedBrl(historyEntries), [historyEntries]);
  const visibleHistory = useMemo(
    () => searchHistory(historyEntries, historyQuery),
    [historyEntries, historyQuery],
  );

  const toggleClaimed = (offer: Offer) =>
    setClaimed((prev) => {
      const nextSet = new Set(prev);
      const key = offerKey(offer);
      if (nextSet.has(key)) nextSet.delete(key);
      else nextSet.add(key);
      return nextSet;
    });

  useEffect(() => {
    if (!alerts.enabled || !payload) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const fresh = newOffersToNotify(offers, {
      seenKeys: alerts.seenKeys,
      stores: alerts.stores,
    });
    const due = expiryRemindersDue(offers, {
      now,
      remindHours: alerts.remindHours,
      notifiedKeys: alerts.remindedKeys,
      stores: alerts.stores,
      claimedKeys: [...claimed],
    });
    if (fresh.length === 0 && due.length === 0) return;
    for (const offer of fresh) {
      new Notification(`🎮 ${offer.title} grátis na ${STORES[offer.store]}`, {
        body: `Free-to-keep até ${formatDeadlineBRT(offer.endsAt)}. Toque para resgatar.`,
        tag: offerKey(offer),
      });
    }
    for (const offer of due) {
      new Notification(`⏳ ${offer.title} está acabando`, {
        body: `Grátis na ${STORES[offer.store]} até ${formatDeadlineBRT(offer.endsAt)} (${formatCountdown(offer.endsAt, now)}).`,
        tag: `expiry:${offerKey(offer)}`,
      });
    }
    setAlerts((prev) => ({
      ...prev,
      seenKeys: [...new Set([...prev.seenKeys, ...offers.map(offerKey)])],
      remindedKeys: [
        ...new Set([...prev.remindedKeys, ...due.map(offerKey)]),
      ],
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts.enabled, payload, now]);

  const enableAlerts = async () => {
    if (!("Notification" in window)) {
      setAlertMessage("Este navegador não suporta notificações. Use o feed RSS abaixo.");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setAlertMessage(
        "Permissão de notificação negada. Você pode liberar nas configurações do navegador ou usar o feed RSS.",
      );
      return;
    }
    setAlertMessage(null);
    setAlerts((prev) => ({
      ...prev,
      enabled: true,
      // Não notifica o que já está no ar ao ativar: só jogo novo daqui pra frente.
      seenKeys: [...new Set([...prev.seenKeys, ...offers.map(offerKey)])],
    }));
  };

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

      <nav className="tabs" aria-label="Seções">
        <button
          type="button"
          className={view === "offers" ? "chip active" : "chip"}
          onClick={() => setView("offers")}
        >
          Ofertas atuais
        </button>
        <button
          type="button"
          className={view === "history" ? "chip active" : "chip"}
          onClick={() => setView("history")}
        >
          Histórico
        </button>
      </nav>

      {view === "history" ? (
        <section className="history" aria-label="Histórico de jogos que já foram grátis">
          <h2>Jogos que já foram grátis</h2>
          <p className="history-total">
            Quem resgatou tudo desde 29/12/2026 economizou{" "}
            <strong>
              {saved.total.toLocaleString("pt-BR", {
                style: "currency",
                currency: "BRL",
              })}
            </strong>{" "}
            em {saved.priced} de {saved.totalEntries} jogos com preço original
            confirmado em reais (os demais não entram na soma).
          </p>
          <input
            className="history-search"
            type="search"
            placeholder="Buscar no histórico…"
            value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            aria-label="Buscar no histórico"
          />
          {visibleHistory.length === 0 && (
            <p className="empty">Nenhum jogo do histórico bate com essa busca.</p>
          )}
          <ul className="history-list">
            {visibleHistory.map((entry) => {
              const expired = Date.parse(entry.endsAt) <= now;
              return (
                <li key={offerKey(entry)} className="history-item">
                  <Cover offer={entry} className="history-cover" />
                  <div>
                    <p className="store">
                      {STORES[entry.store]} · {expired ? "encerrou" : "ainda ativo"}
                      {claimed.has(offerKey(entry)) && " · você resgatou ✓"}
                    </p>
                    <h3>{entry.title}</h3>
                    <PriceLine offer={entry} />
                    <p className="deadline">
                      Visto em {entry.firstSeenAt} · até{" "}
                      {formatDeadlineBRT(entry.endsAt)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <>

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

      <section className="alerts" aria-label="Alertas de jogo novo">
        <h2>🔔 Alertas de jogo novo</h2>
        <p>
          Ative para ser avisado <strong>neste navegador, com a aba aberta</strong>,
          quando entrar jogo novo e antes de uma oferta expirar. Sem conta e
          sem e-mail: as preferências ficam só no seu aparelho. Para acompanhar
          com o site fechado, assine o <a href="/feed.xml">feed RSS/Atom</a> no
          seu leitor de feeds.
        </p>
        {alertMessage && <p className="alert-message">{alertMessage}</p>}
        <div className="alert-controls">
          {alerts.enabled ? (
            <button
              type="button"
              className="chip"
              onClick={() => setAlerts((prev) => ({ ...prev, enabled: false }))}
            >
              Desativar alertas
            </button>
          ) : (
            <button type="button" className="claim" onClick={enableAlerts}>
              Ativar alertas neste navegador
            </button>
          )}
          <a className="chip rss-link" href="/feed.xml">
            Feed RSS/Atom
          </a>
        </div>
        <fieldset className="alert-stores">
          <legend>Lojas</legend>
          {(Object.keys(STORES) as Offer["store"][]).map((store) => (
            <label key={store}>
              <input
                type="checkbox"
                checked={alerts.stores.includes(store)}
                onChange={(e) =>
                  setAlerts((prev) => ({
                    ...prev,
                    stores: e.target.checked
                      ? [...prev.stores, store]
                      : prev.stores.filter((s) => s !== store),
                  }))
                }
              />{" "}
              {STORES[store]}
            </label>
          ))}
        </fieldset>
        <label className="alert-remind">
          Lembrar antes de expirar:{" "}
          <select
            value={alerts.remindHours}
            onChange={(e) =>
              setAlerts((prev) => ({ ...prev, remindHours: Number(e.target.value) }))
            }
          >
            <option value={1}>1 hora antes</option>
            <option value={6}>6 horas antes</option>
            <option value={24}>24 horas antes</option>
            <option value={48}>48 horas antes</option>
          </select>
        </label>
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

        </>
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
