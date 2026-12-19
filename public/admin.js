// Admin dashboard: reservations (list, calendar, edit, status, CSV export) and the menu editor
// (add, edit, hide, reorder, delete). Texts live in admin-i18n.js, which loads first.
//
// Login uses an HttpOnly session cookie set by /api/admin/login. This script never sees or
// stores a token: the browser sends the cookie to /api/* by itself.

const SLOT_TIMES = ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00"];
const EVENT_TYPES = ["wedding", "engagement", "birthday", "anniversary", "private", "corporate", "other"];
const STATUSES = ["New", "Confirmed", "Waiting", "Completed", "Canceled"];
const ACTIVE_STATUSES = new Set(["New", "Confirmed", "Waiting"]);
const CATEGORY_ORDER = ["drinks", "small", "mains"];
const PAGE_SIZE = 25;
const VENUE_TIME_ZONE = "Europe/Tirane";
const LANGUAGE_KEY = "pellumbat-language"; // shared with the public website
const NOTIFY_KEY = "pellumbat-admin-notify";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const sessionCheck = $("[data-session-check]");
const loginPanel = $("[data-login-panel]");
const loginForm = $("[data-login-form]");
const loginNote = $("[data-login-note]");
const adminApp = $("[data-admin-app]");
const adminHero = $(".admin-hero");
const logoutButton = $("[data-logout]");
const refreshButton = $("[data-refresh]");
const adminTabs = $$("[data-admin-tab]");
const adminPanels = $$("[data-admin-panel]");
const languageToggle = $("[data-admin-language-toggle]");

const list = $("[data-reservation-list]");
const searchInput = $("[data-search]");
const statusFilter = $("[data-filter-status]");
const kindFilter = $("[data-filter-kind]");
const fromFilter = $("[data-filter-from]");
const toFilter = $("[data-filter-to]");
const allDatesButton = $("[data-all-dates]");
const notifyCheckbox = $("[data-notify]");
const csvExportButton = $("[data-csv-export]");
const viewButtons = $$("[data-view]");
const calendarContainer = $("[data-reservation-calendar]");
const calendarMonthLabel = $("[data-calendar-month]");
const calendarWeekdays = $("[data-calendar-weekdays]");
const calendarGrid = $("[data-calendar-grid]");
const calendarDayPanel = $("[data-calendar-day-panel]");
const calendarPrev = $("[data-calendar-prev]");
const calendarNext = $("[data-calendar-next]");
const pagination = $("[data-pagination]");
const pageInfo = $("[data-page-info]");
const pagePrev = $("[data-page-prev]");
const pageNext = $("[data-page-next]");
const stats = {
  new: $('[data-stat="new"]'),
  events: $('[data-stat="events"]'),
  confirmed: $('[data-stat="confirmed"]'),
  total: $('[data-stat="total"]'),
};

const editModal = $("[data-edit-modal]");
const editForm = $("[data-edit-form]");
const editTitle = $("[data-edit-title]");
const editNote = $("[data-edit-note]");
const editCancel = $("[data-edit-cancel]");
const confirmModal = $("[data-confirm-modal]");
const confirmTitle = $("[data-confirm-title]");
const confirmMessage = $("[data-confirm-message]");
const confirmCancel = $("[data-confirm-cancel]");
const confirmDelete = $("[data-confirm-delete]");

const menuForm = $("[data-menu-form]");
const menuFormMode = $("[data-menu-form-mode]");
const menuSubmit = $("[data-menu-submit]");
const menuCancelEdit = $("[data-menu-cancel-edit]");
const menuNote = $("[data-menu-note]");
const menuFilter = $("[data-menu-filter]");
const menuSearch = $("[data-menu-search]");
const adminMenuList = $("[data-admin-menu-list]");
const subcategoryOptions = $("[data-subcategory-options]");

let adminLanguage = readStored(LANGUAGE_KEY) === "en" ? "en" : "sq";
let reservations = [];
let menuItems = [];
let activeView = "list";
let currentPage = 1;
let calendarCursor = firstOfMonth(venueToday());
let selectedCalendarDate = "";
let editingReservationId = "";
let editingMenuItemId = "";
let pendingDelete = null; // { type: "reservation" | "menu", id }
let focusBeforeModal = null;
let reorderQueue = Promise.resolve();

// --- Small helpers -------------------------------------------------------------------

function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not fatal: the preference just isn't remembered.
  }
}

function adminT(key, replacements = {}, language = adminLanguage) {
  // "1 rezervim" / "1 booking": a count of exactly 1 uses the "<key>.one" text when there is one.
  const singular = Number(replacements.count) === 1 && adminTranslations.en[`${key}.one`] ? `${key}.one` : key;
  const text = adminTranslations[language]?.[singular] ?? adminTranslations.en[singular] ?? key;
  return Object.entries(replacements).reduce((value, [name, replacement]) => {
    return value.replaceAll(`{${name}}`, String(replacement));
  }, text);
}

// Server errors carry a stable code; show the matching message, or a general one.
function errorText(error, fallbackKey) {
  const key = error?.code ? `errors.${error.code}` : "";
  return key && adminTranslations.en[key] ? adminT(key) : adminT(fallbackKey);
}

function statusLabel(status) {
  return adminT(`status.${status}`);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function showNote(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

// Short, non-blocking feedback in the corner of the screen.
function toast(message, type = "info") {
  let container = $("[data-toast-container]");
  if (!container) {
    container = document.createElement("div");
    container.setAttribute("data-toast-container", "");
    container.setAttribute("role", "status");
    container.setAttribute("aria-live", "polite");
    container.className = "toast-container";
    document.body.append(container);
  }
  const element = document.createElement("div");
  element.className = `toast toast-${type}`;
  element.textContent = message;
  container.append(element);
  requestAnimationFrame(() => element.classList.add("is-visible"));
  setTimeout(() => {
    element.classList.remove("is-visible");
    setTimeout(() => element.remove(), 320);
  }, 4000);
}

// --- Dates (always in Tirana time, whatever the computer's timezone) ------------------

function venueToday() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: VENUE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function firstOfMonth(isoDate) {
  const [year, month] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

function toIsoDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// Albanian day and month names are written out: some browsers (including Chromium-based apps)
// ship without Albanian date data and would silently show English instead.
const SQ_DATES = {
  weekdays: ["e diel", "e hënë", "e martë", "e mërkurë", "e enjte", "e premte", "e shtunë"],
  weekdaysShort: ["die", "hën", "mar", "mër", "enj", "pre", "sht"],
  weekdaysHeader: ["Hën", "Mar", "Mër", "Enj", "Pre", "Sht", "Die"], // Monday first
  months: ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"],
  monthsShort: ["jan", "shk", "mar", "pri", "maj", "qer", "korr", "gush", "sht", "tet", "nën", "dhj"],
};

function formatDate(isoDate, { language = adminLanguage, weekday = "short" } = {}) {
  if (!isoDate) return adminT("reservations.noDate", {}, language);
  const date = new Date(`${isoDate}T12:00:00`);
  const long = weekday === "long";
  if (language !== "en") {
    const dayName = (long ? SQ_DATES.weekdays : SQ_DATES.weekdaysShort)[date.getDay()];
    const monthName = (long ? SQ_DATES.months : SQ_DATES.monthsShort)[date.getMonth()];
    return `${dayName}, ${date.getDate()} ${monthName} ${date.getFullYear()}`;
  }
  return new Intl.DateTimeFormat("en-GB", {
    weekday: long ? "long" : "short",
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
  }).format(date);
}

function formatMonth(date) {
  if (adminLanguage !== "en") return `${SQ_DATES.months[date.getMonth()]} ${date.getFullYear()}`;
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(date);
}

function weekdayHeaders() {
  if (adminLanguage !== "en") return SQ_DATES.weekdaysHeader;
  const format = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
  // 1 January 2024 was a Monday: seven days from there give the names in order.
  return Array.from({ length: 7 }, (_, index) => format.format(new Date(2024, 0, 1 + index)));
}

// Events have a date but no time slot; tables have both.
function formatWhen(reservation, language = adminLanguage) {
  const date = formatDate(reservation.date, { language });
  return reservation.time ? `${date}, ${reservation.time}` : date;
}

// For messages to guests, without the weekday so it reads naturally in a sentence:
// "12 qershor 2027, ora 19:00" / "12 June 2027 at 19:00".
function formatMessageWhen(reservation, language) {
  if (!reservation.date) return adminT("reservations.noDate", {}, language);
  const date = new Date(`${reservation.date}T12:00:00`);
  const day =
    language === "en"
      ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" }).format(date)
      : `${date.getDate()} ${SQ_DATES.months[date.getMonth()]} ${date.getFullYear()}`;
  if (!reservation.time) return day;
  return language === "en" ? `${day} at ${reservation.time}` : `${day}, ora ${reservation.time}`;
}

// "19 dhj, 15:19" in Tirana time, whatever the computer's timezone.
function formatTimestamp(isoString) {
  const date = new Date(isoString);
  if (!isoString || Number.isNaN(date.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: VENUE_TIME_ZONE,
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  const monthIndex = Number(parts.month) - 1;
  const month =
    adminLanguage !== "en"
      ? SQ_DATES.monthsShort[monthIndex]
      : new Intl.DateTimeFormat("en-GB", { month: "short" }).format(new Date(2024, monthIndex, 1));
  return `${parts.day} ${month}, ${parts.hour}:${parts.minute}`;
}

// --- Translations ----------------------------------------------------------------------

function applyAdminTranslations() {
  document.documentElement.lang = adminLanguage;
  $$("[data-admin-i18n]").forEach((element) => {
    element.textContent = adminT(element.dataset.adminI18n);
  });
  $$("[data-admin-i18n-placeholder]").forEach((element) => {
    element.placeholder = adminT(element.dataset.adminI18nPlaceholder);
  });
  $$("[data-admin-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", adminT(element.dataset.adminI18nAria));
  });
  // The toggle names the other language, so it is written in that language.
  languageToggle.lang = adminLanguage === "sq" ? "en" : "sq";
  fillEventTypeOptions();
  updateMenuFormMode();
}

languageToggle.addEventListener("click", () => {
  adminLanguage = adminLanguage === "sq" ? "en" : "sq";
  writeStored(LANGUAGE_KEY, adminLanguage);
  applyAdminTranslations();
  if (!adminApp.hidden) {
    renderReservationsView();
    renderMenuItems();
  }
});

// --- API --------------------------------------------------------------------------------

async function api(path, { method = "GET", body } = {}) {
  const options = { method, credentials: "same-origin", headers: {} };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.status = response.status;
    error.code = data.code || "";
    error.retryAfter = Number(response.headers.get("Retry-After")) || 0;
    if (response.status === 401 && error.code === "admin_required") handleSessionExpired();
    throw error;
  }
  return data;
}

// --- Login and session ----------------------------------------------------------------------

function setAuthenticated(authenticated) {
  sessionCheck.hidden = true;
  loginPanel.hidden = authenticated;
  adminApp.hidden = !authenticated;
  logoutButton.hidden = !authenticated;
  refreshButton.hidden = !authenticated;
  adminTabs.forEach((tab) => {
    tab.hidden = !authenticated;
  });
}

function passwordInput() {
  return loginForm.elements.namedItem("password");
}

async function checkSession() {
  try {
    const data = await api("/api/admin/session");
    setAuthenticated(Boolean(data.authenticated));
    if (data.authenticated) {
      switchAdminTab("reservations");
      await loadAll();
    } else {
      passwordInput().focus();
    }
  } catch {
    setAuthenticated(false);
    showNote(loginNote, adminT("session.error"), true);
  }
}

function clearData() {
  reservations = [];
  menuItems = [];
  list.innerHTML = "";
  adminMenuList.innerHTML = "";
  resetMenuForm();
}

// Any request answered with "admin_required" means the cookie expired: back to the login form.
function handleSessionExpired() {
  if (adminApp.hidden) return;
  closeModal(editModal);
  closeModal(confirmModal);
  clearData();
  setAuthenticated(false);
  showNote(loginNote, adminT("session.expired"), true);
  passwordInput().focus();
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  showNote(loginNote, adminT("login.checking"));
  try {
    await api("/api/admin/login", { method: "POST", body: { password: passwordInput().value } });
    loginForm.reset();
    showNote(loginNote, "");
    setAuthenticated(true);
    switchAdminTab("reservations");
    await loadAll();
  } catch (error) {
    if (error.code === "rate_limited") {
      const minutes = Math.max(1, Math.ceil((error.retryAfter || 900) / 60));
      showNote(loginNote, adminT("login.locked", { minutes }), true);
    } else {
      showNote(loginNote, errorText(error, "login.error"), true);
    }
    passwordInput().select();
  } finally {
    button.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", { method: "POST" });
  } catch (error) {
    if (error.status !== 401) {
      toast(adminT("logout.error"), "error");
      return;
    }
  }
  clearData();
  setAuthenticated(false);
  showNote(loginNote, "");
  passwordInput().focus();
});

// --- Panels -------------------------------------------------------------------------------------

function switchAdminTab(target) {
  adminPanels.forEach((panel) => {
    panel.hidden = panel.dataset.adminPanel !== target;
  });
  adminTabs.forEach((tab) => tab.setAttribute("aria-pressed", String(tab.dataset.adminTab === target)));
  adminHero.hidden = target !== "reservations";
}

adminTabs.forEach((tab) => tab.addEventListener("click", () => switchAdminTab(tab.dataset.adminTab)));

async function loadAll() {
  await Promise.all([loadReservations(), loadMenuItems()]);
}

refreshButton.addEventListener("click", loadAll);

// --- Reservations: data and filters ---------------------------------------------------------------

async function loadReservations() {
  list.innerHTML = `<p class="empty-state">${escapeHtml(adminT("reservations.loading"))}</p>`;
  try {
    const data = await api("/api/reservations");
    reservations = data.reservations || [];
    renderReservationsView();
  } catch (error) {
    if (error.status === 401) return;
    list.innerHTML = `<p class="empty-state">${escapeHtml(adminT("reservations.error"))}</p>`;
    pagination.hidden = true;
  }
}

function calendarMonthPrefix() {
  return toIsoDate(calendarCursor).slice(0, 7); // YYYY-MM
}

// The list view uses the date range; the calendar view shows the chosen day, or else the month on screen.
function getVisibleReservations() {
  const query = searchInput.value.trim().toLowerCase();
  const queryDigits = query.replace(/\D/g, "");
  const status = statusFilter.value;
  const kind = kindFilter.value;
  const from = fromFilter.value;
  const to = toFilter.value;
  const month = calendarMonthPrefix();

  return reservations.filter((reservation) => {
    if (status !== "All" && reservation.status !== status) return false;
    if (kind !== "all" && reservation.kind !== kind) return false;
    if (activeView === "calendar") {
      if (selectedCalendarDate ? reservation.date !== selectedCalendarDate : !reservation.date.startsWith(month)) {
        return false;
      }
    } else {
      if (from && reservation.date < from) return false;
      if (to && reservation.date > to) return false;
    }
    if (!query) return true;
    const text = [reservation.name, reservation.email, reservation.phone, reservation.cancellationCode, reservation.notes]
      .join(" ")
      .toLowerCase();
    if (text.includes(query)) return true;
    return queryDigits.length >= 4 && String(reservation.phone).replace(/\D/g, "").includes(queryDigits);
  });
}

function renderStats() {
  const today = venueToday();
  stats.new.textContent = reservations.filter((item) => item.status === "New").length;
  stats.events.textContent = reservations.filter(
    (item) => item.kind === "event" && ACTIVE_STATUSES.has(item.status) && item.date >= today,
  ).length;
  stats.confirmed.textContent = reservations.filter((item) => item.status === "Confirmed").length;
  stats.total.textContent = reservations.length;
}

function renderReservationsView() {
  renderStats();
  if (activeView === "calendar") renderCalendar();
  renderReservationList();
}

function resetPageAndRender() {
  currentPage = 1;
  renderReservationsView();
}

searchInput.addEventListener("input", resetPageAndRender);
[statusFilter, kindFilter, fromFilter, toFilter].forEach((control) => {
  control.addEventListener("change", resetPageAndRender);
});
allDatesButton.addEventListener("click", () => {
  fromFilter.value = "";
  toFilter.value = "";
  resetPageAndRender();
});

notifyCheckbox.checked = readStored(NOTIFY_KEY) !== "off";
notifyCheckbox.addEventListener("change", () => writeStored(NOTIFY_KEY, notifyCheckbox.checked ? "on" : "off"));

// --- Reservations: list --------------------------------------------------------------------------------

function partyLabel(reservation) {
  const key = reservation.kind === "event" ? "reservations.guestsCount" : "reservations.peopleCount";
  return adminT(key, { count: reservation.partySize });
}

function kindLabel(reservation) {
  if (reservation.kind !== "event") return adminT("reservations.table");
  const type = reservation.eventType ? ` · ${adminT(`eventType.${reservation.eventType}`)}` : "";
  return `${adminT("reservations.event")}${type}`;
}

function telHref(phone) {
  return String(phone).replace(/[^\d+]/g, "");
}

// WhatsApp needs the full international number without "+": "069 123 4567" -> "355691234567".
function whatsappNumber(phone) {
  const raw = String(phone || "").trim();
  let digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (!raw.startsWith("+")) {
    if (digits.startsWith("00")) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = `355${digits.slice(1)}`;
    else if (digits.length === 9 && digits.startsWith("6")) digits = `355${digits}`;
  }
  return digits.length >= 8 ? digits : "";
}

// A ready-to-send WhatsApp message in the guest's own language, matching the request's status.
function whatsappUrl(reservation) {
  const number = whatsappNumber(reservation.phone);
  if (!number) return "";
  const language = reservation.language === "en" ? "en" : "sq";
  const key =
    reservation.status === "Confirmed"
      ? "whatsapp.confirmed"
      : reservation.status === "Canceled"
        ? "whatsapp.canceled"
        : "whatsapp.default";
  const firstName = String(reservation.name || "").trim().split(/\s+/)[0];
  const text = adminT(key, { name: firstName, date: formatMessageWhen(reservation, language) }, language);
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

function renderReservationCard(reservation) {
  const id = escapeHtml(reservation.id);
  const whatsapp = whatsappUrl(reservation);
  const canceledBy =
    reservation.status === "Canceled" && reservation.canceledBy
      ? adminT(reservation.canceledBy === "customer" ? "reservations.canceledByGuest" : "reservations.canceledByVenue")
      : "";
  const statusOptions = STATUSES.map(
    (status) =>
      `<option value="${status}"${status === reservation.status ? " selected" : ""}>${escapeHtml(statusLabel(status))}</option>`,
  ).join("");

  return `
    <article class="reservation-card${reservation.status === "Canceled" ? " is-canceled" : ""}">
      <div class="reservation-main">
        <div>
          <p class="reservation-time">${escapeHtml(formatWhen(reservation))}</p>
          <h3>${escapeHtml(reservation.name)}</h3>
          <p>${escapeHtml(partyLabel(reservation))}</p>
        </div>
        <div class="reservation-badges">
          <span class="kind-badge kind-${escapeHtml(reservation.kind)}">${escapeHtml(kindLabel(reservation))}</span>
          <span class="status-pill status-${escapeHtml(reservation.status.toLowerCase())}">${escapeHtml(statusLabel(reservation.status))}</span>
        </div>
      </div>
      <div class="reservation-details">
        <a href="mailto:${escapeHtml(reservation.email)}">${escapeHtml(reservation.email)}</a>
        ${reservation.phone ? `<a href="tel:${escapeHtml(telHref(reservation.phone))}">${escapeHtml(reservation.phone)}</a>` : ""}
        ${whatsapp ? `<a href="${escapeHtml(whatsapp)}" target="_blank" rel="noopener noreferrer">${escapeHtml(adminT("reservations.whatsapp"))}</a>` : ""}
      </div>
      <p class="reservation-meta">
        <span>${escapeHtml(adminT("reservations.cancelCode"))}: <strong>${escapeHtml(reservation.cancellationCode)}</strong></span>
        <span>${escapeHtml(adminT("reservations.language"))}: ${reservation.language === "en" ? "English" : "Shqip"}</span>
        ${reservation.createdAt ? `<span>${escapeHtml(adminT("reservations.received", { date: formatTimestamp(reservation.createdAt) }))}</span>` : ""}
        ${canceledBy ? `<span>${escapeHtml(canceledBy)}</span>` : ""}
      </p>
      ${reservation.notes ? `<p class="reservation-notes">${escapeHtml(reservation.notes)}</p>` : ""}
      <div class="reservation-actions">
        <label class="status-control">
          ${escapeHtml(adminT("reservations.updateStatus"))}
          <select data-status="${id}">${statusOptions}</select>
        </label>
        <button class="ghost-button" type="button" data-edit-reservation="${id}">${escapeHtml(adminT("reservations.edit"))}</button>
        <button class="ghost-button danger" type="button" data-delete-reservation="${id}">${escapeHtml(adminT("reservations.delete"))}</button>
      </div>
    </article>
  `;
}

function renderReservationList() {
  const visible = getVisibleReservations();
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), pages);
  const pageItems = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  list.innerHTML = visible.length
    ? pageItems.map(renderReservationCard).join("")
    : `<p class="empty-state">${escapeHtml(adminT("reservations.none"))}</p>`;

  pagination.hidden = !visible.length;
  pageInfo.textContent = adminT("reservations.pageInfo", { page: currentPage, pages, count: visible.length });
  pagePrev.hidden = pages === 1;
  pageNext.hidden = pages === 1;
  pagePrev.disabled = currentPage <= 1;
  pageNext.disabled = currentPage >= pages;
}

function goToPage(page) {
  currentPage = page;
  renderReservationList();
  list.closest(".admin-panel").scrollIntoView({ block: "start" });
}

pagePrev.addEventListener("click", () => goToPage(currentPage - 1));
pageNext.addEventListener("click", () => goToPage(currentPage + 1));

// Re-rendering replaces the cards, so put keyboard focus back on the control that was used.
function refocus(selector) {
  list.querySelector(selector)?.focus();
}

async function updateStatus(id, status, select) {
  const reservation = reservations.find((item) => item.id === id);
  if (!reservation || reservation.status === status) return;
  const notify = notifyCheckbox.checked;
  select.disabled = true;
  try {
    const data = await api(`/api/reservations/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      body: { status, notify },
    });
    Object.assign(reservation, data.reservation);
    const emailExpected = notify && (status === "Confirmed" || status === "Canceled") && reservation.email;
    const key = data.notified
      ? "reservations.statusSavedNotified"
      : emailExpected
        ? "reservations.statusSavedNoEmail"
        : "reservations.statusSaved";
    toast(adminT(key), "success");
  } catch (error) {
    if (error.status === 401) return;
    toast(errorText(error, "reservations.updateError"), "error");
  }
  renderReservationsView();
  refocus(`[data-status="${CSS.escape(id)}"]`);
}

list.addEventListener("change", (event) => {
  const select = event.target.closest("[data-status]");
  if (select) updateStatus(select.dataset.status, select.value, select);
});

list.addEventListener("click", (event) => {
  const editButton = event.target.closest("[data-edit-reservation]");
  if (editButton) openEditModal(editButton.dataset.editReservation);
  const deleteButton = event.target.closest("[data-delete-reservation]");
  if (deleteButton) askToDelete("reservation", deleteButton.dataset.deleteReservation);
});

// --- Reservations: calendar -------------------------------------------------------------------------------

function setActiveView(view) {
  activeView = view;
  viewButtons.forEach((button) => {
    const isActive = button.dataset.view === view;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  calendarContainer.hidden = view !== "calendar";
  $$("[data-list-only]").forEach((element) => {
    element.hidden = view === "calendar";
  });
  if (view !== "calendar") selectedCalendarDate = "";
  resetPageAndRender();
}

viewButtons.forEach((button) => button.addEventListener("click", () => setActiveView(button.dataset.view)));

function renderCalendar() {
  const year = calendarCursor.getFullYear();
  const month = calendarCursor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = (calendarCursor.getDay() + 6) % 7; // weeks start on Monday
  calendarMonthLabel.textContent = formatMonth(calendarCursor);
  calendarWeekdays.innerHTML = weekdayHeaders()
    .map((name) => `<span>${escapeHtml(name)}</span>`)
    .join("");

  // Counts follow the status and type filters; with "All" statuses, canceled requests are left out.
  const status = statusFilter.value;
  const kind = kindFilter.value;
  const counts = new Map();
  const eventDays = new Set();
  for (const reservation of reservations) {
    if (status === "All" ? reservation.status === "Canceled" : reservation.status !== status) continue;
    if (kind !== "all" && reservation.kind !== kind) continue;
    counts.set(reservation.date, (counts.get(reservation.date) || 0) + 1);
    if (reservation.kind === "event") eventDays.add(reservation.date);
  }

  const today = venueToday();
  let html = "";
  for (let index = 0; index < startWeekday; index += 1) {
    html += `<div class="calendar-cell is-empty" aria-hidden="true"></div>`;
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const isoDate = toIsoDate(new Date(year, month, day));
    const count = counts.get(isoDate) || 0;
    const classes = ["calendar-cell"];
    if (count) classes.push("has-bookings");
    if (eventDays.has(isoDate)) classes.push("has-event");
    if (isoDate === today) classes.push("is-today");
    if (isoDate === selectedCalendarDate) classes.push("is-selected");
    const label = adminT("reservations.calendarCount", { date: formatDate(isoDate, { weekday: "long" }), count });
    html += `
      <button type="button" class="${classes.join(" ")}" data-calendar-day="${isoDate}" aria-pressed="${isoDate === selectedCalendarDate}" aria-label="${escapeHtml(label)}">
        <span class="calendar-day-num">${day}</span>
        ${count ? `<span class="calendar-day-count">${count}</span>` : ""}
      </button>
    `;
  }
  calendarGrid.innerHTML = html;

  calendarDayPanel.innerHTML = selectedCalendarDate
    ? `<h4>${escapeHtml(formatDate(selectedCalendarDate, { weekday: "long" }))}</h4>`
    : `<p class="admin-hint">${escapeHtml(adminT("reservations.calendarPickDay"))}</p>`;
}

function moveCalendar(months) {
  calendarCursor = new Date(calendarCursor.getFullYear(), calendarCursor.getMonth() + months, 1);
  selectedCalendarDate = "";
  resetPageAndRender();
}

calendarPrev.addEventListener("click", () => moveCalendar(-1));
calendarNext.addEventListener("click", () => moveCalendar(1));
calendarGrid.addEventListener("click", (event) => {
  const cell = event.target.closest("[data-calendar-day]");
  if (!cell) return;
  const date = cell.dataset.calendarDay;
  selectedCalendarDate = selectedCalendarDate === date ? "" : date;
  resetPageAndRender();
  calendarGrid.querySelector(`[data-calendar-day="${date}"]`)?.focus();
});

// --- Reservations: CSV export ----------------------------------------------------------------------------------

// Quotes fields per RFC 4180. A leading = + - @ (or tab / carriage return) would make Excel or
// Sheets run the cell as a formula, so such values get an apostrophe in front and stay plain text.
function csvField(value) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

csvExportButton.addEventListener("click", () => {
  const rows = getVisibleReservations();
  if (!rows.length) {
    toast(adminT("reservations.csvEmpty"));
    return;
  }
  const header = [
    "Date",
    "Time",
    "Kind",
    "EventType",
    "Name",
    "Email",
    "Phone",
    "Guests",
    "Status",
    "Language",
    "Notes",
    "CancellationCode",
    "CreatedAt",
    "CanceledBy",
  ];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.date,
        row.time,
        row.kind,
        row.eventType,
        row.name,
        row.email,
        row.phone,
        row.partySize,
        row.status,
        row.language,
        row.notes,
        row.cancellationCode,
        row.createdAt,
        row.canceledBy,
      ]
        .map(csvField)
        .join(","),
    );
  }
  // The byte-order mark makes Excel read the file as UTF-8, so ë and ç survive.
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rezervime-${venueToday()}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(adminT("reservations.csvSuccess"), "success");
});

// --- Modals -------------------------------------------------------------------------------------------------------

function openModal(modal, focusTarget) {
  focusBeforeModal = document.activeElement;
  modal.hidden = false;
  document.body.classList.add("modal-open");
  (focusTarget || modal.querySelector("input, select, textarea, button"))?.focus();
}

function closeModal(modal) {
  if (modal.hidden) return;
  modal.hidden = true;
  if (editModal.hidden && confirmModal.hidden) document.body.classList.remove("modal-open");
  if (modal === confirmModal) pendingDelete = null;
  if (modal === editModal) editingReservationId = "";
  if (focusBeforeModal && document.contains(focusBeforeModal)) focusBeforeModal.focus();
  focusBeforeModal = null;
}

function openModalElement() {
  return [confirmModal, editModal].find((modal) => !modal.hidden);
}

// Escape closes the open dialog; Tab and Shift+Tab stay inside it.
document.addEventListener("keydown", (event) => {
  const modal = openModalElement();
  if (!modal) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeModal(modal);
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = Array.from(modal.querySelectorAll("a[href], button, input, select, textarea")).filter(
    (element) => !element.disabled && !element.closest("[hidden]"),
  );
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

[editModal, confirmModal].forEach((modal) => {
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal(modal);
  });
});

// --- Reservations: edit ------------------------------------------------------------------------------------------------

function editField(name) {
  return editForm.elements.namedItem(name);
}

function fillEventTypeOptions() {
  const select = editField("eventType");
  const current = select.value;
  select.innerHTML = EVENT_TYPES.map((type) => {
    return `<option value="${type}">${escapeHtml(adminT(`eventType.${type}`))}</option>`;
  }).join("");
  if (current) select.value = current;
}

function fillTimeOptions(current) {
  const select = editField("time");
  select.innerHTML =
    `<option value="">${escapeHtml(adminT("edit.select"))}</option>` +
    SLOT_TIMES.map((time) => `<option value="${time}">${time}</option>`).join("");
  select.value = SLOT_TIMES.includes(current) ? current : "";
}

function openEditModal(id) {
  const reservation = reservations.find((item) => item.id === id);
  if (!reservation) return;
  editingReservationId = id;
  const isEvent = reservation.kind === "event";

  editTitle.textContent = `${reservation.name} · ${kindLabel(reservation)}`;
  editForm.querySelectorAll("[data-edit-kind]").forEach((field) => {
    const show = field.dataset.editKind === reservation.kind;
    field.hidden = !show;
    field.querySelectorAll("input, select").forEach((control) => {
      control.disabled = !show; // hidden fields are neither validated nor sent
    });
  });

  editField("name").value = reservation.name;
  editField("email").value = reservation.email;
  editField("phone").value = reservation.phone;
  editField("phone").required = isEvent;
  editField("date").value = reservation.date;
  editField("language").value = reservation.language;
  editField("notes").value = reservation.notes;
  if (isEvent) {
    fillEventTypeOptions();
    editField("eventType").value = reservation.eventType || "other";
    editField("guests").value = reservation.partySize;
  } else {
    fillTimeOptions(reservation.time);
    editField("partySize").value = reservation.partySize;
  }
  showNote(editNote, "");
  openModal(editModal, editField("name"));
}

editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reservation = reservations.find((item) => item.id === editingReservationId);
  if (!reservation) return;

  const body = {
    name: editField("name").value,
    email: editField("email").value,
    phone: editField("phone").value,
    date: editField("date").value,
    language: editField("language").value,
    notes: editField("notes").value,
  };
  if (reservation.kind === "event") {
    body.eventType = editField("eventType").value;
    body.guests = Number(editField("guests").value);
  } else {
    body.time = editField("time").value;
    body.partySize = Number(editField("partySize").value);
  }

  const submitButton = editForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNote(editNote, adminT("edit.saving"));
  try {
    const data = await api(`/api/reservations/${encodeURIComponent(reservation.id)}`, { method: "PATCH", body });
    Object.assign(reservation, data.reservation);
    closeModal(editModal);
    renderReservationsView();
    refocus(`[data-edit-reservation="${CSS.escape(reservation.id)}"]`);
    toast(adminT("edit.saved"), "success");
  } catch (error) {
    if (error.status !== 401) showNote(editNote, errorText(error, "edit.error"), true);
  } finally {
    submitButton.disabled = false;
  }
});

editCancel.addEventListener("click", () => closeModal(editModal));

// --- Deleting (reservations and menu items share one confirm dialog) ------------------------------------------------

function askToDelete(type, id) {
  if (type === "reservation") {
    const reservation = reservations.find((item) => item.id === id);
    if (!reservation) return;
    confirmTitle.textContent = adminT("modal.deleteReservationTitle");
    confirmMessage.textContent = adminT("modal.deleteReservation", {
      name: reservation.name,
      date: formatWhen(reservation),
    });
  } else {
    const item = menuItems.find((entry) => entry.id === id);
    if (!item) return;
    confirmTitle.textContent = adminT("modal.deleteMenuTitle");
    confirmMessage.textContent = adminT("modal.deleteMenu", { name: item.name });
  }
  // Focus starts on the safe choice, so pressing Enter by habit deletes nothing.
  openModal(confirmModal, confirmCancel);
  pendingDelete = { type, id };
}

confirmCancel.addEventListener("click", () => closeModal(confirmModal));

confirmDelete.addEventListener("click", async () => {
  if (!pendingDelete) return;
  const { type, id } = pendingDelete;
  confirmDelete.disabled = true;
  try {
    if (type === "reservation") {
      await api(`/api/reservations/${encodeURIComponent(id)}`, { method: "DELETE" });
      reservations = reservations.filter((item) => item.id !== id);
      renderReservationsView();
      toast(adminT("reservations.deleted"), "success");
    } else {
      await api(`/api/menu/${encodeURIComponent(id)}`, { method: "DELETE" });
      menuItems = menuItems.filter((item) => item.id !== id);
      if (editingMenuItemId === id) resetMenuForm();
      renderMenuItems();
      updateSubcategoryOptions();
      toast(adminT("menu.deleted"), "success");
    }
  } catch (error) {
    if (error.status !== 401) {
      toast(errorText(error, type === "reservation" ? "reservations.deleteError" : "menu.deleteError"), "error");
    }
  } finally {
    confirmDelete.disabled = false;
    closeModal(confirmModal);
  }
});

// --- Menu: data ------------------------------------------------------------------------------------------------------------

async function loadMenuItems() {
  adminMenuList.innerHTML = `<p class="empty-state">${escapeHtml(adminT("menu.loading"))}</p>`;
  try {
    const data = await api("/api/menu"); // signed in, this includes hidden items
    menuItems = data.menu || [];
    renderMenuItems();
    updateSubcategoryOptions();
    updateMenuFormMode();
  } catch (error) {
    if (error.status === 401) return;
    adminMenuList.innerHTML = `<p class="empty-state">${escapeHtml(adminT("menu.error"))}</p>`;
  }
}

// Groups items the way the public menu shows them: by category, then sub-category in order of first appearance.
function menuGroups(items) {
  const groups = [];
  for (const category of CATEGORY_ORDER) {
    const bySubcategory = new Map();
    for (const item of items.filter((entry) => entry.category === category)) {
      const key = item.subcategory || "";
      if (!bySubcategory.has(key)) bySubcategory.set(key, []);
      bySubcategory.get(key).push(item);
    }
    for (const [subcategory, groupItems] of bySubcategory) {
      groups.push({ category, subcategory, items: groupItems });
    }
  }
  return groups;
}

function renderMenuCard(item, group) {
  const id = escapeHtml(item.id);
  const index = group.items.indexOf(item);
  const classes = ["admin-menu-card"];
  if (!item.available) classes.push("is-unavailable");
  if (item.id === editingMenuItemId) classes.push("is-editing");
  return `
    <article class="${classes.join(" ")}">
      <div>
        <p class="reservation-time">${escapeHtml(item.price)}${item.available ? "" : ` · ${escapeHtml(adminT("menu.hidden"))}`}</p>
        <h4>${escapeHtml(item.name)}</h4>
        ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
        ${item.tags ? `<p class="admin-hint">${escapeHtml(item.tags)}</p>` : ""}
      </div>
      <div class="menu-card-actions">
        <div class="menu-order-buttons">
          <button class="ghost-button icon-button" type="button" data-move="-1" data-id="${id}" aria-label="${escapeHtml(adminT("menu.moveUp", { name: item.name }))}"${index === 0 ? " disabled" : ""}>↑</button>
          <button class="ghost-button icon-button" type="button" data-move="1" data-id="${id}" aria-label="${escapeHtml(adminT("menu.moveDown", { name: item.name }))}"${index === group.items.length - 1 ? " disabled" : ""}>↓</button>
        </div>
        <label class="check-control">
          <input type="checkbox" data-availability="${id}"${item.available ? " checked" : ""} />
          ${escapeHtml(adminT("menu.available"))}
        </label>
        <button class="ghost-button" type="button" data-edit-menu="${id}">${escapeHtml(adminT("menu.edit"))}</button>
        <button class="ghost-button danger" type="button" data-delete-menu="${id}">${escapeHtml(adminT("menu.delete"))}</button>
      </div>
    </article>
  `;
}

function renderMenuItems() {
  if (!menuItems.length) {
    adminMenuList.innerHTML = `<p class="empty-state">${escapeHtml(adminT("menu.none"))}</p>`;
    return;
  }
  const category = menuFilter.value;
  const query = menuSearch.value.trim().toLowerCase();
  let html = "";
  for (const group of menuGroups(menuItems)) {
    if (category !== "all" && group.category !== category) continue;
    const visible = group.items.filter((item) => {
      return !query || `${item.name} ${item.description} ${item.tags}`.toLowerCase().includes(query);
    });
    if (!visible.length) continue;
    const heading = `${adminT(`menu.${group.category}`)}${group.subcategory ? ` · ${group.subcategory}` : ""}`;
    html += `<h3 class="admin-menu-group">${escapeHtml(heading)}</h3>`;
    html += visible.map((item) => renderMenuCard(item, group)).join("");
  }
  adminMenuList.innerHTML = html || `<p class="empty-state">${escapeHtml(adminT("menu.noMatch"))}</p>`;
}

function updateSubcategoryOptions() {
  const category = menuForm.elements.namedItem("category").value;
  const names = [...new Set(menuItems.filter((item) => item.category === category && item.subcategory).map((item) => item.subcategory))];
  subcategoryOptions.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}"></option>`).join("");
}

menuFilter.addEventListener("change", renderMenuItems);
menuSearch.addEventListener("input", renderMenuItems);
menuForm.elements.namedItem("category").addEventListener("change", updateSubcategoryOptions);

// --- Menu: add and edit ------------------------------------------------------------------------------------------------------

function menuField(name) {
  return menuForm.elements.namedItem(name);
}

function updateMenuFormMode() {
  const item = menuItems.find((entry) => entry.id === editingMenuItemId);
  menuFormMode.textContent = item ? adminT("menu.editing", { name: item.name }) : adminT("menu.newItem");
  menuSubmit.textContent = adminT(item ? "menu.saveChanges" : "menu.add");
  menuCancelEdit.hidden = !item;
  menuForm.classList.toggle("is-editing", Boolean(item));
}

// After adding an item the category and sub-category stay, so several drinks can be added in a row.
function resetMenuForm({ keepGroup = false } = {}) {
  const category = menuField("category").value;
  const subcategory = menuField("subcategory").value;
  editingMenuItemId = "";
  menuForm.reset();
  if (keepGroup) {
    menuField("category").value = category;
    menuField("subcategory").value = subcategory;
  }
  updateMenuFormMode();
  updateSubcategoryOptions();
}

function startMenuEdit(id) {
  const item = menuItems.find((entry) => entry.id === id);
  if (!item) return;
  editingMenuItemId = id;
  menuField("category").value = item.category;
  menuField("subcategory").value = item.subcategory;
  menuField("name").value = item.name;
  menuField("price").value = item.price;
  menuField("tags").value = item.tags;
  menuField("description").value = item.description;
  menuField("available").checked = item.available;
  showNote(menuNote, "");
  updateMenuFormMode();
  updateSubcategoryOptions();
  renderMenuItems();
  menuForm.scrollIntoView({ behavior: "smooth", block: "start" });
  menuField("name").focus({ preventScroll: true });
}

menuForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    category: menuField("category").value,
    subcategory: menuField("subcategory").value.trim(),
    name: menuField("name").value,
    price: menuField("price").value,
    tags: menuField("tags").value,
    description: menuField("description").value,
    available: menuField("available").checked,
  };
  const editingId = editingMenuItemId;
  menuSubmit.disabled = true;
  showNote(menuNote, adminT("menu.saving"));
  try {
    if (editingId) {
      await api(`/api/menu/${encodeURIComponent(editingId)}`, { method: "PATCH", body: payload });
      resetMenuForm();
      showNote(menuNote, adminT("menu.updated"));
    } else {
      await api("/api/menu", { method: "POST", body: payload });
      resetMenuForm({ keepGroup: true });
      showNote(menuNote, adminT("menu.added"));
      menuField("name").focus();
    }
    await loadMenuItems();
  } catch (error) {
    if (error.status !== 401) showNote(menuNote, errorText(error, editingId ? "menu.updateError" : "menu.saveError"), true);
  } finally {
    menuSubmit.disabled = false;
  }
});

menuCancelEdit.addEventListener("click", () => {
  resetMenuForm();
  showNote(menuNote, "");
  renderMenuItems();
});

// --- Menu: visibility, order and delete ------------------------------------------------------------------------------------

function refocusMenu(selector) {
  adminMenuList.querySelector(selector)?.focus();
}

async function updateAvailability(id, available) {
  const item = menuItems.find((entry) => entry.id === id);
  if (!item) return;
  try {
    const data = await api(`/api/menu/${encodeURIComponent(id)}`, { method: "PATCH", body: { available } });
    Object.assign(item, data.item);
  } catch (error) {
    if (error.status === 401) return;
    toast(errorText(error, "menu.updateError"), "error");
  }
  renderMenuItems();
  refocusMenu(`[data-availability="${CSS.escape(id)}"]`);
}

// Moves an item one place within its sub-category, then saves the whole order in one request.
function moveMenuItem(id, step) {
  const groups = menuGroups(menuItems);
  const group = groups.find((entry) => entry.items.some((item) => item.id === id));
  if (!group) return;
  const index = group.items.findIndex((item) => item.id === id);
  const target = index + step;
  if (target < 0 || target >= group.items.length) return;

  const previousOrder = menuItems;
  [group.items[index], group.items[target]] = [group.items[target], group.items[index]];
  menuItems = groups.flatMap((entry) => entry.items);
  menuItems.forEach((item, position) => {
    item.position = position + 1;
  });
  renderMenuItems();
  const sameButton = adminMenuList.querySelector(`[data-move="${step}"][data-id="${CSS.escape(id)}"]`);
  (sameButton && !sameButton.disabled ? sameButton : adminMenuList.querySelector(`[data-move="${-step}"][data-id="${CSS.escape(id)}"]`))?.focus();

  // Requests go one after another, so quick clicks can't arrive out of order.
  const ids = menuItems.map((item) => item.id);
  reorderQueue = reorderQueue.then(async () => {
    try {
      await api("/api/menu/reorder", { method: "POST", body: { ids } });
    } catch (error) {
      if (error.status === 401) return;
      menuItems = previousOrder;
      renderMenuItems();
      toast(errorText(error, "menu.orderError"), "error");
    }
  });
}

adminMenuList.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-availability]");
  if (checkbox) updateAvailability(checkbox.dataset.availability, checkbox.checked);
});

adminMenuList.addEventListener("click", (event) => {
  const moveButton = event.target.closest("[data-move]");
  if (moveButton) moveMenuItem(moveButton.dataset.id, Number(moveButton.dataset.move));
  const editButton = event.target.closest("[data-edit-menu]");
  if (editButton) startMenuEdit(editButton.dataset.editMenu);
  const deleteButton = event.target.closest("[data-delete-menu]");
  if (deleteButton) askToDelete("menu", deleteButton.dataset.deleteMenu);
});

// --- Start -----------------------------------------------------------------------------------------------------------------------

fromFilter.value = venueToday(); // start with today's and upcoming requests; "All dates" shows the rest
applyAdminTranslations();
checkSession();
