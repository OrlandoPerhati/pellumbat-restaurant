-- Event enquiries, per-customer language, numeric party sizes, menu sub-categories,
-- one shared rate-limit table, hashed admin sessions and database-level checks.

-- Reservations ---------------------------------------------------------------
-- A request is either a table booking ("table") or an event enquiry ("event": wedding, engagement, ...).
ALTER TABLE reservations ADD COLUMN kind TEXT NOT NULL DEFAULT 'table';
ALTER TABLE reservations ADD COLUMN event_type TEXT NOT NULL DEFAULT '';
ALTER TABLE reservations ADD COLUMN party_size INTEGER NOT NULL DEFAULT 0;
-- Language the guest used on the website, so emails reach them in Albanian or English.
ALTER TABLE reservations ADD COLUMN language TEXT NOT NULL DEFAULT 'sq';

-- Older rows stored the party as text such as "4 guests" or "7+ guests". SQLite's CAST keeps the leading number.
UPDATE reservations SET party_size = CAST(party AS INTEGER);

CREATE INDEX IF NOT EXISTS idx_reservations_slot ON reservations(date, time);

-- Menu -----------------------------------------------------------------------
-- Sub-categories (Kafeteri, Freskuese, Birrë, Pije Vendi) used to be "the first tag".
-- They now have their own column; the first tag of each drink moves there.
ALTER TABLE menu_items ADD COLUMN subcategory TEXT NOT NULL DEFAULT '';

UPDATE menu_items
SET
  subcategory = TRIM(CASE WHEN INSTR(tags, ',') > 0 THEN SUBSTR(tags, 1, INSTR(tags, ',') - 1) ELSE tags END),
  tags = TRIM(CASE WHEN INSTR(tags, ',') > 0 THEN SUBSTR(tags, INSTR(tags, ',') + 1) ELSE '' END)
WHERE category = 'drinks' AND TRIM(tags) <> '';

-- Admin sessions --------------------------------------------------------------
-- Sessions now store a SHA-256 hash of the token instead of the token itself, so a leaked
-- backup cannot be used to log in. Existing sessions are dropped; admins simply log in again.
DELETE FROM sessions;

-- Rate limits -----------------------------------------------------------------
-- One table for every attempt limit: admin login, cancellation codes and booking spam.
-- Keys look like "login:203.0.113.7" or "cancel-email:guest@example.com".
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  first_attempt_at INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);

DROP TABLE IF EXISTS login_attempts;

-- Database-level checks ---------------------------------------------------------
-- SQLite cannot add CHECK constraints to an existing table without rebuilding it, so these
-- triggers reject invalid values instead. Existing rows are left untouched.
CREATE TRIGGER IF NOT EXISTS reservations_check_insert
BEFORE INSERT ON reservations
WHEN NEW.status NOT IN ('New', 'Confirmed', 'Waiting', 'Completed', 'Canceled')
  OR NEW.kind NOT IN ('table', 'event')
  OR NEW.language NOT IN ('sq', 'en')
BEGIN
  SELECT RAISE(ABORT, 'invalid reservation status, kind or language');
END;

CREATE TRIGGER IF NOT EXISTS reservations_check_update
BEFORE UPDATE OF status, kind, language ON reservations
WHEN NEW.status NOT IN ('New', 'Confirmed', 'Waiting', 'Completed', 'Canceled')
  OR NEW.kind NOT IN ('table', 'event')
  OR NEW.language NOT IN ('sq', 'en')
BEGIN
  SELECT RAISE(ABORT, 'invalid reservation status, kind or language');
END;

CREATE TRIGGER IF NOT EXISTS menu_items_check_insert
BEFORE INSERT ON menu_items
WHEN NEW.category NOT IN ('small', 'mains', 'drinks')
BEGIN
  SELECT RAISE(ABORT, 'invalid menu category');
END;

CREATE TRIGGER IF NOT EXISTS menu_items_check_update
BEFORE UPDATE OF category ON menu_items
WHEN NEW.category NOT IN ('small', 'mains', 'drinks')
BEGIN
  SELECT RAISE(ABORT, 'invalid menu category');
END;
