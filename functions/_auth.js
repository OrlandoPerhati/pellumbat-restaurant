// Admin sessions, password checks and attempt limits. The underscore prefix keeps this file out of the route table.
//
// Sessions live in an HttpOnly cookie: page scripts can't read it, it survives a page refresh, and
// SameSite=Strict means other websites can't make the browser send it. The database only stores a
// SHA-256 hash of each token, so a leaked backup can't be used to log in.

import { errorResponse } from "./_shared.js";

export const SESSION_COOKIE = "pp_admin";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;

// --- Hashing and comparison -------------------------------------------------------

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Compares two secrets in constant time: both are hashed to the same length first, then every
// byte is compared, so the response time doesn't reveal how much of a guess was right.
export async function safeEqual(a, b) {
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(a))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(b))),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let difference = 0;
  for (let index = 0; index < bytesA.length; index += 1) {
    difference |= bytesA[index] ^ bytesB[index];
  }
  return difference === 0;
}

function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// --- Cookies ----------------------------------------------------------------------

export function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

export function sessionCookie(request, token, maxAgeSeconds) {
  // Browsers only accept Secure cookies over HTTPS; plain-http local development gets one without the flag.
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

// --- Sessions ---------------------------------------------------------------------

export async function createSession(env) {
  const token = randomToken();
  const now = Date.now();
  await env.DB.batch([
    // Housekeeping on every login: drop expired sessions and stale attempt counters.
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("DELETE FROM rate_limits WHERE locked_until <= ? AND first_attempt_at <= ?").bind(
      now,
      now - 24 * 60 * 60 * 1000,
    ),
    env.DB.prepare("INSERT INTO sessions (id, expires_at) VALUES (?, ?)").bind(
      await sha256Hex(token),
      now + SESSION_TTL_SECONDS * 1000,
    ),
  ]);
  return token;
}

export async function destroySession(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256Hex(token)).run();
}

export async function isAdmin(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return false;
  const row = await env.DB.prepare("SELECT id FROM sessions WHERE id = ? AND expires_at > ?")
    .bind(await sha256Hex(token), Date.now())
    .first();
  return Boolean(row);
}

// Returns an error response when the request must not continue, or null when it's a logged-in admin.
export async function requireAdmin(request, env) {
  if (!["GET", "HEAD"].includes(request.method)) {
    // Belt and braces next to SameSite=Strict: changes must come from this site's own pages.
    const origin = request.headers.get("Origin");
    if (origin && origin !== new URL(request.url).origin) {
      return errorResponse(403, "forbidden_origin", "Cross-site request blocked.");
    }
  }
  if (await isAdmin(request, env)) return null;
  return errorResponse(401, "admin_required", "Admin login required.");
}

// --- Attempt limits ---------------------------------------------------------------
// Each limit allows `max` attempts inside `windowMs`; reaching it locks the key for `lockoutMs`.

const MINUTE = 60 * 1000;

export const RATE_LIMITS = {
  login: { max: 5, windowMs: 15 * MINUTE, lockoutMs: 15 * MINUTE },
  cancel: { max: 10, windowMs: 15 * MINUTE, lockoutMs: 30 * MINUTE },
  cancelEmail: { max: 10, windowMs: 60 * MINUTE, lockoutMs: 60 * MINUTE },
  booking: { max: 8, windowMs: 60 * MINUTE, lockoutMs: 60 * MINUTE },
};

export async function checkRateLimit(env, key) {
  const row = await env.DB.prepare("SELECT locked_until FROM rate_limits WHERE key = ?").bind(key).first();
  const now = Date.now();
  if (row && row.locked_until > now) {
    return { allowed: false, retryAfterSeconds: Math.ceil((row.locked_until - now) / 1000) };
  }
  return { allowed: true };
}

// Counts one attempt in a single statement: a new window starts when the old one has expired,
// and the key is locked as soon as the count reaches the limit.
export async function recordAttempt(env, key, { max, windowMs, lockoutMs }) {
  await env.DB.prepare(
    `INSERT INTO rate_limits (key, attempts, first_attempt_at, locked_until)
     VALUES (?1, 1, ?2, CASE WHEN 1 >= ?3 THEN ?2 + ?5 ELSE 0 END)
     ON CONFLICT(key) DO UPDATE SET
       attempts = CASE WHEN ?2 - first_attempt_at > ?4 THEN 1 ELSE attempts + 1 END,
       first_attempt_at = CASE WHEN ?2 - first_attempt_at > ?4 THEN ?2 ELSE first_attempt_at END,
       locked_until = CASE
         WHEN (CASE WHEN ?2 - first_attempt_at > ?4 THEN 1 ELSE attempts + 1 END) >= ?3 THEN ?2 + ?5
         ELSE 0
       END`,
  )
    .bind(key, Date.now(), max, windowMs, lockoutMs)
    .run();
}

export async function clearRateLimit(env, key) {
  await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run();
}

export function rateLimitedResponse(retryAfterSeconds, message) {
  return errorResponse(429, "rate_limited", message, { "Retry-After": String(retryAfterSeconds) });
}
