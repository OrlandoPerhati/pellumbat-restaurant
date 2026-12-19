// Keeps the two languages complete and index.html in step with the Albanian translations.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import sync from "../scripts/sync-i18n.js";

const translations = sync.loadTranslations();
const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const script = readFileSync(new URL("../public/script.js", import.meta.url), "utf8");
const adminTranslations = vm.runInNewContext(
  `${readFileSync(new URL("../public/admin-i18n.js", import.meta.url), "utf8")}; adminTranslations`,
);

describe("translations", () => {
  test("Albanian and English have exactly the same keys", () => {
    const sq = Object.keys(translations.sq).sort();
    const en = Object.keys(translations.en).sort();
    assert.deepEqual(
      sq.filter((key) => !en.includes(key)),
      [],
      "keys missing in English",
    );
    assert.deepEqual(
      en.filter((key) => !sq.includes(key)),
      [],
      "keys missing in Albanian",
    );
  });

  test("no translation is empty", () => {
    for (const language of ["sq", "en"]) {
      for (const [key, value] of Object.entries(translations[language])) {
        assert.ok(String(value).trim(), `${language}.${key} is empty`);
      }
    }
  });

  test("index.html carries the current Albanian text (run `npm run i18n` if this fails)", () => {
    const { html: synced, missing } = sync.syncHtml(html, translations.sq);
    assert.deepEqual(missing, []);
    assert.equal(synced, html);
  });

  test("every key script.js asks for exists", () => {
    const keys = [...script.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)].map((match) => match[1]);
    assert.ok(keys.length > 10);
    for (const key of keys) assert.ok(key in translations.sq, `missing key: ${key}`);
  });

  test("every error a guest can receive has a message in both languages", () => {
    const publicCodes = [
      "verification_failed",
      "bookings_unavailable",
      "missing_fields",
      "too_long",
      "invalid_email",
      "invalid_phone",
      "phone_required",
      "invalid_date",
      "date_in_past",
      "date_too_far",
      "invalid_time",
      "time_passed",
      "invalid_party",
      "invalid_guests",
      "invalid_event_type",
      "slot_full",
      "rate_limited",
      "not_found",
      "cannot_cancel",
    ];
    for (const code of publicCodes) {
      assert.ok(translations.sq[`errors.${code}`], `sq errors.${code}`);
      assert.ok(translations.en[`errors.${code}`], `en errors.${code}`);
    }
  });
});

describe("singular forms", () => {
  test("every singular text belongs to a plural text with the same placeholders", () => {
    for (const language of ["sq", "en"]) {
      for (const [dictionary, name] of [[translations, "public"], [adminTranslations, "admin"]]) {
        for (const key of Object.keys(dictionary[language]).filter((item) => item.endsWith(".one"))) {
          const base = key.slice(0, -4);
          assert.ok(dictionary[language][base], `${name} ${language}: ${key} has no ${base}`);
          const placeholders = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
          assert.equal(placeholders(dictionary[language][key]), placeholders(dictionary[language][base]), `${name} ${language}: ${key}`);
        }
      }
    }
  });
});
