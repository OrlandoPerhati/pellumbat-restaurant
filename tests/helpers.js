// Test helpers: a small stand-in for Cloudflare D1 built on Node's built-in SQLite (node:sqlite),
// so the real Pages Functions and the real migration files run against a real SQL database.

import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { addDays, venueNow } from "../functions/_shared.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const MIGRATIONS_DIR = path.join(ROOT, "migrations");

function toSqlValue(value) {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...params) {
    return new Statement(this.db, this.sql, params.map(toSqlValue));
  }

  async first(column) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (!row) return null;
    const plain = { ...row };
    return column ? plain[column] : plain;
  }

  async all() {
    const rows = this.db.prepare(this.sql).all(...this.params);
    return { success: true, results: rows.map((row) => ({ ...row })), meta: {} };
  }

  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) },
    };
  }
}

// The subset of the D1 API the functions use: prepare().bind().first/all/run, batch() and exec().
export function createD1(db) {
  return {
    prepare(sql) {
      return new Statement(db, sql);
    },
    async batch(statements) {
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    async exec(sql) {
      db.exec(sql);
      return { count: 0 };
    },
  };
}

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

export function applyMigrations(db, files = migrationFiles()) {
  for (const file of files) {
    db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
  }
}

export function createTestEnv(overrides = {}) {
  const db = new DatabaseSync(":memory:");
  applyMigrations(db);
  return { db, env: { DB: createD1(db), ADMIN_PASSWORD: "correct horse battery staple", ...overrides } };
}

export function seedMenu(db) {
  db.exec(readFileSync(path.join(ROOT, "seed.sql"), "utf8"));
}

// Calls a Pages Function handler the way Cloudflare would and returns status, JSON body and headers.
export async function call(handler, { env, method = "GET", url = "http://localhost/api", body, headers = {}, params = {} }) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  const pending = [];
  const response = await handler({
    request: new Request(url, init),
    env,
    params,
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

export function futureDate(days = 30) {
  return addDays(venueNow().date, days);
}

export function pastDate(days = 1) {
  return addDays(venueNow().date, -days);
}
