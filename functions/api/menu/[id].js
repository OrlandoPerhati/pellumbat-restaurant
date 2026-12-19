import { requireAdmin } from "../../_auth.js";
import { errorResponse, jsonResponse, readJsonBody, rowToMenuItem, validateMenuItem } from "../../_shared.js";

async function findById(env, id) {
  return env.DB.prepare(
    "SELECT id, category, subcategory, name, description, price, tags, available, position FROM menu_items WHERE id = ?",
  )
    .bind(id)
    .first();
}

export async function onRequestPatch({ request, env, params }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const existing = await findById(env, params.id);
  if (!existing) return errorResponse(404, "not_found", "Menu item not found.");

  // Only the fields that were sent change; everything else keeps its current value.
  const merged = { ...rowToMenuItem(existing), ...(await readJsonBody(request)) };
  const { item, error, code } = validateMenuItem(merged, existing.id);
  if (error) return errorResponse(400, code, error);

  await env.DB.prepare(
    "UPDATE menu_items SET category = ?, subcategory = ?, name = ?, description = ?, price = ?, tags = ?, available = ? WHERE id = ?",
  )
    .bind(item.category, item.subcategory, item.name, item.description, item.price, item.tags, item.available ? 1 : 0, item.id)
    .run();

  return jsonResponse({ item: { ...item, position: Number(existing.position) || 0 } });
}

export async function onRequestDelete({ request, env, params }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const existing = await findById(env, params.id);
  if (!existing) return errorResponse(404, "not_found", "Menu item not found.");

  await env.DB.prepare("DELETE FROM menu_items WHERE id = ?").bind(params.id).run();
  return jsonResponse({ item: rowToMenuItem(existing) });
}
