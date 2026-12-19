// Shared helpers used by every Pages Function. The underscore prefix keeps this file out of the route table.

// --- Business rules ------------------------------------------------------------

export const SLOT_TIMES = ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00"];
export const SLOT_CAPACITY = 18; // seats per half-hour table slot
export const TABLE_MAX_PARTY = SLOT_CAPACITY;
export const EVENT_MAX_GUESTS = 1000; // sanity limit for event enquiries; the main hall seats ~350
export const EVENT_TYPES = ["wedding", "engagement", "birthday", "anniversary", "private", "corporate", "other"];
export const RESERVATION_STATUSES = ["New", "Confirmed", "Waiting", "Completed", "Canceled"];
export const MENU_CATEGORIES = ["small", "mains", "drinks"];
export const VENUE_TIME_ZONE = "Europe/Tirane";
export const MAX_BOOKING_DAYS_AHEAD = 730;

// Maximum lengths for free-text fields. Keeps the database and the emails a sensible size.
export const LIMITS = {
  name: 100,
  email: 254,
  phone: 40,
  notes: 1000,
  menuName: 120,
  menuDescription: 500,
  menuPrice: 40,
  menuTags: 200,
  menuSubcategory: 60,
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s().-]+$/;

// --- HTTP ----------------------------------------------------------------------

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      // API answers contain bookings and session state: never let a browser or proxy cache them.
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}

// Every error carries a stable `code` so the website can show it in the guest's language,
// plus an English `error` message for logs and anything that doesn't know the code.
export function errorResponse(status, code, message, headers = {}) {
  return jsonResponse({ error: message, code }, status, headers);
}

export async function readJsonBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : {};
  } catch {
    return {};
  }
}

export function getClientIp(request) {
  // Cloudflare always sets CF-Connecting-IP for traffic going through its network.
  // X-Forwarded-For is a fallback for local development.
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    ""
  );
}

export function isLocalRequest(request) {
  const { hostname } = new URL(request.url);
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

// Runs a background task (emails) after the response is sent when the platform allows it.
export async function runInBackground(context, promise) {
  if (typeof context.waitUntil === "function") {
    context.waitUntil(promise);
  } else {
    await promise;
  }
}

// --- Strings and numbers --------------------------------------------------------

export function cleanString(value) {
  return String(value ?? "").trim();
}

// "Kafe Latte" -> "kafe-latte", "Birrë" -> "birre", "Çaj i ftohtë" -> "caj-i-ftohte".
export function slugify(value) {
  return cleanString(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function partyCount(value) {
  const match = cleanString(value).match(/\d+/);
  return match ? Number(match[0]) : 0;
}

export function activeReservation(reservation) {
  return !["Completed", "Canceled"].includes(reservation.status);
}

// --- Dates ------------------------------------------------------------------------

// Today's date (YYYY-MM-DD) and the minutes since midnight in Tirana, whatever timezone the server runs in.
export function venueNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: VENUE_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

// --- Cancellation codes -----------------------------------------------------------

// 32 characters without look-alikes (no 0/O, 1/I), so codes are easy to read out on the phone.
// 8 characters = about a trillion combinations; together with the attempt limits that makes guessing hopeless.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function createCancellationCode(length = 8) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  // 256 is a multiple of 32, so `% 32` picks every character with exactly the same probability.
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}

export function normalizeCancellationCode(value) {
  return cleanString(value).toUpperCase().replace(/[\s-]/g, "");
}

// --- Cloudflare Turnstile ---------------------------------------------------------
// The widget runs in the browser and produces a single-use token once the visitor passes the check.
// The token is verified here before a public form submission is trusted.

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstileToken(token, request, env) {
  if (!env.TURNSTILE_SECRET_KEY) {
    // Local development runs without the secret. Anywhere else a missing secret means the bot check
    // would silently switch off, so refuse instead of accepting unverified submissions.
    if (isLocalRequest(request)) return { success: true, skipped: true };
    console.error("TURNSTILE_SECRET_KEY is not set: refusing public form submissions until it is configured.");
    return { success: false, misconfigured: true };
  }
  if (!token) return { success: false };

  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET_KEY);
  body.append("response", token);
  const ip = getClientIp(request);
  if (ip) body.append("remoteip", ip);

  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body });
    const data = await response.json();
    return { success: Boolean(data.success) };
  } catch (error) {
    console.error("Turnstile verify failed:", error);
    return { success: false };
  }
}

// --- Row mapping --------------------------------------------------------------------

export function rowToMenuItem(row) {
  return {
    id: row.id,
    category: row.category,
    subcategory: row.subcategory || "",
    name: row.name,
    description: row.description || "",
    price: row.price,
    tags: row.tags || "",
    available: Boolean(row.available),
    position: Number(row.position) || 0,
  };
}

export function rowToReservation(row) {
  return {
    id: row.id,
    kind: row.kind === "event" ? "event" : "table",
    eventType: row.event_type || "",
    name: row.name,
    email: row.email,
    phone: row.phone || "",
    date: row.date,
    time: row.time || "",
    party: row.party,
    partySize: Number(row.party_size) || partyCount(row.party),
    notes: row.notes || "",
    language: row.language === "en" ? "en" : "sq",
    status: row.status,
    cancellationCode: row.cancellation_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at || undefined,
    canceledAt: row.canceled_at || undefined,
    canceledBy: row.canceled_by || undefined,
  };
}

// What a guest gets back from public endpoints: enough to show a confirmation, nothing more.
export function publicReservation(reservation) {
  return {
    id: reservation.id,
    kind: reservation.kind,
    eventType: reservation.eventType,
    date: reservation.date,
    time: reservation.time,
    partySize: reservation.partySize,
    status: reservation.status,
    cancellationCode: reservation.cancellationCode,
  };
}

// --- Validation -------------------------------------------------------------------

function fail(code, error) {
  return { code, error };
}

function normalizeTags(value) {
  return cleanString(value)
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .join(", ");
}

function toBoolean(value) {
  if (typeof value === "string") return !["", "0", "false", "off", "no"].includes(value.trim().toLowerCase());
  return Boolean(value);
}

export function validateMenuItem(input, existingId) {
  const item = {
    id: existingId || slugify(input.name) || crypto.randomUUID(),
    category: cleanString(input.category),
    subcategory: cleanString(input.subcategory),
    name: cleanString(input.name),
    description: cleanString(input.description),
    price: cleanString(input.price),
    tags: normalizeTags(input.tags),
    available: toBoolean(input.available),
  };

  if (!MENU_CATEGORIES.includes(item.category)) {
    return fail("invalid_category", "Choose a valid menu category.");
  }
  if (!item.name || !item.price) {
    return fail("missing_fields", "Name and price are required.");
  }
  if (
    item.name.length > LIMITS.menuName ||
    item.description.length > LIMITS.menuDescription ||
    item.price.length > LIMITS.menuPrice ||
    item.tags.length > LIMITS.menuTags ||
    item.subcategory.length > LIMITS.menuSubcategory
  ) {
    return fail("too_long", "One of the fields is too long.");
  }
  return { item };
}

function isValidPhone(phone) {
  const digits = phone.replace(/\D/g, "").length;
  return PHONE_PATTERN.test(phone) && digits >= 6 && digits <= 15;
}

// Validates a public booking request (or an admin edit when `admin` is true: admins may use past
// dates and dates far ahead, and are not stopped by the "time already passed" rule).
export function validateReservation(input, { admin = false, now = new Date() } = {}) {
  const kind = cleanString(input.kind) === "event" ? "event" : "table";
  const name = cleanString(input.name);
  const email = cleanString(input.email);
  const phone = cleanString(input.phone);
  const date = cleanString(input.date);
  const notes = cleanString(input.notes);
  const language = cleanString(input.language) === "en" ? "en" : "sq";

  if (!name || !email || !date) {
    return fail("missing_fields", "Name, email, and date are required.");
  }
  if (
    name.length > LIMITS.name ||
    email.length > LIMITS.email ||
    phone.length > LIMITS.phone ||
    notes.length > LIMITS.notes
  ) {
    return fail("too_long", "One of the fields is too long.");
  }
  if (!EMAIL_PATTERN.test(email)) {
    return fail("invalid_email", "Please enter a valid email address.");
  }
  if (phone && !isValidPhone(phone)) {
    return fail("invalid_phone", "Please enter a valid phone number.");
  }
  if (!isValidIsoDate(date)) {
    return fail("invalid_date", "Please choose a valid date.");
  }

  const today = venueNow(now);
  if (!admin && date < today.date) {
    return fail("date_in_past", "That date has already passed.");
  }
  if (!admin && date > addDays(today.date, MAX_BOOKING_DAYS_AHEAD)) {
    return fail("date_too_far", "Requests can be made up to two years ahead. Please contact us directly.");
  }

  let time = "";
  let party = "";
  let partySize = 0;
  let eventType = "";

  if (kind === "table") {
    time = cleanString(input.time);
    if (!SLOT_TIMES.includes(time)) {
      return fail("invalid_time", "Please choose one of the listed times.");
    }
    if (!admin && date === today.date && timeToMinutes(time) <= today.minutes) {
      return fail("time_passed", "That time has already passed today.");
    }
    party = cleanString(input.party);
    partySize = partyCount(party);
    if (partySize < 1 || partySize > TABLE_MAX_PARTY) {
      return fail("invalid_party", "Please select a party size.");
    }
  } else {
    eventType = cleanString(input.eventType);
    if (!EVENT_TYPES.includes(eventType)) {
      return fail("invalid_event_type", "Please choose the type of event.");
    }
    partySize = partyCount(input.guests ?? input.party);
    if (partySize < 1 || partySize > EVENT_MAX_GUESTS) {
      return fail("invalid_guests", "Please enter the expected number of guests.");
    }
    party = String(partySize);
    if (!phone) {
      return fail("phone_required", "Please add a phone number so the team can call you about the event.");
    }
  }

  return {
    reservation: {
      id: crypto.randomUUID(),
      kind,
      eventType,
      name,
      email,
      phone,
      date,
      time,
      party,
      partySize,
      notes,
      language,
      status: "New",
      cancellationCode: createCancellationCode(),
      createdAt: now.toISOString(),
    },
  };
}

// --- Database helpers ------------------------------------------------------------------

export async function availabilityForDate(date, env, now = new Date()) {
  const { results } = await env.DB.prepare(
    `SELECT time, SUM(party_size) AS booked
     FROM reservations
     WHERE date = ? AND kind = 'table' AND status NOT IN ('Completed', 'Canceled')
     GROUP BY time`,
  )
    .bind(date)
    .all();

  const totals = new Map((results || []).map((row) => [row.time, Number(row.booked) || 0]));
  const today = venueNow(now);

  return SLOT_TIMES.map((time) => {
    const booked = totals.get(time) || 0;
    const passed = date < today.date || (date === today.date && timeToMinutes(time) <= today.minutes);
    const seatsLeft = passed ? 0 : Math.max(SLOT_CAPACITY - booked, 0);
    return { time, booked, seatsLeft, available: seatsLeft > 0 };
  });
}

const RESERVATION_COLUMNS =
  "id, kind, event_type, name, email, phone, date, time, party, party_size, notes, language, status, cancellation_code, created_at";

// Saves a new request. Table bookings are checked against the slot capacity in the same SQL statement
// as the insert, so two guests booking the last seats at the same moment cannot both get them.
// Returns false when the slot is full.
export async function insertReservation(env, reservation) {
  const values = [
    reservation.id,
    reservation.kind,
    reservation.eventType,
    reservation.name,
    reservation.email,
    reservation.phone,
    reservation.date,
    reservation.time,
    reservation.party,
    reservation.partySize,
    reservation.notes,
    reservation.language,
    reservation.status,
    reservation.cancellationCode,
    reservation.createdAt,
  ];
  const placeholders = values.map(() => "?").join(", ");

  if (reservation.kind !== "table") {
    await env.DB.prepare(`INSERT INTO reservations (${RESERVATION_COLUMNS}) VALUES (${placeholders})`)
      .bind(...values)
      .run();
    return true;
  }

  const result = await env.DB.prepare(
    `INSERT INTO reservations (${RESERVATION_COLUMNS})
     SELECT ${placeholders}
     WHERE (
       SELECT COALESCE(SUM(party_size), 0) FROM reservations
       WHERE kind = 'table' AND date = ? AND time = ? AND status NOT IN ('Completed', 'Canceled')
     ) + ? <= ?`,
  )
    .bind(...values, reservation.date, reservation.time, reservation.partySize, SLOT_CAPACITY)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}
