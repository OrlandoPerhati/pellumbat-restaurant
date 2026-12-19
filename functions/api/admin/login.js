import {
  RATE_LIMITS,
  SESSION_TTL_SECONDS,
  checkRateLimit,
  clearRateLimit,
  createSession,
  rateLimitedResponse,
  recordAttempt,
  safeEqual,
  sessionCookie,
} from "../../_auth.js";
import { cleanString, errorResponse, getClientIp, jsonResponse, readJsonBody } from "../../_shared.js";

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD) {
    return errorResponse(500, "not_configured", "Admin password is not configured.");
  }

  const key = `login:${getClientIp(request) || "unknown"}`;
  const limit = await checkRateLimit(env, key);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    return rateLimitedResponse(limit.retryAfterSeconds, `Too many failed attempts. Try again in ${minutes} minute(s).`);
  }

  const input = await readJsonBody(request);
  if (!(await safeEqual(cleanString(input.password), env.ADMIN_PASSWORD))) {
    await recordAttempt(env, key, RATE_LIMITS.login);
    return errorResponse(401, "wrong_password", "Incorrect admin password.");
  }

  await clearRateLimit(env, key);
  const token = await createSession(env);
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": sessionCookie(request, token, SESSION_TTL_SECONDS) });
}
