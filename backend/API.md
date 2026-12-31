# Scheduled bench protocol v1

The browser uses the existing /api/auth/session cookie. Mutations check the configured origin. /api/dashboard includes settings.benchProtocol=1 and tests with compartment, status, due and expires. POST /api/medications and PUT /api/medications/:id accept name, remaining, dose, times, frequency, compartment and optional windowMinutes. Send bench=true and replaceId equal to the displayed target ID when replacing a different record. DELETE /api/medications/:id cancels pending work. POST /api/commands/:id/stock accepts remaining and expected (current remaining) on unresolved bench notifications. Corrections apply to the same active version only.

Device requests use HTTPS JSON with X-Device-Id and an Authorization Bearer credential. The device never accepts a remote start. Both endpoints below are POST.

- /api/device/bench/sync accepts versions (three integers), received (cached command IDs), optional climate with the existing telemetry format. Response contains protocol=1, device, clock (UTC seconds), slots (three version/stock pairs), jobs (arrays of ID, compartment 1–3, version, due UTC seconds, exclusive expiry UTC seconds, scheduled quantity). Each successful response replaces the complete local schedule. Only eligible dummy jobs are included.
- /api/device/bench/result accepts id, attempts (planned rotations after stock cap), detected (IR events), interrupted (boolean), start (UTC seconds of the physical click). One result per command. A repeated report cannot debit stock twice. The server accepts late reports and keeps the replacement stock separate.

Earlier /api/device/commands and /acknowledgements belong to the legacy workflow. They do not operate the new sketch. The frontend keeps the existing notification and web push endpoints.
