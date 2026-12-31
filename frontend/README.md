# Dummy-test dashboard

Use Node 24. Install with npm ci. Run npm test and npm run test:ui. For local development run npm run dev with the backend connected via the Vite proxy. For browser tests use npm run test:e2e with Playwright Chromium installed or CHROMIUM_PATH pointing to Chrome. Build with npm run build on Vercel, publishing dist. Keep the existing /api proxy in vercel.json.

This UI creates dummy assignments. The updated backend is required. Existing records marked Previous setup only join the test queue if explicitly re-saved. Adding to an occupied slot automatically replaces the indicated assignment. Wait until motion ends and the device synchronizes before changing contents. The bell contains alerts and a field for correcting remaining test stock. No credentials belong in the frontend.
