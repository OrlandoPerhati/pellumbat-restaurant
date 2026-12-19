import { destroySession, sessionCookie } from "../../_auth.js";
import { jsonResponse } from "../../_shared.js";

export async function onRequestPost({ request, env }) {
  await destroySession(request, env);
  // Max-Age=0 tells the browser to delete the cookie straight away.
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, "", 0) });
}
