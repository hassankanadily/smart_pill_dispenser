import { env } from "../config/env.js";
import { Device, Medication, Command, Notification } from "../models/index.js";
import { transaction } from "../config/db.js";
import {
  unresolved,
  finalStates,
  commandPayload,
  occurrenceDates,
} from "./domain.js";
import { invariant } from "../middleware/http.js";
import { notify, stockAlert } from "./notifications.js";

export async function ensureDevice() {
  await Device.updateOne(
    { _id: env.DEVICE_ID },
    {
      $setOnInsert: {
        slots: [1, 2, 3].map((compartment) => ({
          compartment,
          active: false,
          version: 0,
          acknowledgedVersion: -1,
        })),
        online: false,
        mutationSequence: 0,
      },
    },
    { upsert: true },
  );
}
export async function lockDevice(session) {
  const d = await Device.findOneAndUpdate(
    { _id: env.DEVICE_ID },
    { $inc: { mutationSequence: 1 } },
    { new: true, session },
  );
  invariant(d, 503, "Device not initialized");
  return d;
}
export async function markSeen(d) {
  const wasOffline = !d.online && d.lastSeenAt;
  d.lastSeenAt = new Date();
  d.online = true;
  return wasOffline;
}
export function slotPayload(s) {
  return {
    compartment: s.compartment,
    pillId: s.pillId ?? null,
    pillName: s.pillName ?? null,
    active: s.active,
    configurationVersion: s.version,
  };
}
export function setSlot(d, n, med) {
  const s = d.slots.find((s) => s.compartment === n);
  s.version++;
  s.pillId = med ? String(med._id) : null;
  s.pillName = med?.name ?? null;
  s.active = Boolean(med);
  s.acknowledgedVersion = -1;
  s.acknowledgedAt = undefined;
  return s.version;
}
// An edit must not replace a medication while physical execution is possible.
// Request cancellation first; the user retries the edit once the device confirms cancellation.
export async function cancelOrBlock(session, compartments) {
  const existing = await Command.find({
    deviceId: env.DEVICE_ID,
    compartment: { $in: compartments },
    state: { $in: unresolved },
  }).session(session);
  const waiting = [];
  for (const c of existing) {
    if (c.state === "queued" && !c.offeredAt) {
      c.state = "cancelled";
      c.finishedAt = new Date();
      c.reason = "Configuration changed before offer";
      await c.save({ session });
      continue;
    }
    if (["offered", "accepted"].includes(c.state)) {
      c.state = "cancel_requested";
      c.cancelRequestedAt = new Date();
      await c.save({ session });
    }
    waiting.push({ commandId: String(c._id), state: c.state });
  }
  return waiting;
}
export async function createMedication(input) {
  return transaction(async (session) => {
    const d = await lockDevice(session);
    invariant(
      input.remaining >= input.dose,
      400,
      "Initial count needs to cover at least one dose",
    );
    invariant(
      !(await Medication.exists({
        deviceId: d._id,
        compartment: input.compartment,
        active: true,
      }).session(session)),
      409,
      "Compartment in use",
    );
    const waiting = await cancelOrBlock(session, [input.compartment]);
    if (waiting.length) return { waiting };
    const m = new Medication({
      ...input,
      deviceId: d._id,
      active: true,
      effectiveAt: new Date(),
    });
    m.version = setSlot(d, input.compartment, m);
    await m.save({ session });
    await d.save({ session });
    await stockAlert(m, session);
    return { medication: m };
  });
}
export async function updateMedication(id, input, remove = false) {
  return transaction(async (session) => {
    const d = await lockDevice(session);
    const m = await Medication.findOne({
      _id: id,
      deviceId: d._id,
      active: true,
    }).session(session);
    invariant(m, 404, "Medication not found");
    const target = remove ? m.compartment : input.compartment;
    if (m.needsReconciliation && !remove)
      invariant(
        input.stockVerified === true,
        409,
        "Physically count and verify stock before editing this medication.",
      );
    invariant(
      !(await Medication.exists({
        _id: { $ne: m._id },
        deviceId: d._id,
        compartment: target,
        active: true,
      }).session(session)),
      409,
      "Compartment in use",
    );
    const waiting = await cancelOrBlock(session, [
      ...new Set([m.compartment, target]),
    ]);
    if (waiting.length) return { waiting };
    const previous = m.compartment;
    if (remove) {
      m.active = false;
      m.version = setSlot(d, previous, null);
    } else {
      if (target !== previous) setSlot(d, previous, null);
      Object.assign(m, input, {
        effectiveAt: new Date(),
        needsReconciliation: false,
      });
      m.version = setSlot(d, target, m);
      await stockAlert(m, session);
    }
    await m.save({ session });
    await d.save({ session });
    return { medication: m };
  });
}
export async function getOverview() {
  const [d, medications, history, notes] = await Promise.all([
    Device.findById(env.DEVICE_ID).lean(),
    Medication.find({ deviceId: env.DEVICE_ID, active: true })
      .sort({ compartment: 1 })
      .lean(),
    Command.find({
      deviceId: env.DEVICE_ID,
      state: { $in: finalStates.concat(["uncertain"]) },
    })
      .sort({ scheduledAt: -1 })
      .limit(10)
      .lean(),
    Notification.countDocuments({ readAt: null }),
  ]);
  const online = Boolean(
    d?.lastSeenAt &&
    Date.now() - new Date(d.lastSeenAt).getTime() <
      env.OFFLINE_AFTER_SECONDS * 1000,
  );
  const nextCommand = await Command.findOne({
    deviceId: env.DEVICE_ID,
    state: { $in: ["queued", "offered", "accepted", "started"] },
    expiresAt: { $gt: new Date() },
  })
    .sort({ scheduledAt: 1 })
    .lean();
  const now = new Date();
  const future =
    medications
      .flatMap((m) =>
        occurrenceDates(
          m,
          now,
          new Date(now.getTime() + 3 * 86400000),
          env.TIME_ZONE,
        )
          .filter((o) => !o.nonexistent)
          .map((o) => ({
            pillId: String(m._id),
            pillName: m.name,
            compartment: m.compartment,
            pillsPerDose: m.dose,
            scheduledAt: o.scheduledAt,
            expiresAt: o.expiresAt,
          })),
      )
      .sort((a, b) => a.scheduledAt - b.scheduledAt)[0] || null;
  return {
    nextMedication: future,
    device: d
      ? {
          id: d._id,
          online,
          lastSeenAt: d.lastSeenAt,
          telemetryReceivedAt: d.telemetryReceivedAt,
          telemetry: d.telemetry,
          slots: d.slots,
        }
      : null,
    medications,
    history,
    unreadNotifications: notes,
    nextCommand: nextCommand ? commandPayload(nextCommand) : null,
    settings: {
      timezone: env.TIME_ZONE,
      defaultWindowMinutes: env.DEFAULT_WINDOW_MINUTES,
      pushEnabled: Boolean(env.VAPID_PUBLIC_KEY),
    },
  };
}
