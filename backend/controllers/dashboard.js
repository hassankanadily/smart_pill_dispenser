import { z } from "zod";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import {
  Medication,
  Command,
  Notification,
  Subscription,
  DeviceError,
} from "../models/index.js";
import { safeEqual, invariant } from "../middleware/http.js";
import { medInput, editInput, id } from "../services/validation.js";
import {
  createMedication,
  updateMedication,
  getOverview,
  lockDevice,
} from "../services/device-state.js";
import { transaction } from "../config/db.js";
import { notify, stockAlert, pushEnabled } from "../services/notifications.js";
import { needsReview, confirmReceipt } from "../services/policy.js";
import {
  createBrowserSession,
  findBrowserSession,
  revokeBrowserSession,
  clearBrowserSession,
  trustedOrigin,
} from "../services/browser-session.js";
export function login(req, res) {
  const input = z
    .object({ username: z.string().max(100), password: z.string().max(500) })
    .strict()
    .parse(req.body);
  invariant(
    safeEqual(input.username, env.ADMIN_USERNAME) &&
      safeEqual(input.password, env.ADMIN_PASSWORD),
    401,
    "Incorrect credentials",
  );
  const token = jwt.sign({}, env.JWT_SECRET, {
    subject: env.ADMIN_USERNAME,
    issuer: "pill-dispenser",
    audience: "dashboard",
    algorithm: "HS256",
    expiresIn: "12h",
  });
  res.json({ token, expiresInSeconds: 43200, username: env.ADMIN_USERNAME });
}
export async function browserLogin(req, res) {
  invariant(trustedOrigin(req), 403, "Request origin not allowed");
  const input = z
    .object({ username: z.string().max(100), password: z.string().max(500) })
    .strict()
    .parse(req.body);
  invariant(
    safeEqual(input.username, env.ADMIN_USERNAME) &&
      safeEqual(input.password, env.ADMIN_PASSWORD),
    401,
    "Incorrect credentials",
  );
  res.json(await createBrowserSession(req, res));
}
export async function browserStatus(req, res) {
  const session = await findBrowserSession(req);
  if (!session) {
    clearBrowserSession(res);
    return res.status(401).json({ error: "Sign in required" });
  }
  res.json({
    username: env.ADMIN_USERNAME,
    expiresAt: session.expiresAt.toISOString(),
  });
}
export async function browserLogout(req, res) {
  invariant(trustedOrigin(req), 403, "Request origin not allowed");
  await revokeBrowserSession(req);
  clearBrowserSession(res);
  res.json({ ok: true });
}
export async function overview(_req, res) {
  res.json(await getOverview());
}
export async function listMedications(_req, res) {
  res.json(
    await Medication.find({ deviceId: env.DEVICE_ID, active: true })
      .sort({ compartment: 1 })
      .lean(),
  );
}
export async function getMedication(req, res) {
  const m = await Medication.findOne({
    _id: id.parse(req.params.id),
    deviceId: env.DEVICE_ID,
    active: true,
  }).lean();
  invariant(m, 404, "Medication not found");
  res.json(m);
}
const mutationResponse = (res, result, code = 200) => {
  return res.status(code).json(result.medication);
};
export async function addMedication(req, res) {
  mutationResponse(res, await createMedication(medInput.parse(req.body)), 201);
}
export async function editMedication(req, res) {
  mutationResponse(
    res,
    await updateMedication(id.parse(req.params.id), editInput.parse(req.body)),
  );
}
export async function deleteMedication(req, res) {
  const r = await updateMedication(id.parse(req.params.id), null, true);
  mutationResponse(res, r);
}
const limitSchema = z.coerce.number().int().min(1).max(100).default(30);
export async function history(req, res) {
  const limit = limitSchema.parse(req.query.limit);
  res.json(
    await Command.find({ deviceId: env.DEVICE_ID })
      .sort({ scheduledAt: -1 })
      .limit(limit)
      .lean(),
  );
}
export async function errors(req, res) {
  res.json(
    await DeviceError.find({ deviceId: env.DEVICE_ID })
      .sort({ createdAt: -1 })
      .limit(limitSchema.parse(req.query.limit))
      .lean(),
  );
}
export async function notifications(req, res) {
  const notes = await Notification.find()
    .sort({ createdAt: -1 })
    .limit(limitSchema.parse(req.query.limit))
    .lean();
  const ids = notes
    .filter(
      (n) =>
        ["dispensing_problem", "dose_unconfirmed"].includes(n.type) &&
        n.commandId,
    )
    .map((n) => n.commandId);
  const commands = await Command.find({
    deviceId: env.DEVICE_ID,
    _id: { $in: ids },
    state: { $in: needsReview },
  }).lean();
  const byId = new Map(commands.map((c) => [String(c._id), c]));
  for (const n of notes) {
    if (!["dispensing_problem", "dose_unconfirmed"].includes(n.type)) continue;
    const c = byId.get(n.commandId);
    if (c) {
      n.outcome = {
        id: n.commandId,
        choice: c.review,
        bench: c.bench, medicationId: String(c.medicationId), version:c.version, manualRemaining:c.manualRemaining,
        requested: c.requested,
        compartment: c.compartment,
        scheduledAt: c.scheduledAt,
      };
      byId.delete(n.commandId);
    }
  }
  res.json(notes);
}
export async function receipt(req, res) {
  const commandId = id.parse(req.params.id);
  const { choice } = z
    .object({ choice: z.enum(["received", "missing", "unsure"]) })
    .strict()
    .parse(req.body);
  res.json(
    await transaction(async (session) => {
      const d = await lockDevice(session);
      const c = await Command.findOne({
        _id: commandId,
        deviceId: d._id,
      }).session(session);
      invariant(c, 404, "Dose not found");
      invariant(!c.bench,409,"Use the test stock correction.");
      if (c.review) {
        invariant(
          c.review === choice,
          409,
          "Already answered. Refresh notifications.",
        );
        return { choice, duplicate: true };
      }
      invariant(
        needsReview.includes(c.state),
        409,
        "Result changed. Refresh notifications.",
      );
      const m = await Medication.findById(c.medicationId).session(session);
      invariant(m, 404, "Medication not found");
      if (choice === "received" && confirmReceipt(c, m)) {
        await m.save({ session });
        if (m.active) await stockAlert(m, session);
      }
      c.review = choice;
      c.reviewedAt = new Date();
      await c.save({ session });
      await Notification.updateMany(
        {
          commandId,
          type: { $in: ["dose_unconfirmed", "dispensing_problem"] },
        },
        { $set: { readAt: c.reviewedAt } },
        { session },
      );
      return { choice };
    }),
  );
}
export async function readNotification(req, res) {
  const n = await Notification.findByIdAndUpdate(
    id.parse(req.params.id),
    { $set: { readAt: new Date() } },
    { returnDocument: "after" },
  );
  invariant(n, 404, "Notification not found");
  res.json(n);
}
export async function readAll(_req, res) {
  await Notification.updateMany(
    { readAt: null },
    { $set: { readAt: new Date() } },
  );
  res.json({ ok: true });
}
export function pushKey(_req, res) {
  res.json({
    enabled: pushEnabled,
    publicKey: pushEnabled ? env.VAPID_PUBLIC_KEY : null,
  });
}
// Only accept HTTPS endpoints of known browser push providers; no arbitrary server-side URL fetching.
const pushEndpoint = z
  .string()
  .url()
  .max(2000)
  .refine((s) => {
    const u = new URL(s);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      [
        "fcm.googleapis.com",
        "android.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
        "push.apple.com",
        "notify.windows.com",
      ].some((host) => u.hostname === host || u.hostname.endsWith("." + host))
    );
  }, "Unsupported push provider");
export async function subscribe(req, res) {
  invariant(pushEnabled, 503, "Web Push is not configured");
  const input = z
    .object({
      endpoint: pushEndpoint,
      keys: z
        .object({
          p256dh: z.string().min(10).max(512),
          auth: z.string().min(8).max(256),
        })
        .strict(),
    })
    .strict()
    .parse(req.body);
  await Subscription.updateOne(
    { endpoint: input.endpoint },
    { $set: { ...input, active: true } },
    { upsert: true },
  );
  res.status(201).json({ ok: true });
}
export async function unsubscribe(req, res) {
  const { endpoint } = z.object({ endpoint: pushEndpoint }).parse(req.body);
  await Subscription.updateOne({ endpoint }, { $set: { active: false } });
  res.json({ ok: true });
}
export async function reconcile(req, res) {
  const commandId = id.parse(req.params.id);
  const { remaining, verified } = z
    .object({
      remaining: z.number().int().min(0).max(100000),
      verified: z.literal(true),
    })
    .strict()
    .parse(req.body);
  const result = await transaction(async (session) => {
    const d = await lockDevice(session);
    const c = await Command.findOne({
      _id: commandId,
      deviceId: d._id,
    }).session(session);
    invariant(c, 404, "Command not found");
    invariant(
      c.state === "uncertain" && c.expiresAt <= new Date(),
      409,
      "Only an expired uncertain command can be reconciled",
    );
    const m = await Medication.findById(c.medicationId).session(session);
    invariant(m, 404, "Medication missing");
    invariant(
      !(await Command.exists({
        deviceId: d._id,
        compartment: c.compartment,
        state: "started",
      }).session(session)),
      409,
      "Wait for the current motor run to finish",
    );
    c.state = "reconciled";
    c.finishedAt = new Date();
    c.manualRemaining = remaining;
    c.reason = "Manually counted and verified by user; outcome not confirmed";
    m.remaining = remaining;
    m.needsReconciliation = false;
    m.stockResetAt = new Date();
    await c.save({ session });
    await m.save({ session });
    await d.save({ session });
    await notify(
      "reconciled:" + c._id,
      "reconciled",
      "Dose reconciled manually",
      "Stock was updated from a manual count. Dispensing outcome remains unverified.",
      { session, commandId: String(c._id) },
    );
    if (m.active) await stockAlert(m, session);
    return { command: c, medication: m };
  });
  res.json(result);
}
