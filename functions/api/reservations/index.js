import { RATE_LIMITS, checkRateLimit, rateLimitedResponse, recordAttempt, requireAdmin } from "../../_auth.js";
import { sendReservationEmails } from "../../_email.js";
import {
  cleanString,
  errorResponse,
  getClientIp,
  insertReservation,
  isValidIsoDate,
  jsonResponse,
  publicReservation,
  readJsonBody,
  rowToReservation,
  runInBackground,
  validateReservation,
  verifyTurnstileToken,
} from "../../_shared.js";

// Admin list. Optional filters: ?from=YYYY-MM-DD&to=YYYY-MM-DD&kind=table|event
export async function onRequestGet({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const url = new URL(request.url);
  const conditions = [];
  const binds = [];
  for (const [param, sql] of [
    ["from", "date >= ?"],
    ["to", "date <= ?"],
  ]) {
    const value = cleanString(url.searchParams.get(param));
    if (!value) continue;
    if (!isValidIsoDate(value)) return errorResponse(400, "invalid_date", `"${param}" must be a date (YYYY-MM-DD).`);
    conditions.push(sql);
    binds.push(value);
  }
  const kind = cleanString(url.searchParams.get("kind"));
  if (kind === "table" || kind === "event") {
    conditions.push("kind = ?");
    binds.push(kind);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const { results } = await env.DB.prepare(
    `SELECT * FROM reservations ${where} ORDER BY date ASC, time ASC, created_at ASC`,
  )
    .bind(...binds)
    .all();
  return jsonResponse({ reservations: (results || []).map(rowToReservation) });
}

// Public booking / event enquiry.
export async function onRequestPost(context) {
  const { request, env } = context;

  // Successful requests per connection are capped too, so nobody can use the form to flood the
  // team (or strangers' inboxes) with confirmation emails.
  const bookingKey = `book:${getClientIp(request) || "unknown"}`;
  const limit = await checkRateLimit(env, bookingKey);
  if (!limit.allowed) {
    return rateLimitedResponse(
      limit.retryAfterSeconds,
      "Too many requests from this connection. Please call or message us on WhatsApp.",
    );
  }

  const input = await readJsonBody(request);

  // Verify Turnstile before anything else: the cheapest way to drop bot traffic.
  const verification = await verifyTurnstile(input, request, env);
  if (verification) return verification;

  const { reservation, error, code } = validateReservation(input);
  if (error) return errorResponse(400, code, error);

  const saved = await insertReservation(env, reservation);
  if (!saved) return errorResponse(409, "slot_full", "That time is full. Please choose another time.");

  await recordAttempt(env, bookingKey, RATE_LIMITS.booking);

  let sameDayEvents = 0;
  if (reservation.kind === "event") {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM reservations WHERE kind = 'event' AND date = ? AND id <> ? AND status NOT IN ('Completed', 'Canceled')",
    )
      .bind(reservation.date, reservation.id)
      .first();
    sameDayEvents = Number(row?.total) || 0;
  }

  // Emails go out after the response, so a slow or failing email service never blocks the guest.
  await runInBackground(
    context,
    sendReservationEmails(reservation, env, { origin: new URL(request.url).origin, sameDayEvents }),
  );

  return jsonResponse({ reservation: publicReservation(reservation) }, 201);
}

async function verifyTurnstile(input, request, env) {
  const result = await verifyTurnstileToken(cleanString(input["cf-turnstile-response"]), request, env);
  if (result.misconfigured) {
    return errorResponse(
      503,
      "bookings_unavailable",
      "Online requests are temporarily unavailable. Please call or message us on WhatsApp.",
    );
  }
  if (!result.success) {
    return errorResponse(400, "verification_failed", "Verification failed. Please refresh the page and try again.");
  }
  return null;
}
