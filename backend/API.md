# Backend API reference

Base URL: http://127.0.0.1:5000. Use HTTPS in deployment. JSON requests and responses. UTC ISO 8601 timestamps on the wire.

## Authentication

POST /api/auth/login with {"username":"your-user","password":"your-password"}. Returns token, expiresInSeconds, username. Dashboard requests: Authorization: Bearer <JWT>. Device requests: Authorization: Bearer <DEVICE_API_KEY> and X-Device-Id: <DEVICE_ID>. Never include the device secret in React. GET /health is public.

Errors contain {"error":"message","details":[...]} (details optional). Invalid input 400, unauthorized 401, not found 404, conflict 409, rate limit 429, database/server 500/503.


### Browser remembered login (90 days)

Use POST /api/auth/session with the same login JSON and the configured frontend Origin. Returns username and expiresAt and sets an opaque HttpOnly, SameSite=Strict cookie (Secure for HTTPS). The browser uses same-origin /api requests through the Vercel rewrite or Vite proxy. GET /api/auth/session returns username and expiresAt when valid or 401 when absent/expired. DELETE /api/auth/session, with the configured frontend Origin, clears the cookie and deletes its server record. The stored hash expires after 90 days; password or JWT secret changes invalidate existing browser sessions. Cookie-authenticated writes require the exact frontend origin. All API responses specify no-store. The existing bearer login remains for authorized non-browser API clients.

## User endpoints

| HTTP | Endpoint | Purpose |
|---|---|---|
| GET | /api/dashboard | Device status/telemetry/slots, medications, nextMedication, nextCommand, recent outcomes, unread count, settings |
| GET | /api/medications | All active medications |
| POST | /api/medications | Add |
| GET | /api/medications/:id | Prefill edit form |
| PUT | /api/medications/:id | Edit |
| DELETE | /api/medications/:id | Disable medication (preserve history) |
| GET | /api/commands?limit=30 | Command history |
| POST | /api/commands/:id/reconcile | Manually verify expired uncertain dose |
| GET | /api/errors?limit=30 | Errors |
| GET | /api/notifications?limit=30 | Notification history |
| PATCH | /api/notifications/:id/read | Mark read |
| PATCH | /api/notifications/read-all | Mark all read |
| GET | /api/push/public-key | VAPID public key and enabled flag |
| POST | /api/push/subscriptions | Save push subscription |
| DELETE | /api/push/subscriptions | Disable subscription |

No remote dispensing endpoint.

POST/PUT medication example (synthetic data):

~~~json
{
  "name": "Test tablet",
  "compartment": 1,
  "remaining": 24,
  "frequency": 2,
  "dose": 2,
  "times": ["08:00", "20:00"],
  "windowMinutes": 30
}
~~~

Omit windowMinutes or pass null for the configured default. PUT accepts expectedVersion and expectedRemaining. Send keepStock=true for a schedule-only edit. A stale edit or a busy target returns 409. Deletion archives the medication and cancels pending commands immediately. A run already started can still report its original result. GET /api/dashboard includes heldCompartments and nextGroup.

POST /api/commands/:id/receipt accepts {"choice":"received"}, {"choice":"missing"} or {"choice":"unsure"}. GET /api/notifications returns outcome with the command id, requested count, compartment, scheduledAt and optional choice for reviewable results. The first response is final. Repeating it is safe. No response starts a motor. Reconciliation accepts {"remaining":18,"verified":true} after the run has expired and a stopped device and remaining stock have been physically checked.


## Arduino endpoints

### GET /api/device/commands

Polled approximately every 5 seconds. Example output:

~~~json
{
  "serverTime": "2026-12-23T05:55:00.000Z",
  "deviceId": "dispenser-001",
  "pollIntervalSeconds": 5,
  "telemetryIntervalSeconds": 300,
  "configurations": [
    {"compartment":1,"pillId":"676000000000000000000001","pillName":"Test tablet","active":true,"configurationVersion":1}
  ],
  "cancellations": [],
  "commands": [
    {
      "commandId":"676000000000000000000002",
      "pillId":"676000000000000000000001",
      "pillName":"Test tablet",
      "compartment":1,
      "configurationVersion":1,
      "pillsToDispense":2,
      "executionTime":"2026-12-23T06:00:00.000Z",
      "expirationTime":"2026-12-23T06:30:00.000Z"
    }
  ]
}
~~~

Sample IDs are illustrative. Configurations include unacknowledged versions; cancellations include commandId and reason. Persist each command ID and its state before acknowledging or operating motors. Duplicates must never start again. Polling is NOT authorization to automatically operate a motor. Physical button is required inside the window. Only a valid synchronized clock and matching local configuration permit start.

### POST /api/device/configuration/ack

~~~json
{"compartment":1,"configurationVersion":1,"pillId":"676000000000000000000001","active":true,"status":"success"}
~~~

For inactive, pillId=null, active=false. Status success/failed, optional reason. Persist configuration before sending success. Version mismatch returns 409; poll again.

### POST /api/device/telemetry

~~~json
{"temperature":24,"humidity":45,"fanOn":false,"status":"idle","clockSynchronized":true,"timestamp":"2026-12-23T06:00:00.000Z"}
~~~

Every 300 seconds by default, plus status changes. status idle/ready/dispensing/error. Temperature/humidity can be null when readings invalid. fanOn means commanded state. Server receipt controls online status, not proof of working hardware. Clock invalid means no dose start. telemetryReceivedAt indicates telemetry freshness.

### POST /api/device/acknowledgements

~~~json
{"commandId":"676000000000000000000002","status":"accepted","timestamp":"2026-12-23T05:55:03.000Z"}
~~~

Allowed status:
- accepted: stored and validated locally
- rejected: could not accept; optional reason
- started: local physical button activated within window, send before result
- expired: window ended with no start; timestamp at/after expiration
- cancelled: cancellation was received and device confirms no physical start

On a physical press, send started and require a fresh accepted response with state started before moving the motor. An old command, a rejected request, a duplicate or a timeout never authorizes movement. Process commands sharing groupId in ascending compartment order. Check permission for each and finish one before starting the next. Poll also includes motorTimeoutMs, pillGapMs and finalMonitorMs for the next firmware revision. If a matching accepted command reports a result without a recorded start, it is stored as unverified for review. Save and retransmit original events in order when offline; an absent response is not proof of success. ACK does not decrement stock.

### POST /api/device/results

~~~json
{
  "commandId":"676000000000000000000002",
  "pillId":"676000000000000000000001",
  "compartment":1,
  "configurationVersion":1,
  "detected":2,
  "status":"success",
  "timestamp":"2026-12-23T06:00:25.000Z"
}
~~~

Status success (detected=requested), partial (positive below requested), failed (0 confirmed), overdispensed (above requested), unverified (ambiguous count or sensor fault). Optional reason. After a network failure retry the exact original body including timestamp. Duplicate results are idempotent; conflicting second results are rejected. An unverified count is not treated as definite stock consumption. No automatic retry/extra medication after an imperfect result.

### POST /api/device/errors

~~~json
{"eventId":"unique-device-event-id","code":"IR_SENSOR_FAILURE","description":"Sensor signal not detected","timestamp":"2026-12-23T06:00:00.000Z","compartment":1}
~~~

compartment optional. Unique eventId enables deduplication. Report only errors the hardware can detect. No claim of motor rotation or ingestion without corresponding feedback.

### POST /api/device/startup

~~~json
{
  "bootId":"unique-boot-or-reconnection-id",
  "pendingCommandIds":[],
  "status":"idle",
  "configurationVersions":[{"compartment":1,"version":1}]
}
~~~

Returns serverTime, current configurations, unresolved command list (reconcile), polling interval. Reconcile journal locally, resend buffered events/results through their own endpoints in original order. Stop and seek manual verification if a prior dispensing operation was interrupted. Server unresolved list is informational, never an instruction to rerun motors.

## PWA integration

Register frontend service worker, request permission from a user action, GET /api/push/public-key, and POST /api/push/subscriptions with {"endpoint":"https://...","keys":{"p256dh":"...","auth":"..."}}. DELETE uses endpoint only. Subscription endpoint allowlist covers common browser push providers; add other providers explicitly after review. Service worker push payload title, body, tag, url. Use tag for deduplication and click to open dashboard. On iOS supported web apps require home screen installation and permission. Generic lock-screen message avoids medication details. Push provider acceptance does not prove receipt. Notification list available even without permission or VAPID keys.
