import { RATE_LIMITS, checkRateLimit, rateLimitedResponse, recordAttempt } from "../../_auth.js";
import { sendCancellationNotice } from "../../_email.js";
import {
  LIMITS,
  cleanString,
  errorResponse,
  getClientIp,
  jsonResponse,
  normalizeCancellationCode,
  publicReservation,
  readJsonBody,
  rowToReservation,
  runInBackground,
} from "../../_shared.js";

// Public: a guest cancels with their email and cancellation code.
// Wrong guesses are limited per connection and per email address, so codes can't be brute-forced.
export async function onRequestPost(context) {
  const { request, env } = context;
  const input = await readJsonBody(request);
  const email = cleanString(input.email).toLowerCase();
  const cancellationCode = normalizeCancellationCode(input.cancellationCode);

  if (!email || !cancellationCode) {
    return errorResponse(400, "missing_fields", "Email and cancellation code are required.");
  }
  if (email.length > LIMITS.email || cancellationCode.length > 16) {
    return errorResponse(400, "too_long", "One of the fields is too long.");
  }

  const ipKey = `cancel:${getClientIp(request) || "unknown"}`;
  const emailKey = `cancel-email:${email}`;
  for (const key of [ipKey, emailKey]) {
    const limit = await checkRateLimit(env, key);
    if (!limit.allowed) {
      return rateLimitedResponse(
        limit.retryAfterSeconds,
        "Too many attempts. Please try again later, or call or message us on WhatsApp.",
      );
    }
  }

  const row = await env.DB.prepare(
    "SELECT * FROM reservations WHERE LOWER(email) = ? AND UPPER(cancellation_code) = ?",
  )
    .bind(email, cancellationCode)
    .first();

  if (!row) {
    await recordAttempt(env, ipKey, RATE_LIMITS.cancel);
    await recordAttempt(env, emailKey, RATE_LIMITS.cancelEmail);
    return errorResponse(404, "not_found", "No reservation matched that email and cancellation code.");
  }

  if (row.status === "Canceled") {
    return jsonResponse({ reservation: publicReservation(rowToReservation(row)) });
  }
  if (row.status === "Completed") {
    return errorResponse(409, "cannot_cancel", "This reservation has already taken place.");
  }

  const now = new Date().toISOString();
  await env.DB.prepare(
    "UPDATE reservations SET status = 'Canceled', canceled_by = 'customer', canceled_at = ?, updated_at = ? WHERE id = ?",
  )
    .bind(now, now, row.id)
    .run();

  const reservation = rowToReservation({
    ...row,
    status: "Canceled",
    canceled_by: "customer",
    canceled_at: now,
    updated_at: now,
  });
  await runInBackground(context, sendCancellationNotice(reservation, env, { origin: new URL(request.url).origin }));

  return jsonResponse({ reservation: publicReservation(reservation) });
}
