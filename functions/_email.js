// Transactional email through Resend's HTTP API. The underscore prefix keeps this file out of the route table.
//
// Guests get their emails in the language they used on the website (Albanian or English);
// the venue's own notifications are in Albanian. To switch providers later only this file changes.
//
// Settings (Cloudflare Pages → Settings → Variables and Secrets):
//   RESEND_API_KEY  required to send anything; without it emails are skipped and logged
//   EMAIL_FROM      e.g. "Pellumbat e Paqes <rezervime@your-domain.al>" on a domain verified in Resend
//   OWNER_EMAIL     where new requests and customer cancellations are sent

const RESEND_ENDPOINT = "https://api.resend.com/emails";

// Resend's shared test sender. It only delivers to the email address that owns the Resend account,
// so guests will not receive anything until EMAIL_FROM uses a domain verified in Resend.
const TEST_SENDER = "Pellumbat e Paqes <onboarding@resend.dev>";

const VENUE_CONTACT = "Tel / WhatsApp: +355 686264646 · Rruga e Arbërit 1, Tiranë";

const COPY = {
  sq: {
    locale: "sq-AL",
    eventTypes: {
      wedding: "Dasmë",
      engagement: "Fejesë",
      birthday: "Ditëlindje",
      anniversary: "Përvjetor",
      private: "Festë private ose familjare",
      corporate: "Event biznesi",
      other: "Tjetër",
    },
    labels: { date: "Data", time: "Ora", guests: "Personat", event: "Eventi", notes: "Shënime" },
    receivedSubject: "Kërkesa juaj u mor – Pëllumbat e Paqes",
    thanks: (name) => `Faleminderit, ${name}.`,
    receivedTable: "Kërkesa juaj për rezervim u ruajt. Do t'ju kontaktojmë për ta konfirmuar.",
    receivedEvent:
      "Kërkesa juaj për eventin u ruajt. Ekipi do t'ju telefonojë për të folur për datën, menunë dhe detajet.",
    codeIntro: "Kodi i anulimit (ruajeni nëse dëshironi ta anuloni kërkesën më vonë):",
    cancelHint: "Për ta anuluar, përdorni këtë kod te seksioni i rezervimeve në faqen tonë:",
    confirmedSubject: "Rezervimi juaj u konfirmua – Pëllumbat e Paqes",
    confirmedTable: "Rezervimi juaj u konfirmua. Ju presim!",
    confirmedEvent: "Data e eventit tuaj u konfirmua. Ekipi do të mbajë kontakt me ju për detajet.",
    canceledSubject: "Rezervimi juaj u anulua – Pëllumbat e Paqes",
    canceledBody: "Rezervimi juaj u anulua. Nëse mendoni se është gabim, na kontaktoni me telefon ose në WhatsApp.",
    hello: (name) => `Përshëndetje, ${name}.`,
  },
  en: {
    locale: "en-GB",
    eventTypes: {
      wedding: "Wedding",
      engagement: "Engagement",
      birthday: "Birthday",
      anniversary: "Anniversary",
      private: "Private or family party",
      corporate: "Corporate event",
      other: "Other",
    },
    labels: { date: "Date", time: "Time", guests: "Guests", event: "Event", notes: "Notes" },
    receivedSubject: "We received your request – Pëllumbat e Paqes",
    thanks: (name) => `Thank you, ${name}.`,
    receivedTable: "Your reservation request was saved. We will contact you to confirm it.",
    receivedEvent: "Your event request was saved. The team will call you to talk about the date, menu and details.",
    codeIntro: "Cancellation code (keep it in case you want to cancel later):",
    cancelHint: "To cancel, use this code in the reservations section of our website:",
    confirmedSubject: "Your reservation is confirmed – Pëllumbat e Paqes",
    confirmedTable: "Your reservation is confirmed. We look forward to seeing you!",
    confirmedEvent: "Your event date is confirmed. The team will stay in touch with you about the details.",
    canceledSubject: "Your reservation was canceled – Pëllumbat e Paqes",
    canceledBody: "Your reservation was canceled. If you think this is a mistake, please call or message us on WhatsApp.",
    hello: (name) => `Hello, ${name}.`,
  },
};

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function oneLine(value) {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function copyFor(language) {
  return COPY[language === "en" ? "en" : "sq"];
}

// Albanian names are written out rather than left to Intl, whose Albanian data isn't available everywhere.
const SQ_WEEKDAYS = ["e diel", "e hënë", "e martë", "e mërkurë", "e enjte", "e premte", "e shtunë"];
const SQ_MONTHS = ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"];

export function formatDate(isoDate, language = "sq") {
  const date = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDate;
  if (language !== "en") {
    return `${SQ_WEEKDAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${SQ_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  }
  try {
    return new Intl.DateTimeFormat(copyFor(language).locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${isoDate}T12:00:00Z`));
  } catch {
    return isoDate;
  }
}

export function eventTypeLabel(eventType, language = "sq") {
  return copyFor(language).eventTypes[eventType] || eventType;
}

function detailRows(reservation, language) {
  const copy = copyFor(language);
  const rows = [];
  if (reservation.kind === "event") rows.push([copy.labels.event, eventTypeLabel(reservation.eventType, language)]);
  rows.push([copy.labels.date, formatDate(reservation.date, language)]);
  if (reservation.time) rows.push([copy.labels.time, reservation.time]);
  rows.push([copy.labels.guests, String(reservation.partySize)]);
  if (reservation.notes) rows.push([copy.labels.notes, reservation.notes]);
  return rows;
}

function detailsTable(rows) {
  return `<table style="width: 100%; border-collapse: collapse; margin: 18px 0; background: #fbf6ec; border-radius: 8px;">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding: 10px 16px; font-weight: 700; vertical-align: top;">${escapeHtml(label)}</td><td style="padding: 10px 16px;">${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>`;
}

function detailsText(rows) {
  return rows.map(([label, value]) => `${label}: ${value}`).join("\n");
}

function layout(innerHtml) {
  return `
    <div style="font-family: -apple-system, 'Segoe UI', sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #1f2522; line-height: 1.5;">
      <h1 style="font-family: Georgia, serif; font-size: 28px; margin: 0 0 12px;">Pëllumbat e Paqes</h1>
      ${innerHtml}
      <p style="margin-top: 28px; color: #657067; font-size: 14px;">${escapeHtml(VENUE_CONTACT)}</p>
    </div>
  `;
}

// Each missing setting is logged once per worker instance, not on every request.
const warned = new Set();
function warnOnce(message) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

function fromAddress(env) {
  if (env.EMAIL_FROM) return env.EMAIL_FROM;
  warnOnce("EMAIL_FROM is not set: using Resend's test sender, which only delivers to the Resend account owner.");
  return TEST_SENDER;
}

async function send(env, payload) {
  if (!env.RESEND_API_KEY) {
    warnOnce("RESEND_API_KEY is not set: emails are skipped.");
    return { skipped: true };
  }
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: fromAddress(env), ...payload, subject: oneLine(payload.subject) }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      console.error(`Resend API error ${response.status}: ${text}`);
      return { error: text || `HTTP ${response.status}` };
    }
    return await response.json();
  } catch (error) {
    // An email problem must never break a booking, so failures are logged, not thrown.
    console.error("Email send failed:", error);
    return { error: String(error) };
  }
}

// --- Guest emails -------------------------------------------------------------------

function receivedEmail(reservation, origin) {
  const language = reservation.language;
  const copy = copyFor(language);
  const rows = detailRows(reservation, language);
  const intro = reservation.kind === "event" ? copy.receivedEvent : copy.receivedTable;
  const link = `${origin}/#reserve`;
  return {
    to: reservation.email,
    subject: copy.receivedSubject,
    html: layout(`
      <p>${escapeHtml(copy.thanks(reservation.name))}</p>
      <p>${escapeHtml(intro)}</p>
      ${detailsTable(rows)}
      <p>${escapeHtml(copy.codeIntro)}</p>
      <p style="font-family: Consolas, monospace; font-size: 22px; letter-spacing: 3px; padding: 12px 16px; background: #1f2522; color: #fffaf0; border-radius: 8px; display: inline-block;">${escapeHtml(reservation.cancellationCode)}</p>
      <p style="font-size: 14px; color: #657067;">${escapeHtml(copy.cancelHint)} <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>
    `),
    text: `${copy.thanks(reservation.name)}\n\n${intro}\n\n${detailsText(rows)}\n\n${copy.codeIntro} ${reservation.cancellationCode}\n${copy.cancelHint} ${link}\n\n${VENUE_CONTACT}`,
  };
}

function statusEmail(reservation) {
  const language = reservation.language;
  const copy = copyFor(language);
  const rows = detailRows(reservation, language);
  const confirmed = reservation.status === "Confirmed";
  const body = confirmed
    ? reservation.kind === "event"
      ? copy.confirmedEvent
      : copy.confirmedTable
    : copy.canceledBody;
  return {
    to: reservation.email,
    subject: confirmed ? copy.confirmedSubject : copy.canceledSubject,
    html: layout(`
      <p>${escapeHtml(copy.hello(reservation.name))}</p>
      <p>${escapeHtml(body)}</p>
      ${detailsTable(rows)}
    `),
    text: `${copy.hello(reservation.name)}\n\n${body}\n\n${detailsText(rows)}\n\n${VENUE_CONTACT}`,
  };
}

// --- Venue emails (Albanian) ------------------------------------------------------------

function ownerRows(reservation) {
  const rows = [
    ["Lloji", reservation.kind === "event" ? `Event: ${eventTypeLabel(reservation.eventType, "sq")}` : "Tavolinë"],
    ["Emri", reservation.name],
    ["Email", reservation.email],
  ];
  if (reservation.phone) rows.push(["Telefon", reservation.phone]);
  rows.push(["Data", formatDate(reservation.date, "sq")]);
  if (reservation.time) rows.push(["Ora", reservation.time]);
  rows.push(["Personat", String(reservation.partySize)]);
  rows.push(["Gjuha", reservation.language === "en" ? "Anglisht" : "Shqip"]);
  if (reservation.notes) rows.push(["Shënime", reservation.notes]);
  rows.push(["Kodi i anulimit", reservation.cancellationCode]);
  return rows;
}

function ownerNewRequestEmail(reservation, { origin, sameDayEvents }) {
  const rows = ownerRows(reservation);
  const subject =
    reservation.kind === "event"
      ? `Kërkesë e re për event (${eventTypeLabel(reservation.eventType, "sq")}): ${reservation.name} – ${reservation.date}`
      : `Rezervim i ri: ${reservation.name} – ${reservation.date} ${reservation.time}`;
  const warning =
    sameDayEvents > 0
      ? `Kujdes: për këtë datë ka edhe ${sameDayEvents} kërkesë/a të tjera aktive për event.`
      : "";
  return {
    reply_to: reservation.email,
    subject,
    html: layout(`
      <h2 style="margin: 0 0 12px;">${escapeHtml(reservation.kind === "event" ? "Kërkesë e re për event" : "Kërkesë e re për rezervim")}</h2>
      ${warning ? `<p style="padding: 10px 14px; background: #fde8e4; border-radius: 8px; color: #8a2f21;"><b>${escapeHtml(warning)}</b></p>` : ""}
      ${detailsTable(rows)}
      <p><a href="${escapeHtml(`${origin}/admin`)}">Hape në panelin e adminit</a></p>
    `),
    text: `${subject}\n\n${warning ? `${warning}\n\n` : ""}${detailsText(rows)}\n\n${origin}/admin`,
  };
}

function ownerCancellationEmail(reservation, origin) {
  const rows = ownerRows(reservation);
  const subject = `Anulim nga klienti: ${reservation.name} – ${reservation.date}${reservation.time ? ` ${reservation.time}` : ""}`;
  return {
    reply_to: reservation.email,
    subject,
    html: layout(`
      <h2 style="margin: 0 0 12px;">Klienti e anuloi kërkesën</h2>
      ${detailsTable(rows)}
      <p><a href="${escapeHtml(`${origin}/admin`)}">Hape në panelin e adminit</a></p>
    `),
    text: `${subject}\n\n${detailsText(rows)}\n\n${origin}/admin`,
  };
}

// --- Public API ---------------------------------------------------------------------------
// Every function resolves (never rejects), so callers can hand the promise to waitUntil().

export async function sendReservationEmails(reservation, env, { origin, sameDayEvents = 0 } = {}) {
  const tasks = [send(env, receivedEmail(reservation, origin))];
  if (env.OWNER_EMAIL) {
    tasks.push(send(env, { ...ownerNewRequestEmail(reservation, { origin, sameDayEvents }), to: env.OWNER_EMAIL }));
  }
  return Promise.all(tasks);
}

export async function sendStatusEmail(reservation, env) {
  if (!["Confirmed", "Canceled"].includes(reservation.status)) return { skipped: true };
  return send(env, statusEmail(reservation));
}

export async function sendCancellationNotice(reservation, env, { origin } = {}) {
  if (!env.OWNER_EMAIL) return { skipped: true };
  return send(env, { ...ownerCancellationEmail(reservation, origin), to: env.OWNER_EMAIL });
}
