import { isAdmin, requireAdmin } from "../../_auth.js";
import { errorResponse, jsonResponse, readJsonBody, rowToMenuItem, validateMenuItem } from "../../_shared.js";

const MENU_COLUMNS = "id, category, subcategory, name, description, price, tags, available, position";

export async function onRequestGet({ request, env }) {
  // Guests only see items that are switched on; a logged-in admin sees everything.
  const admin = await isAdmin(request, env);
  const { results } = await env.DB.prepare(
    `SELECT ${MENU_COLUMNS} FROM menu_items ${admin ? "" : "WHERE available = 1"} ORDER BY position ASC, rowid ASC`,
  ).all();
  return jsonResponse({ menu: (results || []).map(rowToMenuItem) });
}

export async function onRequestPost({ request, env }) {
  const denied = await requireAdmin(request, env);
  if (denied) return denied;

  const { item, error, code } = validateMenuItem(await readJsonBody(request));
  if (error) return errorResponse(400, code, error);

  // Ids come from the name ("Kafe Latte" -> "kafe-latte"); add a short suffix if that id is taken.
  let candidateId = item.id;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const conflict = await env.DB.prepare("SELECT id FROM menu_items WHERE id = ?").bind(candidateId).first();
    if (!conflict) break;
    candidateId = `${item.id}-${crypto.randomUUID().slice(0, 4)}`;
  }
  item.id = candidateId;

  const maxRow = await env.DB.prepare("SELECT COALESCE(MAX(position), 0) AS max_position FROM menu_items").first();
  item.position = (Number(maxRow?.max_position) || 0) + 1;

  await env.DB.prepare(
    `INSERT INTO menu_items (${MENU_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      item.id,
      item.category,
      item.subcategory,
      item.name,
      item.description,
      item.price,
      item.tags,
      item.available ? 1 : 0,
      item.position,
    )
    .run();

  return jsonResponse({ item }, 201);
}
