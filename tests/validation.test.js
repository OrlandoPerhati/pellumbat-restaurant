// Unit tests for the validation and helper logic in functions/_shared.js.
// Run with:  npm test
// Uses Node's built-in test runner and node:assert, so there are no test dependencies to install.

import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
  activeReservation,
  addDays,
  cleanString,
  createCancellationCode,
  isValidIsoDate,
  normalizeCancellationCode,
  partyCount,
  slugify,
  validateMenuItem,
  validateReservation,
  venueNow,
} from "../functions/_shared.js";
import { futureDate, pastDate } from "./helpers.js";

describe("cleanString", () => {
  test("trims whitespace", () => {
    assert.equal(cleanString("  hello  "), "hello");
  });
  test("converts null and undefined to empty string", () => {
    assert.equal(cleanString(null), "");
    assert.equal(cleanString(undefined), "");
  });
  test("coerces numbers and booleans to strings", () => {
    assert.equal(cleanString(42), "42");
    assert.equal(cleanString(true), "true");
  });
});

describe("partyCount", () => {
  test("extracts the leading number from a guest label", () => {
    assert.equal(partyCount("2 guests"), 2);
    assert.equal(partyCount("7+ guests"), 7);
    assert.equal(partyCount("12 persona"), 12);
    assert.equal(partyCount(150), 150);
  });
  test("returns 0 for inputs without a digit", () => {
    assert.equal(partyCount("guests"), 0);
    assert.equal(partyCount(""), 0);
    assert.equal(partyCount(null), 0);
  });
});

describe("slugify", () => {
  test("lowercases and replaces non-alphanumerics with hyphens", () => {
    assert.equal(slugify("Hello World"), "hello-world");
    assert.equal(slugify("Café  Latte!"), "cafe-latte");
  });
  test("turns Albanian letters into plain ones instead of dropping them", () => {
    assert.equal(slugify("Birrë"), "birre");
    assert.equal(slugify("Çaj i ftohtë"), "caj-i-ftohte");
    assert.equal(slugify("Pije Vendi"), "pije-vendi");
  });
  test("strips leading and trailing hyphens", () => {
    assert.equal(slugify("--hello--"), "hello");
    assert.equal(slugify("  ! a b ! "), "a-b");
  });
});

describe("dates", () => {
  test("isValidIsoDate accepts real calendar dates only", () => {
    assert.equal(isValidIsoDate("2026-02-28"), true);
    assert.equal(isValidIsoDate("2028-02-29"), true);
    assert.equal(isValidIsoDate("2026-02-30"), false);
    assert.equal(isValidIsoDate("2026-13-01"), false);
    assert.equal(isValidIsoDate("15/06/2026"), false);
    assert.equal(isValidIsoDate("tomorrow"), false);
  });
  test("addDays crosses month and year boundaries", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  });
  test("venueNow uses Tirana time, not the server's timezone", () => {
    // 23:30 UTC on 31 Dec is already 00:30 on 1 Jan in Tirana (UTC+1 in winter).
    assert.deepEqual(venueNow(new Date("2026-12-31T23:30:00Z")), { date: "2027-01-01", minutes: 30 });
    // 22:30 UTC on 30 Jun is 00:30 on 1 Jul in Tirana (UTC+2 in summer).
    assert.deepEqual(venueNow(new Date("2026-06-30T22:30:00Z")), { date: "2026-07-01", minutes: 30 });
  });
});

describe("cancellation codes", () => {
  test("are 8 characters without look-alike letters", () => {
    for (let index = 0; index < 200; index += 1) {
      assert.match(createCancellationCode(), /^[A-HJ-NP-Z2-9]{8}$/);
    }
  });
  test("normalise what guests type", () => {
    assert.equal(normalizeCancellationCode(" abcd-ef23 "), "ABCDEF23");
    assert.equal(normalizeCancellationCode("ab cd ef 23"), "ABCDEF23");
  });
});

describe("activeReservation", () => {
  test("treats New / Confirmed / Waiting as active", () => {
    assert.equal(activeReservation({ status: "New" }), true);
    assert.equal(activeReservation({ status: "Confirmed" }), true);
    assert.equal(activeReservation({ status: "Waiting" }), true);
  });
  test("treats Completed and Canceled as inactive", () => {
    assert.equal(activeReservation({ status: "Completed" }), false);
    assert.equal(activeReservation({ status: "Canceled" }), false);
  });
});

describe("validateReservation: tables", () => {
  const valid = {
    name: "Ana Doe",
    email: "ana@example.com",
    phone: "+355 69 123 4567",
    date: futureDate(30),
    time: "19:00",
    party: "4 guests",
    notes: "anniversary",
    language: "en",
  };

  test("accepts a fully populated request", () => {
    const { reservation, error } = validateReservation(valid);
    assert.equal(error, undefined);
    assert.equal(reservation.kind, "table");
    assert.equal(reservation.name, "Ana Doe");
    assert.equal(reservation.partySize, 4);
    assert.equal(reservation.language, "en");
    assert.equal(reservation.status, "New");
    assert.ok(reservation.id, "id should be generated");
    assert.match(reservation.cancellationCode, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.ok(reservation.createdAt);
  });

  test("rejects missing required fields", () => {
    const result = validateReservation({ ...valid, name: "" });
    assert.equal(result.code, "missing_fields");
    assert.match(result.error, /required/i);
  });

  test("rejects malformed emails and phone numbers", () => {
    assert.equal(validateReservation({ ...valid, email: "not-an-email" }).code, "invalid_email");
    assert.equal(validateReservation({ ...valid, phone: "call me maybe" }).code, "invalid_phone");
    assert.equal(validateReservation({ ...valid, phone: "123" }).code, "invalid_phone");
  });

  test("rejects invalid, past and far-future dates", () => {
    assert.equal(validateReservation({ ...valid, date: "2026-02-30" }).code, "invalid_date");
    assert.equal(validateReservation({ ...valid, date: "next friday" }).code, "invalid_date");
    assert.equal(validateReservation({ ...valid, date: pastDate(1) }).code, "date_in_past");
    assert.equal(validateReservation({ ...valid, date: futureDate(800) }).code, "date_too_far");
  });

  test("rejects times that are not one of the slots", () => {
    assert.equal(validateReservation({ ...valid, time: "03:00" }).code, "invalid_time");
    assert.equal(validateReservation({ ...valid, time: "" }).code, "invalid_time");
  });

  test("rejects a time that already passed today", () => {
    // 20:00 Tirana time (19:00 UTC in winter): the 17:00 slot has passed, 21:00 has not.
    const now = new Date("2026-12-10T19:00:00Z");
    const today = venueNow(now).date;
    assert.equal(validateReservation({ ...valid, date: today, time: "17:00" }, { now }).code, "time_passed");
    assert.equal(validateReservation({ ...valid, date: today, time: "21:00" }, { now }).error, undefined);
  });

  test("rejects zero or oversized parties", () => {
    assert.equal(validateReservation({ ...valid, party: "no guests" }).code, "invalid_party");
    assert.equal(validateReservation({ ...valid, party: "40 guests" }).code, "invalid_party");
  });

  test("rejects overly long fields", () => {
    assert.equal(validateReservation({ ...valid, notes: "x".repeat(1001) }).code, "too_long");
    assert.equal(validateReservation({ ...valid, name: "x".repeat(101) }).code, "too_long");
  });

  test("lets admins use past dates when editing", () => {
    const { reservation, error } = validateReservation({ ...valid, date: pastDate(10) }, { admin: true });
    assert.equal(error, undefined);
    assert.equal(reservation.date, pastDate(10));
  });

  test("normalises whitespace and defaults the language to Albanian", () => {
    const { reservation } = validateReservation({ ...valid, name: "  Ana  ", language: "fr" });
    assert.equal(reservation.name, "Ana");
    assert.equal(reservation.language, "sq");
  });
});

describe("validateReservation: events", () => {
  const valid = {
    kind: "event",
    eventType: "wedding",
    name: "Ana & Bekim",
    email: "ana@example.com",
    phone: "068 123 4567",
    date: futureDate(200),
    guests: "180",
    notes: "Saturday evening",
  };

  test("accepts a wedding enquiry without a time slot", () => {
    const { reservation, error } = validateReservation(valid);
    assert.equal(error, undefined);
    assert.equal(reservation.kind, "event");
    assert.equal(reservation.eventType, "wedding");
    assert.equal(reservation.partySize, 180);
    assert.equal(reservation.time, "");
  });

  test("requires a phone number, an event type and a guest count", () => {
    assert.equal(validateReservation({ ...valid, phone: "" }).code, "phone_required");
    assert.equal(validateReservation({ ...valid, eventType: "rave" }).code, "invalid_event_type");
    assert.equal(validateReservation({ ...valid, guests: "" }).code, "invalid_guests");
    assert.equal(validateReservation({ ...valid, guests: "5000" }).code, "invalid_guests");
  });
});

describe("validateMenuItem", () => {
  const valid = {
    category: "drinks",
    subcategory: "Kafeteri",
    name: "Espresso",
    description: "Single shot, ristretto pull.",
    price: "120 L",
    tags: "Coffee",
    available: true,
  };

  test("accepts a valid item", () => {
    const { item, error } = validateMenuItem(valid);
    assert.equal(error, undefined);
    assert.equal(item.name, "Espresso");
    assert.equal(item.subcategory, "Kafeteri");
    assert.equal(item.available, true);
    assert.equal(item.id, "espresso");
  });

  test("derives the id from the name when no existingId is provided", () => {
    assert.equal(validateMenuItem({ ...valid, name: "Kafe Latte" }).item.id, "kafe-latte");
    assert.equal(validateMenuItem({ ...valid, name: "Çokollatë" }).item.id, "cokollate");
  });

  test("keeps the existing id when provided (for updates)", () => {
    const { item } = validateMenuItem({ ...valid, name: "Different Name" }, "fixed-id");
    assert.equal(item.id, "fixed-id");
  });

  test("rejects an invalid category", () => {
    const result = validateMenuItem({ ...valid, category: "appetizers" });
    assert.equal(result.code, "invalid_category");
    assert.match(result.error, /category/i);
  });

  test("rejects a missing name or price", () => {
    assert.match(validateMenuItem({ ...valid, name: "" }).error, /required/i);
    assert.match(validateMenuItem({ ...valid, price: "" }).error, /required/i);
  });

  test("rejects overly long fields", () => {
    assert.equal(validateMenuItem({ ...valid, name: "x".repeat(121) }).code, "too_long");
  });

  test("description is optional (bar items don't need one)", () => {
    const { item, error } = validateMenuItem({ ...valid, description: "" });
    assert.equal(error, undefined);
    assert.equal(item.description, "");
  });

  test("tidies the tag list", () => {
    assert.equal(validateMenuItem({ ...valid, tags: " Vegan,, Seasonal ," }).item.tags, "Vegan, Seasonal");
  });

  test("coerces available to a boolean", () => {
    assert.equal(validateMenuItem({ ...valid, available: "on" }).item.available, true);
    assert.equal(validateMenuItem({ ...valid, available: "false" }).item.available, false);
    assert.equal(validateMenuItem({ ...valid, available: undefined }).item.available, false);
    assert.equal(validateMenuItem({ ...valid, available: 0 }).item.available, false);
  });
});
