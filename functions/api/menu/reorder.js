import { requireAdmin } from "../../_auth.js";
import { errorResponse, jsonResponse, readJsonBody } from "../../_shared.js";

// Saves a new menu order. Body: { ids: ["kafe", "makiato", ...] } in the order they should appear.
// Items missing from the list (for example one added meanwhile) keep their relative order after the listed ones.
export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const input = await readJsonBody(request);
  if (!Array.isArray(input.ids) || !input.ids.length) {
    return errorResponse(400, "invalid_order", "Send the item ids in their new order.");
  }

  const { results } = await env.DB.prepare("SELECT id FROM menu_items ORDER BY position ASC, rowid ASC").all();
  const existing = (results || []).map((row) => row.id);
  const known = new Set(existing);
  const requested = [...new Set(input.ids.map(String))].filter((id) => known.has(id));
  const listed = new Set(requested);
  const order = [...requested, ...existing.filter((id) => !listed.has(id))];

  // One batch = one transaction: either every position is updated or none is.
  await env.DB.batch(
    order.map((id, index) => env.DB.prepare("UPDATE menu_items SET position = ? WHERE id = ?").bind(index + 1, id)),
  );

  return jsonResponse({ ok: true, ids: order });
}
