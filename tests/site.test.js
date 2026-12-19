// Static checks on the public files: broken asset paths, scripts the security policy would block,
// and the admin translations.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const PUBLIC = new URL("../public/", import.meta.url);
const read = (name) => readFileSync(new URL(name, PUBLIC), "utf8");
const htmlFiles = readdirSync(PUBLIC).filter((name) => name.endsWith(".html"));

function cspDirectives() {
  const line = read("_headers")
    .split("\n")
    .find((entry) => entry.trim().startsWith("Content-Security-Policy:"));
  assert.ok(line, "_headers sets a Content-Security-Policy");
  const policy = line.split("Content-Security-Policy:")[1];
  return Object.fromEntries(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter((parts) => parts[0])
      .map(([name, ...sources]) => [name, sources]),
  );
}

describe("security policy", () => {
  const csp = cspDirectives();

  test("every outside script the pages load is allowed", () => {
    for (const file of htmlFiles) {
      for (const [, src] of read(file).matchAll(/<script[^>]*\ssrc="(https?:\/\/[^"]+)"/g)) {
        const origin = new URL(src.replaceAll("&amp;", "&")).origin;
        assert.ok(csp["script-src"].includes(origin), `${file}: ${origin} is missing from script-src`);
      }
    }
  });

  test("the map frame and the Turnstile frame are allowed", () => {
    assert.match(read("script.js"), /https:\/\/www\.google\.com\/maps/);
    assert.ok(csp["frame-src"].includes("https://www.google.com"));
    assert.ok(csp["frame-src"].includes("https://challenges.cloudflare.com"));
  });

  test("pages have no inline scripts or inline event handlers (the policy would block them)", () => {
    for (const file of htmlFiles) {
      const html = read(file);
      for (const [tag] of html.matchAll(/<script\b[^>]*>/g)) {
        const isData = /type="application\/ld\+json"/.test(tag);
        assert.ok(isData || /\ssrc="/.test(tag), `${file}: inline script ${tag}`);
      }
      assert.doesNotMatch(html, /\son[a-z]+="/, `${file}: inline event handler`);
    }
  });
});

describe("asset paths", () => {
  test("every local file referenced by the pages and styles exists", () => {
    const references = [];
    for (const file of htmlFiles) {
      for (const [, path] of read(file).matchAll(/\s(?:src|href|data-src|content)="(\/[^"#?]*)"/g)) {
        references.push([file, path]);
      }
    }
    for (const [, path] of read("styles.css").matchAll(/url\("?([^")]+)"?\)/g)) {
      references.push(["styles.css", path.startsWith("/") ? path : `/${path}`]);
    }
    assert.ok(references.length > 25, "found the page's asset references");
    const pages = new Set(["/", "/admin", "/privacy"]);
    const missing = references.filter(([, path]) => {
      if (pages.has(path) || path.startsWith("/api/")) return false;
      return !existsSync(new URL(`.${path}`, PUBLIC));
    });
    assert.deepEqual(missing, []);
  });

  test("menu banners exist for the sub-categories in the seed data", () => {
    const seed = readFileSync(new URL("../seed.sql", import.meta.url), "utf8");
    const subcategories = new Set([...seed.matchAll(/'drinks', '([^']+)'/g)].map((match) => match[1]));
    assert.ok(subcategories.size >= 4);
    for (const name of subcategories) {
      const slug = name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      assert.ok(existsSync(new URL(`assets/categories/${slug}.webp`, PUBLIC)), `banner for ${name}`);
    }
  });
});

describe("admin translations", () => {
  const { sq, en } = vm.runInNewContext(`${read("admin-i18n.js")}\nadminTranslations;`);
  const adminJs = read("admin.js");
  const adminHtml = read("admin.html");

  test("Albanian and English have the same keys and no empty text", () => {
    assert.deepEqual(Object.keys(sq).sort(), Object.keys(en).sort());
    for (const [key, value] of [...Object.entries(sq), ...Object.entries(en)]) {
      assert.ok(String(value).trim(), `${key} is empty`);
    }
  });

  test("every key the page and script use exists", () => {
    const keys = [
      ...[...adminJs.matchAll(/adminT\(\s*"([^"]+)"/g)].map((match) => match[1]),
      ...[...adminJs.matchAll(/"((?:reservations|menu|edit|whatsapp|login|session)\.[a-zA-Z]+)"/g)].map((match) => match[1]),
      ...[...adminHtml.matchAll(/data-admin-i18n(?:-placeholder|-aria)?="([^"]+)"/g)].map((match) => match[1]),
    ];
    assert.ok(keys.length > 40);
    for (const key of keys) assert.ok(key in sq, `missing admin key: ${key}`);
  });

  test("labels exist for every status, event type, category and server error", () => {
    for (const status of ["New", "Confirmed", "Waiting", "Completed", "Canceled"]) assert.ok(sq[`status.${status}`]);
    for (const type of ["wedding", "engagement", "birthday", "anniversary", "private", "corporate", "other"]) {
      assert.ok(sq[`eventType.${type}`]);
    }
    for (const category of ["drinks", "small", "mains"]) assert.ok(sq[`menu.${category}`]);
    for (const code of [
      "wrong_password",
      "rate_limited",
      "not_configured",
      "admin_required",
      "forbidden_origin",
      "missing_fields",
      "too_long",
      "invalid_email",
      "invalid_phone",
      "phone_required",
      "invalid_date",
      "invalid_time",
      "invalid_party",
      "invalid_guests",
      "invalid_event_type",
      "invalid_category",
      "invalid_status",
      "invalid_order",
      "not_found",
    ]) {
      assert.ok(sq[`errors.${code}`], `errors.${code}`);
    }
  });
});

describe("Albanian dates", () => {
  const hasAlbanian = Intl.DateTimeFormat.supportedLocalesOf(["sq-AL"]).length > 0;
  const names = vm.runInNewContext(`(${read("admin.js").match(/const SQ_DATES = (\{[\s\S]*?\n\});/)[1]})`);

  test("emails write Albanian dates out in full", async () => {
    const { formatDate } = await import("../functions/_email.js");
    assert.equal(formatDate("2027-06-12", "sq"), "e shtunë, 12 qershor 2027");
    assert.match(formatDate("2027-06-12", "en"), /Saturday,? 12 June 2027/);
  });

  test("the written-out day and month names match the standard Albanian names", { skip: !hasAlbanian }, () => {
    const format = (options, date) => new Intl.DateTimeFormat("sq-AL", options).format(date).toLowerCase();
    for (let day = 0; day < 7; day += 1) {
      const date = new Date(2024, 0, 7 + day); // 7 January 2024 was a Sunday
      assert.equal(names.weekdays[day], format({ weekday: "long" }, date));
      assert.equal(names.weekdaysShort[day], format({ weekday: "short" }, date));
    }
    for (let month = 0; month < 12; month += 1) {
      const date = new Date(2024, month, 15);
      assert.equal(names.months[month], format({ month: "long" }, date));
      assert.equal(names.monthsShort[month], format({ day: "numeric", month: "short" }, date).replace(/^\d+\s*/, ""));
    }
  });
});
