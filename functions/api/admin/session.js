import { isAdmin } from "../../_auth.js";
import { jsonResponse } from "../../_shared.js";

export async function onRequestGet({ request, env }) {
  return jsonResponse({ authenticated: await isAdmin(request, env) });
}
