import { useEffect, useState } from "react";
import {
  Bell,
  CalendarDays,
  ChevronRight,
  Clock3,
  Droplets,
  LogOut,
  Package,
  Pill,
  Plus,
  RefreshCw,
  Thermometer,
  WifiOff,
} from "lucide-react";
import {
  Brand,
  Button,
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
} from "../domain.js";
const seconds = (date, now) =>
  date ? Math.max(0, (now - new Date(date).getTime()) / 1000) : Infinity;
const measure = (val, suffix) =>
  typeof val === "number" && Number.isFinite(val)
    ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(val) +
      suffix
    : "—";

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
  const [now, setNow] = useState(Date.now());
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

  const count = Math.min(99, data?.unreadNotifications || 0);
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
      <div className="bench-banner"><strong>Dummy-piece testing only</strong>
        <span>Use an empty dispenser or inert pieces. Wait for sync before refilling. A saved test can run offline.</span></div>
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
                const test = data.tests?.find(t => t.compartment === n && Date.parse(t.expires)>now);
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
                      {m && <span className="tiny-state">{m.remaining} remaining{m.bench ? "" : " · Previous setup"}</span>}
                      {test && <span className="tiny-state">{test.status==="accepted"
                        ? "Command received" : "Waiting for device receipt"}</span>}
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
              onClick={() => navigate("/medications/new")}
            >
              <Plus size={20} /> Add Medication
            </Button>
            {meds.length >= 3 && (
              <p className="hint centered">
                Choose Add Medication to replace an assignment.
              </p>
            )}
          </section>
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
