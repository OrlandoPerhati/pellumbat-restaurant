import { requireAdmin } from "../../_auth.js";
import { errorResponse, jsonResponse, readJsonBody, rowToReservation, validateReservation } from "../../_shared.js";

async function findById(env, id) {
  return env.DB.prepare("SELECT * FROM reservations WHERE id = ?").bind(id).first();
}

// Admin edit: change the date, time, party size, contact details, notes or event type.
// The kind (table / event) stays as it was. Admins may set any valid date and are not
// limited by the slot capacity: they are the ones who know whether an extra table fits.
export async function onRequestPatch({ request, env, params }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const row = await findById(env, params.id);
  if (!row) return errorResponse(404, "not_found", "Reservation not found.");

  const current = rowToReservation(row);
  const input = await readJsonBody(request);
  const merged = { ...current, ...input, kind: current.kind };
  if (current.kind === "event") {
    merged.guests = input.guests ?? input.partySize ?? current.partySize;
  } else {
    merged.party = input.party ?? (input.partySize !== undefined ? String(input.partySize) : current.party);
  }

  const { reservation, error, code } = validateReservation(merged, { admin: true });
  if (error) return errorResponse(400, code, error);

  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE reservations
     SET name = ?, email = ?, phone = ?, date = ?, time = ?, party = ?, party_size = ?, notes = ?,
         event_type = ?, language = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      reservation.name,
      reservation.email,
      reservation.phone,
      reservation.date,
      reservation.time,
      reservation.party,
      reservation.partySize,
      reservation.notes,
      reservation.eventType,
      reservation.language,
      now,
      row.id,
    )
    .run();

  return jsonResponse({ reservation: rowToReservation(await findById(env, row.id)) });
}

export async function onRequestDelete({ request, env, params }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const row = await findById(env, params.id);
  if (!row) return errorResponse(404, "not_found", "Reservation not found.");

  await env.DB.prepare("DELETE FROM reservations WHERE id = ?").bind(params.id).run();
  return jsonResponse({ reservation: rowToReservation(row) });
}
