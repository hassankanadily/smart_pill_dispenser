# Smart Pill Dispenser — Backend

Node.js + Express, MongoDB + Mongoose, HTTP/JSON device protocol, durable scheduling and Web Push. Single-user/single-device backend for the three-compartment dashboard. No Arduino firmware, React frontend or remote dispensing endpoint is included. The local simulator represents the physical button.

**Important:** Development software, not a validated medical device. Test with inert sample pills. The 30-minute window and other thresholds are development settings, not medication instructions. Real dispensing requires independently validated firmware, sensor/count accuracy, clock handling, safe restart and missed-dose procedures. An IR event does not prove ingestion. Push notifications are not guaranteed critical alarms. No automatic catch-up or replacement dose is issued after partial or uncertain results.

## 1. Setup (VS Code / Windows PowerShell)

1. Extract the ZIP. Copy the contents of the extracted pill-dispenser-backend folder into your empty backend folder; keep the frontend separate.
2. Open that directory in VS Code. Node.js 22+ is required.
3. Install exact dependencies and create your local environment:

~~~powershell
npm ci
Copy-Item .env.example .env
~~~

4. Open .env. Set MONGODB_URI, ADMIN_USERNAME, ADMIN_PASSWORD, JWT_SECRET and DEVICE_API_KEY. Generate two different random secrets:

~~~powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex')); console.log(require('crypto').randomBytes(32).toString('hex'))"
~~~

Paste the first into JWT_SECRET and the second into DEVICE_API_KEY. Set a strong unique password. Never commit .env or share secrets.

5. Use MongoDB Atlas (replica set) or a local replica set. This is required because dispensing history and stock updates commit in a transaction. A standalone MongoDB instance won't work; the server refuses to start. For Atlas, include database name pill_dispenser in the URI, grant a database user access to that database, and configure the network access list appropriately. URL-encode special characters in MongoDB credentials. Do not expose MongoDB publicly.
6. Start:

~~~powershell
npm run dev
~~~

Visit http://127.0.0.1:5000/health. A working database connection gives {"ok":true}. The backend initializes one device and three empty compartments; initial device status is offline.

### Configure Web Push (optional for first test)

~~~powershell
npm run vapid
~~~

Copy both generated keys into .env, set VAPID_SUBJECT to your valid contact mailto: URL, and restart. Notification history and triggers work even without keys; push delivery requires a subscribed frontend. The React PWA/service worker will be implemented in the frontend phase. Keep VAPID_PRIVATE_KEY server-side.

## 2. Test the backend

- POST /api/auth/login via Postman with the configured username/password. Copy returned token and set Bearer Token authentication.
- POST /api/medications using the example in API.md. Choose a test time 2–4 minutes in the future.
- In another terminal in the same backend directory, run npm run simulate.
- Observe configuration acknowledgements, telemetry and command receipt. At the due time, type press in the simulator terminal (physical button simulation).
- GET /api/dashboard and GET /api/commands. A successful confirmed count updates remaining stock once.
- Type partial 1 on a later eligible dose requesting at least two pills, or fail to simulate zero detections. Type temp 45 to send a temperature reading, error to report a simulated hardware fault, status to inspect state, quit to exit.
- Simulator defaults to a 20-second delay between simulated pill detections. Change SIMULATOR_PILL_DELAY_MS for local tests only.
- .simulator-state.json stores the local command/outbox journal. Keep it across restarts and don't run two simulators using the same ID. Do not delete it while commands remain outstanding. A restart mid-dispense leaves an interrupted command for manual verification; never repeat the sequence blindly. Simulator requires network and a valid synchronized clock before starting a new simulated dose.

## 3. Scheduling and safety behavior

- All stored timestamps are UTC instants. Daily schedules use TIME_ZONE (Africa/Cairo by default).
- Backend generates a command approximately five minutes before a dose; scheduler checks every five seconds. The hardware must wait for a local physical button press within [executionTime, expirationTime). Multiple eligible medication doses can be processed sequentially, subject to each window still being valid.
- Default test window is 30 minutes; each medication can override it. Windows for one medication cannot overlap. Missing DST local time is blocked; a repeated hour represents only one occurrence.
- Backend retains 48-hour lookback for recent uncreated occurrences after downtime and records expired occurrences without dispensing. No new commands while previous dose or stock count for a compartment is unresolved.
- A command offered to the device without an outcome at expiration is uncertain, not definitely missed. Confirmed expired/not-started events and unoffered expired commands are missed.
- Editing/deleting an active medication with pending offered commands requests cancellation and returns 409 until the device confirms or the dose resolves. Retry the edit after confirmation. Configuration version is persistent and increments per compartment; firmware must check version before start. No remote dispense button.
- Partial, failed, excess or unverified counts require physical stock reconciliation. Confirmed counts update remaining stock exactly once; unverified count or count exceeding recorded stock is logged without silently adjusting estimated stock. No automated replacement doses.
- For an expired uncertain command, manual reconciliation requires an online idle device, explicit physical verification of no ongoing operation, and a physically counted remaining stock value. Outcome is still unverified. The stored device configuration version advances.
- If internet is unavailable, future commands not received by the device cannot run. Real use requires an independently reviewed offline contingency and user-facing local alarms. Notification delivery is best effort.
- Optional MAX_TEMPERATURE_C is a device-wide configured alert limit; no threshold is set automatically. Confirm storage requirements for all stored medications. No fan control commands are sent by this backend.

## 4. Source structure

- server.js — startup and background workers
- app.js — Express app, CORS and rate limiting
- config/ — validated environment, MongoDB connection and transactions
- models/index.js — collections and indexes
- controllers/ — dashboard and device request handlers
- routes/index.js — REST routing
- middleware/http.js — JWT/device authentication, error responses
- services/domain.js — pure scheduling and result validations
- services/device-state.js — medication/configuration administration
- services/scheduler.js — command lifecycle and expiration
- services/notifications.js — notification history and Web Push outbox
- services/validation.js — request JSON validation
- scripts/ — local simulator and VAPID key generation
- tests/ — unit, HTTP and optional MongoDB integration tests
- API.md — endpoint reference and JSON payloads

## 5. Deploy later

Local development binds 127.0.0.1 and uses HTTP. For a real Arduino and PWA, deploy behind a properly configured HTTPS reverse proxy/hosting service with a valid TLS certificate. Change HOST when needed and restrict FRONTEND_ORIGIN to the exact trusted frontend origin. Device API key must be stored ONLY on backend and Arduino, never in React. Review frontend token storage, permitted origins, rate limits behind the proxy, credentials, operational monitoring and device authorization before production exposure. Use one scheduler process initially.

## 6. Tests

~~~powershell
npm test
~~~

Unit tests cover window boundaries, Cairo schedule times, DST, result consistency and payloads. HTTP tests cover endpoints, auth, request validation and absence of remote dispense.

Run the real transaction-level integration suite against a disposable replica set database:

~~~powershell
$env:TEST_MONGODB_URI="mongodb://127.0.0.1:27017/pill_test_local?replicaSet=rs0"
npm run test:integration
~~~

The suite drops that test database before and after; names must begin with pill_test_. Never use a real database URI. The environment in which the backend was generated could not start MongoDB, so integration testing remains to be run on your machine or a disposable Atlas database. Live Web Push and hardware operation have also not been tested.
