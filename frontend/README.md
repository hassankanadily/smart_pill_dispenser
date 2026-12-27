# Smart Pill Dispenser — React frontend

Mobile-first React + Vite dashboard using the chosen light-blue design. It connects to the existing Node.js / Express backend; MongoDB Atlas and Arduino communication stay on the backend. No sample data or credentials are embedded in the application.

## Local setup (Windows / PowerShell)

Use Node.js 22.12+ (or Node 24 LTS). Extract this ZIP and copy the files into your frontend directory, separate from your backend directory:

```text
Project/
  backend/
    server.js
    .env
    package.json
    ...
  frontend/
    package.json
    package-lock.json
    src/
    public/
    vite.config.js
    ...
```

1. Keep the backend running in its own terminal (`npm run dev` from the backend folder). Verify http://127.0.0.1:5000/health returns OK.
2. Open a second terminal in your frontend folder and run:

```powershell
npm ci
npm run dev
```

3. Open http://localhost:5173.
4. Sign in using ADMIN_USERNAME and ADMIN_PASSWORD from your backend .env. Do not copy the backend .env into the frontend.

No frontend environment file is necessary if the backend runs on port 5000. Vite proxies /api to http://127.0.0.1:5000. To change the URL, copy .env.example to .env and edit VITE_DEV_PROXY_TARGET. Never put the database URI, JWT secret, Arduino device API key, admin password or private VAPID key in VITE_ variables.

## Screens and behavior

- Login: a 90-day, server-revocable browser session in an HttpOnly, SameSite=Strict cookie (Secure on HTTPS). Reopening the app restores the session via the backend. Sign out revokes the session; expiry and password changes invalidate it.
- Homepage: live temperature, humidity, device connection/operation status, next scheduled dose, notification badge, three compartments, compact dispensing history, and add/edit navigation. It polls the backend every five seconds while visible. Empty compartments are selectable. Offline/stale readings are clearly identified. The frontend uses the backend-configured time zone.
- Add/Edit: name, initial or remaining quantity, number of doses per day, pills per dose, a time per dose, compartment, optional dispensing window, refills without a checkbox, and Yes/Cancel deletion.
- Notifications: reminder history and hardware/stock/expiration alerts from the backend, receipt questions for incomplete results, mark-read actions, and browser push subscription controls.
- Uncertain dispensing history supports manual physical verification, not a replacement-dose button. There is deliberately no remote dispense command; the real physical button belongs to the Arduino firmware.

The default dispensing-window value comes from the backend. It is a configurable testing parameter, not guidance for taking any particular medication.

## Enable phone/browser notifications

Notification history works immediately, even with no VAPID keys.

1. Open the **backend** terminal and run `npm run vapid`.
2. Paste the resulting public and private keys into VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in backend/.env and set VAPID_SUBJECT to a valid contact mailto: address.
3. Restart the backend.
4. Sign in, open the bell on the homepage, click **Enable push notifications**, and grant permission.

The service worker receives Web Push in supported browsers. Production mobile use requires HTTPS, browser/device permission, and a deployed backend; localhost works for desktop development. iPhone users need to add the website to their Home Screen, then grant permission. Install from the browser menu or the in-app install button when supported. Actual push delivery is best effort, not a guaranteed medical alarm. The production service worker caches only the static app shell, not API responses or credentials. On shared devices disable push before signing out if you do not want further notifications.

## Test without the physical dispenser

Use only synthetic test medication and a separate test database; never mix the simulator with the real dispenser or production records. With the backend and frontend running, from a third backend terminal:

```powershell
npm run simulate
```

Add a test medication scheduled a few minutes ahead, wait for configuration acknowledgment and scheduled time, then type `press` into the simulator terminal. It simulates the physical button and IR counts. The frontend should update after polling. The simulator also supports `partial N`, `fail`, `temp N`, `error`, `status`, and `quit`. See the backend README for the safe simulator procedure.

## Build and tests

```powershell
npm test
npm run test:ui
npm run build
```

- Unit tests check schedules, payloads, validation and timezone handling.
- The UI test runs the compiled React bundle inside a simulated DOM with a mocked API, covering sign-in, adding/editing/deleting, dynamic fields, notifications, and backend failure.
- Full browser tests (mock API) are optional:

```powershell
npx playwright install chromium
npm run test:e2e
```

- `npm run preview` serves the production build on port 5173 (stop the dev server first).
- Production hosting serves dist/ over HTTPS and proxies /api to Express using vercel.json. Remove the old VITE_API_BASE_URL setting; browser API requests are same-origin. Set FRONTEND_ORIGIN on the backend to the exact public Vercel origin. The Vercel rewrite contains the public Render URL; change it if the backend domain changes. Do not expose the database or device secrets in frontend assets. Service workers use the root URL; deploying to a subpath would require configuration changes.

## Verification and limitations

This project was built against the backend API.md and endpoint source. The production build, six unit checks, the simulated-DOM UI flow, and both Chromium mobile browser tests (mock API) passed. Real MongoDB/Express integration with your instance, real Web Push delivery, Arduino hardware, sensor detection, and actual dispensing safety have not been validated here. Confirm those integrations using test hardware and inert test pills before real-world use. There is no evidence that an IR detection confirms ingestion. Never issue an automatic replacement dose when an outcome is uncertain.
