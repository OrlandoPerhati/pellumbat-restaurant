// End-to-end tests for the Pages Functions: real handlers, real migrations, real SQL (node:sqlite).
// Run with:  npm test

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { applyMigrations, call, createTestEnv, futureDate, migrationFiles, seedMenu } from "./helpers.js";

import * as login from "../functions/api/admin/login.js";
import * as logout from "../functions/api/admin/logout.js";
import * as session from "../functions/api/admin/session.js";
import * as availability from "../functions/api/availability.js";
import * as menu from "../functions/api/menu/index.js";
import * as menuItem from "../functions/api/menu/[id].js";
import * as menuReorder from "../functions/api/menu/reorder.js";
import * as reservations from "../functions/api/reservations/index.js";
import * as reservationItem from "../functions/api/reservations/[id].js";
import * as reservationStatus from "../functions/api/reservations/[id]/status.js";
import * as cancel from "../functions/api/reservations/cancel.js";

const BASE = "http://localhost";
let ipCounter = 0;

// Each booking gets its own client address unless a test wants to share one (rate limits are per address).
function freshIp() {
  ipCounter += 1;
  return `198.51.100.${ipCounter % 250}`;
}

function tableBooking(overrides = {}) {
  return {
    name: "Ana Doe",
    email: "ana@example.com",
    phone: "+355 69 123 4567",
    date: futureDate(30),
    time: "19:00",
    party: "4 guests",
    notes: "",
    language: "sq",
    ...overrides,
  };
}

function eventEnquiry(overrides = {}) {
  return {
    kind: "event",
    eventType: "wedding",
    name: "Ana & Bekim",
    email: "couple@example.com",
    phone: "068 123 4567",
    date: futureDate(200),
    guests: 220,
    language: "en",
    ...overrides,
  };
}

async function book(env, body, { ip = freshIp(), url = `${BASE}/api/reservations` } = {}) {
  return call(reservations.onRequestPost, {
    env,
    method: "POST",
    url,
    body,
    headers: { "X-Forwarded-For": ip },
  });
}

async function adminCookie(env) {
  const result = await call(login.onRequestPost, {
    env,
    method: "POST",
    url: `${BASE}/api/admin/login`,
    body: { password: env.ADMIN_PASSWORD },
    headers: { "X-Forwarded-For": freshIp() },
  });
  assert.equal(result.status, 200);
  return result.headers.get("Set-Cookie").split(";")[0];
}

describe("public bookings", () => {
  let env;
  beforeEach(() => {
    ({ env } = createTestEnv());
  });

  test("a table booking is saved and returns an 8-character cancellation code", async () => {
    const result = await book(env, tableBooking());
    assert.equal(result.status, 201);
    assert.equal(result.body.reservation.kind, "table");
    assert.equal(result.body.reservation.partySize, 4);
    assert.match(result.body.reservation.cancellationCode, /^[A-HJ-NP-Z2-9]{8}$/);
    // Public responses don't echo personal details back.
    assert.equal(result.body.reservation.email, undefined);
  });

  test("invalid input is rejected with a machine-readable code", async () => {
    assert.equal((await book(env, tableBooking({ date: "2020-01-01" }))).body.code, "date_in_past");
    assert.equal((await book(env, tableBooking({ date: "soon" }))).body.code, "invalid_date");
    assert.equal((await book(env, tableBooking({ time: "04:00" }))).body.code, "invalid_time");
    assert.equal((await book(env, tableBooking({ notes: "x".repeat(5000) }))).body.code, "too_long");
    assert.equal((await book(env, "not json")).body.code, "missing_fields");
  });

  test("a slot never goes over capacity", async () => {
    const date = futureDate(10);
    for (let index = 0; index < 3; index += 1) {
      assert.equal((await book(env, tableBooking({ date, party: "6 guests" }))).status, 201);
    }
    const full = await book(env, tableBooking({ date, party: "2 guests" }));
    assert.equal(full.status, 409);
    assert.equal(full.body.code, "slot_full");

    const slots = await call(availability.onRequestGet, { env, url: `${BASE}/api/availability?date=${date}` });
    const slot = slots.body.slots.find((item) => item.time === "19:00");
    assert.equal(slot.seatsLeft, 0);
    assert.equal(slot.available, false);
  });

  test("parallel bookings for the last seats cannot both succeed", async () => {
    const date = futureDate(11);
    await book(env, tableBooking({ date, party: "6 guests" }));
    await book(env, tableBooking({ date, party: "6 guests" }));
    const results = await Promise.all([
      book(env, tableBooking({ date, party: "6 guests" })),
      book(env, tableBooking({ date, party: "6 guests" })),
    ]);
    assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  });

  test("event enquiries need a phone number and don't use table seats", async () => {
    const noPhone = await book(env, eventEnquiry({ phone: "" }));
    assert.equal(noPhone.body.code, "phone_required");

    const date = futureDate(12);
    const saved = await book(env, eventEnquiry({ date }));
    assert.equal(saved.status, 201);
    assert.equal(saved.body.reservation.kind, "event");
    assert.equal(saved.body.reservation.partySize, 220);

    const slots = await call(availability.onRequestGet, { env, url: `${BASE}/api/availability?date=${date}` });
    assert.ok(slots.body.slots.every((slot) => slot.seatsLeft === 18));
  });

  test("availability rejects a malformed date", async () => {
    const result = await call(availability.onRequestGet, { env, url: `${BASE}/api/availability?date=tomorrow` });
    assert.equal(result.status, 400);
    assert.equal(result.body.code, "invalid_date");
  });

  test("one connection can't flood the form", async () => {
    const ip = "203.0.113.50";
    for (let index = 0; index < 8; index += 1) {
      assert.equal((await book(env, tableBooking({ party: "1 guest", time: "17:30" }), { ip })).status, 201);
    }
    const blocked = await book(env, tableBooking({ party: "1 guest" }), { ip });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, "rate_limited");
  });
});

describe("bot check (Turnstile)", () => {
  test("outside local development a missing secret blocks the form instead of skipping the check", async () => {
    const { env } = createTestEnv();
    const result = await book(env, tableBooking(), { url: "https://pellumbat.example/api/reservations" });
    assert.equal(result.status, 503);
    assert.equal(result.body.code, "bookings_unavailable");
  });

  test("with the secret set, a request without a token fails verification", async () => {
    const { env } = createTestEnv({ TURNSTILE_SECRET_KEY: "test-secret" });
    const result = await book(env, tableBooking(), { url: "https://pellumbat.example/api/reservations" });
    assert.equal(result.status, 400);
    assert.equal(result.body.code, "verification_failed");
  });
});

describe("emails", () => {
  let sent;
  let originalFetch;
  beforeEach(() => {
    sent = [];
    originalFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ id: "email_1" }), { status: 200 });
    };
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("the guest gets an email in their language and the venue gets an Albanian notice", async () => {
    const { env } = createTestEnv({
      RESEND_API_KEY: "re_test",
      OWNER_EMAIL: "owner@example.com",
      EMAIL_FROM: "Pellumbat e Paqes <rezervime@example.al>",
    });
    const result = await book(env, eventEnquiry());
    assert.equal(result.status, 201);
    assert.equal(sent.length, 2);

    const guest = sent.find((email) => email.body.to === "couple@example.com");
    assert.match(guest.body.subject, /We received your request/);
    assert.match(guest.body.text, /Wedding/);
    assert.match(guest.body.text, new RegExp(result.body.reservation.cancellationCode));
    assert.equal(guest.body.from, "Pellumbat e Paqes <rezervime@example.al>");

    const owner = sent.find((email) => email.body.to === "owner@example.com");
    assert.match(owner.body.subject, /Kërkesë e re për event \(Dasmë\)/);
    assert.equal(owner.body.reply_to, "couple@example.com");
  });

  test("no email is attempted without an API key", async () => {
    const { env } = createTestEnv();
    assert.equal((await book(env, tableBooking())).status, 201);
    assert.equal(sent.length, 0);
  });
});

describe("guest cancellation", () => {
  let env;
  let code;
  beforeEach(async () => {
    ({ env } = createTestEnv());
    code = (await book(env, tableBooking({ email: "Guest@Example.com" }))).body.reservation.cancellationCode;
  });

  async function cancelWith(body, ip = "192.0.2.10") {
    return call(cancel.onRequestPost, {
      env,
      method: "POST",
      url: `${BASE}/api/reservations/cancel`,
      body,
      headers: { "X-Forwarded-For": ip },
    });
  }

  test("works with the email and code, typed loosely", async () => {
    const loose = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
    const result = await cancelWith({ email: " guest@example.com ", cancellationCode: loose });
    assert.equal(result.status, 200);
    assert.equal(result.body.reservation.status, "Canceled");
  });

  test("wrong codes are limited, so codes can't be guessed", async () => {
    for (let index = 0; index < 10; index += 1) {
      const wrong = await cancelWith({ email: "guest@example.com", cancellationCode: `WRONG${index}` });
      assert.equal(wrong.status, 404);
    }
    const locked = await cancelWith({ email: "guest@example.com", cancellationCode: code });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.code, "rate_limited");
  });

  test("the per-email limit also stops guesses spread over many connections", async () => {
    for (let index = 0; index < 10; index += 1) {
      await cancelWith({ email: "guest@example.com", cancellationCode: `WRONG${index}` }, `192.0.2.${100 + index}`);
    }
    const locked = await cancelWith({ email: "guest@example.com", cancellationCode: code }, "192.0.2.200");
    assert.equal(locked.status, 429);
  });
});

describe("admin login and sessions", () => {
  let env;
  beforeEach(() => {
    ({ env } = createTestEnv());
  });

  test("a correct password sets an HttpOnly, SameSite=Strict cookie", async () => {
    const result = await call(login.onRequestPost, {
      env,
      method: "POST",
      url: "https://pellumbat.example/api/admin/login",
      body: { password: env.ADMIN_PASSWORD },
    });
    assert.equal(result.status, 200);
    const cookie = result.headers.get("Set-Cookie");
    assert.match(cookie, /^pp_admin=[0-9a-f]{64};/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /Max-Age=43200/);
  });

  test("the database stores only a hash of the session token", async () => {
    const { db, env: localEnv } = createTestEnv();
    const cookie = await adminCookie(localEnv);
    const token = cookie.split("=")[1];
    const stored = db.prepare("SELECT id FROM sessions").all().map((row) => row.id);
    assert.equal(stored.length, 1);
    assert.notEqual(stored[0], token);
  });

  test("five wrong passwords lock the address out", async () => {
    const attempt = (password) =>
      call(login.onRequestPost, {
        env,
        method: "POST",
        url: `${BASE}/api/admin/login`,
        body: { password },
        headers: { "X-Forwarded-For": "203.0.113.9" },
      });
    for (let index = 0; index < 5; index += 1) {
      assert.equal((await attempt("wrong")).status, 401);
    }
    const locked = await attempt(env.ADMIN_PASSWORD);
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get("Retry-After")) > 0);
  });

  test("session status follows login and logout", async () => {
    const cookie = await adminCookie(env);
    const check = (headers = {}) => call(session.onRequestGet, { env, url: `${BASE}/api/admin/session`, headers });
    assert.equal((await check()).body.authenticated, false);
    assert.equal((await check({ Cookie: cookie })).body.authenticated, true);

    const out = await call(logout.onRequestPost, {
      env,
      method: "POST",
      url: `${BASE}/api/admin/logout`,
      headers: { Cookie: cookie },
    });
    assert.match(out.headers.get("Set-Cookie"), /Max-Age=0/);
    assert.equal((await check({ Cookie: cookie })).body.authenticated, false);
  });

  test("admin endpoints need the cookie and reject other websites", async () => {
    const list = await call(reservations.onRequestGet, { env, url: `${BASE}/api/reservations` });
    assert.equal(list.status, 401);

    const cookie = await adminCookie(env);
    const saved = await book(env, tableBooking());
    const crossSite = await call(reservationStatus.onRequestPatch, {
      env,
      method: "PATCH",
      url: `${BASE}/api/reservations/${saved.body.reservation.id}/status`,
      params: { id: saved.body.reservation.id },
      body: { status: "Canceled" },
      headers: { Cookie: cookie, Origin: "https://evil.example" },
    });
    assert.equal(crossSite.status, 403);
  });
});

describe("admin: reservations", () => {
  let env;
  let cookie;
  beforeEach(async () => {
    ({ env } = createTestEnv());
    cookie = await adminCookie(env);
  });

  test("lists requests with date and kind filters", async () => {
    await book(env, tableBooking({ date: futureDate(5) }));
    await book(env, eventEnquiry({ date: futureDate(50) }));
    const all = await call(reservations.onRequestGet, { env, url: `${BASE}/api/reservations`, headers: { Cookie: cookie } });
    assert.equal(all.body.reservations.length, 2);

    const events = await call(reservations.onRequestGet, {
      env,
      url: `${BASE}/api/reservations?kind=event`,
      headers: { Cookie: cookie },
    });
    assert.deepEqual(events.body.reservations.map((item) => item.kind), ["event"]);

    const soon = await call(reservations.onRequestGet, {
      env,
      url: `${BASE}/api/reservations?to=${futureDate(10)}`,
      headers: { Cookie: cookie },
    });
    assert.equal(soon.body.reservations.length, 1);
    assert.equal(soon.body.reservations[0].kind, "table");
  });

  test("edits a booking's details", async () => {
    const id = (await book(env, tableBooking())).body.reservation.id;
    const edit = (body) =>
      call(reservationItem.onRequestPatch, {
        env,
        method: "PATCH",
        url: `${BASE}/api/reservations/${id}`,
        params: { id },
        body,
        headers: { Cookie: cookie, Origin: BASE },
      });

    const updated = await edit({ time: "20:30", partySize: 6, notes: "Window table" });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.reservation.time, "20:30");
    assert.equal(updated.body.reservation.partySize, 6);
    assert.equal(updated.body.reservation.notes, "Window table");
    assert.equal(updated.body.reservation.name, "Ana Doe");

    const invalid = await edit({ time: "25:00" });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.code, "invalid_time");
  });

  test("status changes record who canceled and can notify the guest", async () => {
    const id = (await book(env, tableBooking())).body.reservation.id;
    const result = await call(reservationStatus.onRequestPatch, {
      env,
      method: "PATCH",
      url: `${BASE}/api/reservations/${id}/status`,
      params: { id },
      body: { status: "Canceled", notify: true },
      headers: { Cookie: cookie },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.reservation.status, "Canceled");
    assert.equal(result.body.reservation.canceledBy, "venue");
    assert.equal(result.body.notified, false, "no RESEND_API_KEY in tests, so nothing is sent");

    const invalid = await call(reservationStatus.onRequestPatch, {
      env,
      method: "PATCH",
      url: `${BASE}/api/reservations/${id}/status`,
      params: { id },
      body: { status: "Lost" },
      headers: { Cookie: cookie },
    });
    assert.equal(invalid.body.code, "invalid_status");
  });

  test("deletes a booking", async () => {
    const id = (await book(env, tableBooking())).body.reservation.id;
    const removed = await call(reservationItem.onRequestDelete, {
      env,
      method: "DELETE",
      url: `${BASE}/api/reservations/${id}`,
      params: { id },
      headers: { Cookie: cookie },
    });
    assert.equal(removed.status, 200);
    const list = await call(reservations.onRequestGet, { env, url: `${BASE}/api/reservations`, headers: { Cookie: cookie } });
    assert.equal(list.body.reservations.length, 0);
  });
});

describe("menu", () => {
  let env;
  let db;
  let cookie;
  beforeEach(async () => {
    ({ env, db } = createTestEnv());
    seedMenu(db);
    cookie = await adminCookie(env);
  });

  const getMenu = (headers = {}) => call(menu.onRequestGet, { env, url: `${BASE}/api/menu`, headers });

  test("the seed groups drinks into sub-categories", async () => {
    const { body } = await getMenu();
    const kafe = body.menu.find((item) => item.id === "kafe");
    assert.equal(kafe.subcategory, "Kafeteri");
    assert.equal(kafe.tags, "");
    assert.equal(body.menu.filter((item) => item.category === "drinks").length, 67);
  });

  test("hidden items are only visible to the admin", async () => {
    await call(menuItem.onRequestPatch, {
      env,
      method: "PATCH",
      url: `${BASE}/api/menu/kafe`,
      params: { id: "kafe" },
      body: { available: false },
      headers: { Cookie: cookie },
    });
    assert.equal((await getMenu()).body.menu.some((item) => item.id === "kafe"), false);
    assert.equal((await getMenu({ Cookie: cookie })).body.menu.some((item) => item.id === "kafe"), true);
  });

  test("admins can add and edit items, including the sub-category", async () => {
    const created = await call(menu.onRequestPost, {
      env,
      method: "POST",
      url: `${BASE}/api/menu`,
      body: { category: "drinks", subcategory: "Kokteje", name: "Aperol Spritz", price: "450 L", available: true },
      headers: { Cookie: cookie },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.item.id, "aperol-spritz");

    const edited = await call(menuItem.onRequestPatch, {
      env,
      method: "PATCH",
      url: `${BASE}/api/menu/aperol-spritz`,
      params: { id: "aperol-spritz" },
      body: { price: "500 L", description: "Aperol, prosecco, soda" },
      headers: { Cookie: cookie },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.item.price, "500 L");
    assert.equal(edited.body.item.subcategory, "Kokteje");
    assert.equal(edited.body.item.name, "Aperol Spritz");
  });

  test("reordering saves the new order", async () => {
    const before = (await getMenu()).body.menu.map((item) => item.id);
    const moved = [before[1], before[0], ...before.slice(2)];
    const result = await call(menuReorder.onRequestPost, {
      env,
      method: "POST",
      url: `${BASE}/api/menu/reorder`,
      body: { ids: moved },
      headers: { Cookie: cookie },
    });
    assert.equal(result.status, 200);
    assert.deepEqual((await getMenu()).body.menu.map((item) => item.id), moved);
  });

  test("menu changes need an admin", async () => {
    const result = await call(menu.onRequestPost, {
      env,
      method: "POST",
      url: `${BASE}/api/menu`,
      body: { category: "drinks", name: "Free drink", price: "0 L" },
    });
    assert.equal(result.status, 401);
  });
});

describe("migrations", () => {
  test("upgrade an existing (pre-migration) database without losing data", () => {
    const db = new DatabaseSync(":memory:");
    const [baseline, ...rest] = migrationFiles();
    applyMigrations(db, [baseline]);
    db.exec(`
      INSERT INTO reservations (id, name, email, date, time, party, status, cancellation_code, created_at)
      VALUES ('r1', 'Old Guest', 'old@example.com', '2026-06-01', '19:00', '7+ guests', 'Confirmed', 'ABC123', '2026-05-01T10:00:00Z');
      INSERT INTO menu_items (id, category, name, description, price, tags, available, position)
      VALUES ('kafe', 'drinks', 'Kafe', '', '60 L', 'Kafeteri', 1, 104),
             ('raki', 'drinks', 'Raki', '', '70 L', 'Pije Vendi, Vendore', 1, 166),
             ('menu-eventesh', 'small', 'Menu për evente', '', 'Sipas kërkesës', 'Evente, Familjare', 1, 1);
      INSERT INTO sessions (id, expires_at) VALUES ('raw-token', 9999999999999);
    `);

    applyMigrations(db, rest);

    const reservation = db.prepare("SELECT * FROM reservations WHERE id = 'r1'").get();
    assert.equal(reservation.party_size, 7);
    assert.equal(reservation.kind, "table");
    assert.equal(reservation.language, "sq");
    assert.equal(reservation.cancellation_code, "ABC123", "old 6-character codes keep working");

    const items = Object.fromEntries(db.prepare("SELECT id, subcategory, tags FROM menu_items").all().map((row) => [row.id, row]));
    assert.equal(items.kafe.subcategory, "Kafeteri");
    assert.equal(items.kafe.tags, "");
    assert.equal(items.raki.subcategory, "Pije Vendi");
    assert.equal(items.raki.tags, "Vendore");
    assert.equal(items["menu-eventesh"].subcategory, "", "food tags stay tags");
    assert.equal(items["menu-eventesh"].tags, "Evente, Familjare");

    assert.equal(db.prepare("SELECT COUNT(*) AS total FROM sessions").get().total, 0);
  });

  test("the original event-menu rows get Albanian spelling, but staff edits are kept", () => {
    const db = new DatabaseSync(":memory:");
    const [baseline, ...rest] = migrationFiles();
    applyMigrations(db, [baseline]);
    db.exec(`
      INSERT INTO menu_items (id, category, name, description, price, tags, available, position) VALUES
        ('menu-eventesh', 'small', 'Menu per evente', 'Opsione ushqimi per dasma, fejesa, ditelindje dhe festa familjare. Detajet konfirmohen nga stafi.', 'Sipas kerkeses', 'Evente, Familjare', 1, 1),
        ('pjata-kryesore-eventi', 'mains', 'Menu e dasmës', 'Teksti i stafit', 'Sipas kerkeses', 'Grupe', 1, 3);
    `);

    applyMigrations(db, rest);

    const rows = Object.fromEntries(db.prepare("SELECT * FROM menu_items").all().map((row) => [row.id, row]));
    assert.equal(rows["menu-eventesh"].name, "Menu për evente");
    assert.match(rows["menu-eventesh"].description, /^Opsione ushqimi për dasma, fejesa, ditëlindje/);
    assert.equal(rows["menu-eventesh"].price, "Sipas kërkesës");
    assert.equal(rows["pjata-kryesore-eventi"].name, "Menu e dasmës", "an edited name is left alone");
    assert.equal(rows["pjata-kryesore-eventi"].description, "Teksti i stafit");
    assert.equal(rows["pjata-kryesore-eventi"].price, "Sipas kërkesës");
  });

  test("the database itself rejects invalid statuses and categories", () => {
    const { db } = createTestEnv();
    assert.throws(
      () =>
        db.exec(
          "INSERT INTO reservations (id, name, email, date, time, party, status, cancellation_code, created_at) VALUES ('x', 'a', 'a@b.c', '2026-01-01', '19:00', '2', 'Lost', 'C', 'now')",
        ),
      /invalid reservation status/,
    );
    assert.throws(
      () => db.exec("INSERT INTO menu_items (id, category, name, description, price) VALUES ('y', 'desserts', 'Cake', '', '1 L')"),
      /invalid menu category/,
    );
  });
});
