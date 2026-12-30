import { useEffect, useState } from "react";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
  Droplets,
  LogOut,
  Package,
  Pill,
  Plus,
  RefreshCw,
  Thermometer,
  AlertTriangle,
  WifiOff,
} from "lucide-react";
import {
  Brand,
  Button,
  Dialog,
  Notice,
  Loading,
  Retry,
} from "../components/UI.jsx";
import {
  COMPARTMENTS,
  dayLabel,
  prettyDate,
  prettyTime,
  upcoming,
  stateLabel,
  statusTone,
} from "../domain.js";
const seconds = (date, now) =>
  date ? Math.max(0, (now - new Date(date).getTime()) / 1000) : Infinity;
const measure = (val, suffix) =>
  typeof val === "number" && Number.isFinite(val)
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(val) +
      suffix
    : "—";

function Reconcile({ item, request, onClose, onDone, device, zone }) {
  const [remaining, setRemaining] = useState(""),
    [verified, setVerified] = useState(false),
    [working, setWorking] = useState(false),
    [error, setError] = useState("");
  async function save(e) {
    e.preventDefault();
    if (
      !verified ||
      working ||
      remaining === "" ||
      !Number.isInteger(Number(remaining)) ||
      Number(remaining) < 0 ||
      Number(remaining) > 100000
    )
      return;
    setWorking(true);
    setError("");
    try {
      await request("/api/commands/" + item._id + "/reconcile", {
        method: "POST",
        body: { remaining: Number(remaining), verified: true },
      });
      await onDone();
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(false);
    }
  }
  return (
    <Dialog title="Verify dispensing outcome" onClose={onClose} busy={working}>
      <p className="muted">
        {item.pillName} · Compartment {item.compartment} ·{" "}
        {prettyDate(item.scheduledAt, zone)}
      </p>
      <Notice>
        Check the physical dispenser. Do not assume an unconfirmed dose was
        missed or issue a replacement dose automatically.
      </Notice>
      {error && <Notice tone="error">{error}</Notice>}
      <form className="stack" onSubmit={save}>
        <label className="field">
          Physically counted remaining pills
          <input
            type="number"
            min="0"
            max="100000"
            step="1"
            value={remaining}
            onChange={(e) => setRemaining(e.target.value)}
            required
          />
        </label>
        <label className="checkline">
          <input
            type="checkbox"
            checked={verified}
            onChange={(e) => setVerified(e.target.checked)}
          />
          I verified the device is stopped and counted the remaining medication.
        </label>
        <Button
          type="submit"
          busy={working}
          disabled={!verified || remaining === ""}
        >
          Save verified count
        </Button>
        <Button kind="secondary" onClick={onClose}>
          Cancel
        </Button>
      </form>
    </Dialog>
  );
}
export default function Home({
  data,
  stale,
  error,
  refresh,
  request,
  navigate,
  logout,
  toast,
}) {
  const [now, setNow] = useState(Date.now()),
    [expanded, setExpanded] = useState(false),
    [history, setHistory] = useState(null),
    [historyError, setHistoryError] = useState(""),
    [loadingHistory, setLoadingHistory] = useState(false),
    [reconciling, setReconciling] = useState(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(t);
  }, []);
  const device = data?.device,
    zone = data?.settings?.timezone || "Africa/Cairo",
    meds = data?.medications || [],
    telemetry = device?.telemetry;
  const online = Boolean(
    device?.online &&
    !stale &&
    seconds(device.lastSeenAt, now) < (data?.settings?.offlineSeconds || 90),
  );
  const readingsFresh = Boolean(
    online &&
    telemetry &&
    seconds(device.telemetryReceivedAt, now) <
      (data?.settings?.telemetrySeconds || 300) +
        (data?.settings?.offlineSeconds || 90),
  );
  const statusText = readingsFresh
    ? {
        idle: "Idle",
        ready: "Ready",
        dispensing: "Dispensing",
        error: "Device error",
      }[telemetry.status] || "Status unavailable"
    : "Status unavailable";
  const next = upcoming(data, now);
  const recent = history || data?.history || [];

  const count = Math.min(99, data?.unreadNotifications || 0);
  async function loadHistory() {
    setLoadingHistory(true);
    setHistoryError("");
    try {
      setHistory(await request("/api/commands?limit=100"));
    } catch (e) {
      setHistoryError(e.message);
    } finally {
      setLoadingHistory(false);
    }
  }
  function toggleHistory() {
    setExpanded((v) => !v);
    if (!expanded) void loadHistory();
  }
  function viewUncertain() {
    setExpanded(true);
    void loadHistory();
    setTimeout(
      () =>
        document
          .getElementById("activity")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      50,
    );
  }
  return (
    <main className="home-page">
      <header className="home-header">
        <Brand />
        <div className="header-actions">
          <span className={"device-chip " + (online ? "online" : "offline")}>
            <span className="status-dot" />
            {stale ? "Unknown" : online ? "Online" : "Offline"}
          </span>
          <button
            className="icon-btn bell"
            aria-label={
              "Notifications" + (count ? ", " + count + " unread" : "")
            }
            onClick={() => navigate("/notifications")}
          >
            <Bell size={22} />
            {count > 0 && (
              <span className="unread-dot">{count > 9 ? "9+" : count}</span>
            )}
          </button>
        </div>
      </header>
      {error && (
        <Notice tone="error" action={<Retry onClick={refresh} />}>
          {error}
          {data ? " Showing last available information." : ""}
        </Notice>
      )}
      {!data && !error ? (
        <Loading label="Connecting to your dispenser…" />
      ) : null}
      {data && (
        <>
          <section className="overview" aria-label="Device overview">
            <div className="sensor-card">
              <div className="sensor-line">
                <Thermometer size={22} />
                <div>
                  <strong>{measure(telemetry?.temperature, "°C")}</strong>
                  <span>Temperature</span>
                </div>
              </div>
              <div className="sensor-divider" />
              <div className="sensor-line humidity">
                <Droplets size={21} />
                <div>
                  <strong>{measure(telemetry?.humidity, "%")}</strong>
                  <span>Humidity</span>
                </div>
              </div>
              {!readingsFresh && (
                <span className="reading-stale">
                  {telemetry ? "Last reading · stale" : "No readings yet"}
                </span>
              )}
            </div>
            <div className={"next-card" + (next?.isDue ? " due" : "")}>
              <div className="next-inner">
                <CalendarDays size={22} />
                <div className="next-copy">
                  <span>
                    {next?.isDue
                      ? readingsFresh && telemetry.status === "dispensing"
                        ? "Dispensing in progress"
                        : "Scheduled dose window"
                      : "Next dose"}
                  </span>
                  <strong>{next?.name || "No scheduled dose"}</strong>
                  {next && (
                    <p>
                      {dayLabel(next.time, zone, now)},{" "}
                      {prettyTime(next.time, zone)} · {next.quantity}{" "}
                      {next.quantity === 1 ? "pill" : "pills"}
                    </p>
                  )}
                  {next?.isDue && (
                    <small>
                      Ends {prettyTime(next.expires, zone)}.{" "}
                      {readingsFresh && telemetry.status === "dispensing"
                        ? "Wait for completion."
                        : "Check the physical dispenser."}
                    </small>
                  )}
                </div>
              </div>
            </div>
          </section>
          {data.nextGroup?.length > 1 && (
            <p className="group-order">
              Same time ·{" "}
              {data.nextGroup
                .map(
                  (x) =>
                    x.compartment + ". " + x.pillName + " × " + x.pillsPerDose,
                )
                .join(" → ")}
            </p>
          )}
          <div className="device-detail">
            <span
              title={
                device?.lastSeenAt
                  ? prettyDate(device.lastSeenAt, zone)
                  : undefined
              }
            >
              <Clock3 size={13} />
              {readingsFresh ? statusText + " · " : ""}
              {device?.lastSeenAt
                ? "Last contact " + prettyDate(device.lastSeenAt, zone)
                : "Device not connected yet"}
            </span>
            <button
              className="text-btn refresh"
              onClick={refresh}
              aria-label="Refresh dashboard"
            >
              <RefreshCw size={14} />
            </button>
          </div>
          {online && readingsFresh && telemetry?.status === "error" && (
            <Notice tone="error">
              The dispenser reported an error. Check notifications and the
              device.
            </Notice>
          )}
          {online &&
            readingsFresh &&
            telemetry?.clockSynchronized === false && (
              <Notice>
                Device clock is not synchronized. Check the dispenser before
                using it.
              </Notice>
            )}

          <section className="med-section" aria-label="Medication compartments">
            <div className="section-heading">
              <h2>My medications</h2>
              <span>{meds.length} of 3 used</span>
            </div>
            <div className="med-list">
              {COMPARTMENTS.map((n) => {
                const m = meds.find((x) => x.compartment === n),
                  slot = device?.slots?.find((x) => x.compartment === n);
                if (!m && data.heldCompartments?.includes(n))
                  return (
                    <button
                      className="med-card"
                      key={n}
                      onClick={viewUncertain}
                    >
                      <span className="med-icon">
                        <AlertTriangle size={22} />
                      </span>
                      <span className="med-copy">
                        <strong>Check previous run</strong>
                        <span className="compartment-label">
                          Compartment {n} · View history
                        </span>
                      </span>
                      <ChevronRight size={20} />
                    </button>
                  );
                const syncing = Boolean(
                  m && slot && slot.acknowledgedVersion !== slot.version,
                );
                return (
                  <button
                    key={n}
                    className={"med-card" + (m ? "" : " empty-card")}
                    onClick={() =>
                      navigate(
                        m
                          ? "/medications/" + m._id + "/edit"
                          : "/medications/new?compartment=" + n,
                      )
                    }
                    aria-label={
                      m
                        ? "Edit " + m.name + ", compartment " + n
                        : "Add medication to compartment " + n
                    }
                  >
                    <span className={"med-icon" + (m ? "" : " empty-icon")}>
                      {m ? <Pill size={25} /> : <Plus size={25} />}
                    </span>
                    <span className="med-copy">
                      <strong>{m?.name || "Empty compartment"}</strong>
                      <span className="compartment-label">
                        <Package size={13} /> Compartment {n}
                      </span>
                      {m && m.remaining === 0 ? (
                        <span className="tiny-state warn">Out of stock</span>
                      ) : syncing ? (
                        <span className="tiny-state">Awaiting device sync</span>
                      ) : null}
                    </span>
                    <ChevronRight className="chevron" size={22} />
                  </button>
                );
              })}
            </div>
            <Button
              className="add-main"
              disabled={COMPARTMENTS.every(
                (n) =>
                  meds.some((m) => m.compartment === n) ||
                  data.heldCompartments?.includes(n),
              )}
              onClick={() => navigate("/medications/new")}
            >
              <Plus size={20} /> Add Medication
            </Button>
            {meds.length >= 3 && (
              <p className="hint centered">
                All compartments are in use. Select a medication to manage it.
              </p>
            )}
          </section>
          <section id="activity" className="activity-section">
            <button
              className="activity-toggle"
              onClick={toggleHistory}
              aria-expanded={expanded}
            >
              <span>
                <Clock3 size={18} /> Dispensing history
              </span>
              <ChevronDown className={expanded ? "rotate" : ""} size={19} />
            </button>
            {expanded && (
              <div className="activity-body">
                <div className="activity-head">
                  <span>Most recent events</span>
                  <button
                    className="text-btn"
                    onClick={loadHistory}
                    disabled={loadingHistory}
                  >
                    <RefreshCw size={15} /> Refresh
                  </button>
                </div>
                {loadingHistory && <Loading label="Loading history…" />}
                {historyError && <Notice tone="error">{historyError}</Notice>}
                {!recent.length && !loadingHistory && (
                  <p className="empty-text">No dispensing records yet.</p>
                )}
                {recent.map((item) => (
                  <article className="activity-row" key={item._id}>
                    <div className="activity-line">
                      <strong>{item.pillName}</strong>
                      <span className={"state-badge " + statusTone(item.state)}>
                        {stateLabel[item.state] || item.state}
                      </span>
                    </div>
                    <p>
                      {prettyDate(item.scheduledAt, zone)} · Compartment{" "}
                      {item.compartment}
                    </p>
                    {Number.isInteger(item.detected) && (
                      <p>
                        {item.detected} of {item.requested} pills detected
                      </p>
                    )}
                    {item.reason && <p>{item.reason}</p>}
                    {item.review && (
                      <p>
                        Reported ·{" "}
                        {
                          {
                            received: "Received all",
                            missing: "Missing pills",
                            unsure: "Not sure",
                          }[item.review]
                        }
                      </p>
                    )}
                    {item.state === "uncertain" &&
                      item.review !== "received" && (
                        <button
                          className="text-btn"
                          onClick={() => setReconciling(item)}
                        >
                          Verify remaining stock <ChevronRight size={14} />
                        </button>
                      )}
                  </article>
                ))}
              </div>
            )}
          </section>
          {reconciling && (
            <Reconcile
              item={reconciling}
              device={{ ...device, online }}
              request={request}
              zone={zone}
              onClose={() => setReconciling(null)}
              onDone={async () => {
                await refresh();
                await loadHistory();
                toast("Verified stock saved.");
              }}
            />
          )}
        </>
      )}
      <footer className="home-footer">
        <span>{device?.id || "Smart Pill Dispenser"}</span>
        <button className="text-btn" onClick={logout}>
          <LogOut size={15} /> Sign out
        </button>
      </footer>
    </main>
  );
}
