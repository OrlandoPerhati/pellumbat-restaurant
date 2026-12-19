import { requireAdmin } from "../../../_auth.js";
import { sendStatusEmail } from "../../../_email.js";
import {
  RESERVATION_STATUSES,
  cleanString,
  errorResponse,
  jsonResponse,
  readJsonBody,
  rowToReservation,
  runInBackground,
} from "../../../_shared.js";

// Body: { status: "Confirmed", notify: true }. With notify, moving a request to Confirmed or
// Canceled emails the guest in their own language.
export async function onRequestPatch(context) {
  const { request, env, params } = context;
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const input = await readJsonBody(request);
  const status = cleanString(input.status);
  if (!RESERVATION_STATUSES.includes(status)) {
    return errorResponse(400, "invalid_status", "Invalid reservation status.");
  }

  const row = await env.DB.prepare("SELECT * FROM reservations WHERE id = ?").bind(params.id).first();
  if (!row) return errorResponse(404, "not_found", "Reservation not found.");

  const now = new Date().toISOString();
  const canceling = status === "Canceled" && row.status !== "Canceled";
  const canceledAt = canceling ? now : row.canceled_at;
  const canceledBy = canceling ? "venue" : row.canceled_by;

  await env.DB.prepare(
    "UPDATE reservations SET status = ?, updated_at = ?, canceled_at = ?, canceled_by = ? WHERE id = ?",
  )
    .bind(status, now, canceledAt, canceledBy, params.id)
    .run();

  const reservation = rowToReservation({
    ...row,
    status,
    updated_at: now,
    canceled_at: canceledAt,
    canceled_by: canceledBy,
  });

  const shouldNotify =
    Boolean(input.notify) && status !== row.status && (status === "Confirmed" || status === "Canceled");
  if (shouldNotify) {
    await runInBackground(context, sendStatusEmail(reservation, env));
  }

  return jsonResponse({ reservation, notified: shouldNotify && Boolean(env.RESEND_API_KEY) });
}
