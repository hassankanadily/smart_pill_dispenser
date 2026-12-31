# Dummy-test backend

Node 24, Express, MongoDB Atlas or a local replica set. Keep your existing private .env. For a fresh install, copy .env.example to .env and supply unique credentials, database URI, trusted frontend origin and optional VAPID values. Use npm ci, npm test and npm start. Set HOST=0.0.0.0 on Render.

The updated UI explicitly flags dummy schedules. The MKR receives only these via the bench routes. The older device protocol remains separate. Never run two controllers against one device ID. Keep the 90-day browser session, existing same-origin proxy and device API key.

The scheduler prepares dummy jobs five minutes ahead. Equal times in one assignment merge. Distinct times shorten the previous window as needed, including across midnight. A server edit cannot stop a locally running motor or recall an offline copy. A user correction never issues a motor command.

The optional integration suite drops its test database. Use an isolated local replica set and a disposable TEST_MONGODB_URI ending in /pill_test_local?replicaSet=bench before running npm run test:integration. Do not point it at a live database. The legacy simulator only targets the older protocol.
