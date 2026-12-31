import { cancelPending, editableCount, pendingStates } from "./policy.js";
import { env } from "../config/env.js";
import { Device, Medication, Command, Notification } from "../models/index.js";
import { transaction } from "../config/db.js";
import { finalStates, commandPayload, occurrenceDates } from "./domain.js";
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
    { returnDocument: "after", session },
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
// Serialize deletion against starts using the same device write in both transactions.
async function cancelScheduled(session, medicationId) {
  const commands = await Command.find({
    deviceId: env.DEVICE_ID,
    medicationId,
    state: { $in: pendingStates },
  }).session(session);
  const at = new Date();
  for (const c of commands) {
    cancelPending(c, at);
    await c.save({ session });
    await Notification.updateMany(
      {
        commandId: String(c._id),
        type: { $in: ["upcoming", "dose_due", "expiring"] },
      },
      {
        $set: {
          expiresAt: at,
          readAt: at,
          body: c.pillName + " • Schedule cancelled",
          title: "Schedule cancelled",
        },
      },
      { session },
    );
  }
}
export const holdFilter = {
  state: "started",
};
async function checkReuse(session, deviceId, compartment) {
  const held = await Command.exists({
    deviceId,
    compartment,
    ...holdFilter,
  }).session(session);
  invariant(
    !held,
    409,
    "This compartment has an unfinished motor run. Wait until it stops.",
  );
}
// Only replace the assignment that the form actually displayed.
async function replaceTarget(session,d,input,except) {
  const target=await Medication.findOne({deviceId:d._id,active:true,compartment:input.compartment}).session(session);
  if (!target || String(target._id)===String(except)) return;
  invariant(input.bench && input.replaceId===String(target._id),409,"Assignment changed. Reload the compartment.");
  await cancelScheduled(session,target._id);
  target.active=false;
  await target.save({session});
}
export async function createMedication(input) {
  return transaction(async (session) => {
    const d = await lockDevice(session);
    invariant(
      input.remaining >= input.dose,
      400,
      "Initial count needs to cover at least one dose",
    );
    await checkReuse(session,d._id,input.compartment);
    await replaceTarget(session,d,input);
    delete input.replaceId;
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
    if (!remove) {
      const count = editableCount(m, input);
      invariant(
        count !== null,
        409,
        "Someone updated this medication. Reload it before changing the count or schedule.",
      );
      if (target !== m.compartment) await checkReuse(session, d._id, target);
      invariant(
        !(await Command.exists({
          deviceId: d._id,
          medicationId: m._id,
          state: "started",
        }).session(session)),
        409,
        "Motor run in progress. Edit after it finishes.",
      );
      if (count !== m.remaining) m.stockResetAt = new Date();
      input.remaining = count;
      if (target !== m.compartment) await replaceTarget(session,d,input,m._id);
      delete input.replaceId;
    }
    await cancelScheduled(session, m._id);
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
  const [d, medications, notes] = await Promise.all([
    Device.findById(env.DEVICE_ID).lean(),
    Medication.find({ deviceId: env.DEVICE_ID, active: true })
      .sort({ compartment: 1 })
      .lean(),
    Notification.countDocuments({ readAt: null }),
  ]);
  const online = Boolean(
    d?.lastSeenAt &&
    Date.now() - new Date(d.lastSeenAt).getTime() <
      env.OFFLINE_AFTER_SECONDS * 1000,
  );
  const upcomingCommands = await Command.find({
    deviceId: env.DEVICE_ID,
    state: { $in: ["queued", "offered", "accepted", "started"] },
    expiresAt: { $gt: new Date() },
  })
    .sort({ scheduledAt: 1, compartment: 1 })
    .lean();
  const nextCommand = upcomingCommands[0];
  const now = new Date();
  const futureList = medications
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
    .sort(
      (a, b) => a.scheduledAt - b.scheduledAt || a.compartment - b.compartment,
    );
  const future = futureList[0] || null;
  const events = [
    ...upcomingCommands.map((c) => ({
      pillId: String(c.medicationId),
      pillName: c.pillName,
      scheduledAt: c.scheduledAt,
      compartment: c.compartment,
      pillsPerDose: c.requested,
    })),
    ...futureList,
  ].sort(
    (a, b) => a.scheduledAt - b.scheduledAt || a.compartment - b.compartment,
  );
  const nextGroup = events.filter(
    (e, i) =>
      +e.scheduledAt === +events[0]?.scheduledAt &&
      events.findIndex((x) => x.pillId === e.pillId) === i,
  );
  const held = await Command.distinct("compartment", {
    deviceId: env.DEVICE_ID,
    ...holdFilter,
  });

  return {
    heldCompartments: held,
    tests: upcomingCommands.filter(c => c.bench).map(c => ({
      compartment: c.compartment, status: c.state, due:c.scheduledAt, expires:c.expiresAt
    })),
    nextGroup,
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

    unreadNotifications: notes,
    nextCommand: nextCommand ? commandPayload(nextCommand) : null,
    settings: {
      benchProtocol: 1,
      telemetrySeconds: env.TELEMETRY_INTERVAL_SECONDS,
      offlineSeconds: env.OFFLINE_AFTER_SECONDS,
      timezone: env.TIME_ZONE,
      defaultWindowMinutes: env.DEFAULT_WINDOW_MINUTES,
      pushEnabled: Boolean(env.VAPID_PUBLIC_KEY),
    },
  };
}
