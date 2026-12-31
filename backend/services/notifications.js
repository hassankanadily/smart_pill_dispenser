import webpush from "web-push";
import { env } from "../config/env.js";
import { Notification, Subscription, Delivery } from "../models/index.js";
export const pushEnabled = Boolean(
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY,
);
if (pushEnabled)
  webpush.setVapidDetails(
    env.VAPID_SUBJECT,
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
  );
export async function notify(
  key,
  type,
  title,
  body,
  { session = null, commandId, expiresAt } = {},
) {
  return Notification.findOneAndUpdate(
    { key },
    {
      $setOnInsert: {
        key,
        type,
        title,
        body,
        commandId,
        eligibleAt: new Date(),
        expiresAt,
      },
    },
    {
      upsert: true,
      returnDocument: "after",
      session,
      setDefaultsOnInsert: true,
    },
  );
}
export async function runPush() {
  if (!pushEnabled) return;
  const now = new Date();
  // Only create push deliveries for recent, still-relevant alerts; older history stays in the dashboard.
  const notes = await Notification.find({
    eligibleAt: { $gte: new Date(now.getTime() - 24 * 3600000) },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  })
    .select("_id eligibleAt")
    .limit(1000)
    .lean();
  const subs = await Subscription.find({ active: true })
    .select("_id createdAt")
    .lean();
  for (const note of notes) {
    for (const sub of subs) {
      if (sub.createdAt > note.eligibleAt) continue;
      await Delivery.updateOne(
        { notificationId: note._id, subscriptionId: sub._id },
        {
          $setOnInsert: {
            notificationId: note._id,
            subscriptionId: sub._id,
            state: "queued",
            nextAttemptAt: now,
          },
        },
        { upsert: true },
      );
    }
  }
  for (let i = 0; i < 20; i++) {
    const d = await Delivery.findOneAndUpdate(
      {
        attempts: { $lt: 5 },
        $or: [
          { state: "queued", nextAttemptAt: { $lte: now } },
          { state: "sending", claimUntil: { $lt: now } },
        ],
      },
      {
        $set: { state: "sending", claimUntil: new Date(Date.now() + 60000) },
        $inc: { attempts: 1 },
      },
      { returnDocument: "after" },
    );
    if (!d) break;
    const note = await Notification.findById(d.notificationId).lean();
    const sub = await Subscription.findById(d.subscriptionId).lean();
    if (
      !note ||
      !sub?.active ||
      (note.expiresAt && note.expiresAt <= new Date()) ||
      note.createdAt < new Date(Date.now() - 24 * 3600000)
    ) {
      await Delivery.updateOne(
        { _id: d._id },
        { $set: { state: "failed", reason: "Subscription or alert expired" } },
      );
      continue;
    }
    try {
      // Generic content on the lock screen; no medication names or detailed health data.
      const ttl = note.expiresAt
        ? Math.max(
            1,
            Math.min(3600, Math.ceil((note.expiresAt - Date.now()) / 1000)),
          )
        : 3600;
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        JSON.stringify({
          title: "Smart Pill Dispenser",
          body: note.title + ". Open the dashboard for details.",
          tag: note.key,
          url: "/",
        }),
        { TTL: ttl, timeout: 10000 },
      );
      await Delivery.updateOne({ _id: d._id }, { $set: { state: "accepted" } });
    } catch (e) {
      const gone = [404, 410].includes(e.statusCode);
      if (gone)
        await Subscription.updateOne(
          { _id: sub._id },
          { $set: { active: false } },
        );
      await Delivery.updateOne(
        { _id: d._id },
        {
          $set: {
            state: gone || d.attempts >= 5 ? "failed" : "queued",
            reason: "Push service error " + (e.statusCode || "network"),
            nextAttemptAt: new Date(Date.now() + 30000 * 2 ** (d.attempts - 1)),
          },
        },
      );
    }
  }
}
export async function stockAlert(m, session) {
  const daily = m.dose * m.frequency;
  if (m.remaining === 0)
    await notify(
      "stock-empty:" + m._id + ":" + m.version,
      "out_of_stock",
      "Medication out of stock",
      m.name + " has no remaining pills.",
      { session },
    );
  else if (m.remaining < daily * env.LOW_STOCK_DAYS)
    await notify(
      "stock-low:" + m._id + ":" + m.version,
      "low_stock",
      "Medication running low",
      m.name + " has " + m.remaining + " recorded pills remaining.",
      { session },
    );
}
