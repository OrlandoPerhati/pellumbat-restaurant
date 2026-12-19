// Public website behaviour: translations, menu, booking form, gallery, slideshow and small UI touches.
// `translations` comes from i18n.js, which loads before this file.

const header = document.querySelector("[data-header]");
const nav = document.querySelector("[data-nav]");
const navToggle = document.querySelector(".nav-toggle");
const languageToggle = document.querySelector("[data-language-toggle]");
const menuTabsContainer = document.querySelector(".menu-tabs");
const tabs = Array.from(document.querySelectorAll("[data-menu-tab]"));
const menuList = document.querySelector("[data-menu-list]");
const reserveForm = document.querySelector("[data-reserve-form]");
const formNote = document.querySelector("[data-form-note]");
const cancelForm = document.querySelector("[data-cancel-form]");
const cancelNote = document.querySelector("[data-cancel-note]");
const reserveDate = document.querySelector("[data-reserve-date]");
const timeSelect = document.querySelector("[data-time-select]");
const phoneInput = document.querySelector("[data-phone-input]");
const notesInput = document.querySelector("[data-notes-input]");
const kindInputs = Array.from(document.querySelectorAll("[data-kind-input]"));
const kindFields = Array.from(document.querySelectorAll("[data-kind-field]"));
const heroSection = document.querySelector(".hero");
const heroSlideshow = document.querySelector("[data-hero-slideshow]");
const heroPause = document.querySelector("[data-hero-pause]");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const VENUE_TIME_ZONE = "Europe/Tirane";
const MAX_BOOKING_DAYS_AHEAD = 730;
const MAP_EMBED_URL =
  "https://www.google.com/maps?q=" +
  encodeURIComponent("Pëllumbat e Paqes, Rruga e Arbërit 1, Tiranë, Albania") +
  "&output=embed";
// Cloudflare's public test key: always passes. Used on localhost, where the real key isn't allowed.
const TURNSTILE_TEST_SITEKEY = "1x00000000000000000000AA";
const IS_LOCAL_HOST = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

let menuItems = [];
let menuLoaded = false;
let activeMenuCategory = tabs[0]?.dataset.menuTab || "drinks";
let currentLanguage = readStoredLanguage();
let turnstileWidgetId = null;

const tabIndicator = document.createElement("span");
tabIndicator.className = "tab-indicator";
tabIndicator.setAttribute("aria-hidden", "true");
menuTabsContainer.prepend(tabIndicator);

// --- Language ------------------------------------------------------------------

function readStoredLanguage() {
  try {
    return localStorage.getItem("pellumbat-language") === "en" ? "en" : "sq";
  } catch {
    return "sq"; // storage can be blocked in private modes
  }
}

function storeLanguage(language) {
  try {
    localStorage.setItem("pellumbat-language", language);
  } catch {
    // Not fatal: the choice just won't be remembered.
  }
}

function t(key, replacements = {}) {
  // "1 vend i lirë" / "1 seat left": a count of exactly 1 uses the "<key>.one" text when there is one.
  const singular = Number(replacements.count) === 1 && translations.en[`${key}.one`] ? `${key}.one` : key;
  const text = translations[currentLanguage]?.[singular] ?? translations.en[singular] ?? key;
  return Object.entries(replacements).reduce((value, [name, replacement]) => {
    return value.replaceAll(`{${name}}`, replacement);
  }, text);
}

function hasTranslation(key) {
  return Boolean(translations[currentLanguage]?.[key] || translations.en[key]);
}

// Server errors carry a stable code; show the matching message in the visitor's language.
function errorMessage(result, fallbackKey) {
  const key = result?.code ? `errors.${result.code}` : "";
  return key && hasTranslation(key) ? t(key) : t(fallbackKey);
}

function applyTranslations() {
  document.documentElement.lang = currentLanguage;
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.setAttribute("placeholder", t(element.dataset.i18nPlaceholder));
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAria));
  });
  document.querySelectorAll("[data-i18n-alt]").forEach((element) => {
    element.setAttribute("alt", t(element.dataset.i18nAlt));
  });
  // The toggle names the other language, so it is written in that language.
  languageToggle.lang = currentLanguage === "sq" ? "en" : "sq";
  updateNotesPlaceholder();
  updatePauseButton();
  updateGalleryLabels();
  renderMenu();
  positionTabIndicator();
  loadAvailability();
}

languageToggle.addEventListener("click", () => {
  currentLanguage = currentLanguage === "sq" ? "en" : "sq";
  storeLanguage(currentLanguage);
  applyTranslations();
});

// --- Helpers ---------------------------------------------------------------------

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// "Birrë" -> "birre": the same rule the server uses for ids, used here to find banner images.
function slugify(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Today's date in Tirana (YYYY-MM-DD), whatever timezone the visitor's device uses.
function venueToday() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: VENUE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function addDays(isoDate, days) {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// Slot times are stored as 24-hour "HH:MM", which is how both Albanian and British English write them.
// (Formatting them with Intl would turn into "07:00 PM" in browsers that lack Albanian locale data.)
function formatTime(time) {
  return time;
}

function showNote(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

// --- Menu ---------------------------------------------------------------------------

function renderMenuItemHtml(item, index) {
  const tags = String(item.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const tagsHtml = tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join("");
  // Items with only a name and a price (most drinks) get a slim card.
  const compact = !item.description && !tagsHtml;
  // The stagger stops after a few cards, so long lists never wait seconds to appear.
  const delay = Math.min(index, 8) * 40;
  return `
    <article class="menu-item${compact ? " is-compact" : ""}" data-delay="${delay}">
      <div>
        <div class="menu-item-heading">
          <h3>${escapeHtml(item.name)}</h3>
          <strong>${escapeHtml(item.price)}</strong>
        </div>
        ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}
        ${tagsHtml ? `<div class="menu-tags">${tagsHtml}</div>` : ""}
      </div>
    </article>
  `;
}

function renderMenu() {
  if (!menuLoaded) {
    menuList.innerHTML = `<p class="empty-state">${escapeHtml(t("menu.loading"))}</p>`;
    return;
  }

  const visible = menuItems.filter((item) => item.category === activeMenuCategory && item.available);
  if (!visible.length) {
    menuList.innerHTML = `<p class="empty-state">${escapeHtml(t("menu.empty"))}</p>`;
    return;
  }

  // Items with a sub-category (Kafeteri, Birrë, ...) are grouped under a banner with that name.
  const groups = new Map();
  for (const item of visible) {
    const key = item.subcategory || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }

  let html = "";
  let index = 0;
  for (const [subcategory, items] of groups) {
    if (subcategory) {
      // Banner photos follow a naming rule: "Pije Vendi" -> /assets/categories/pije-vendi.webp.
      // Without a matching photo the banner simply shows its dark background.
      html += `
        <div class="menu-group-banner" data-banner="/assets/categories/${slugify(subcategory)}.webp">
          <h3>${escapeHtml(subcategory)}</h3>
        </div>
      `;
    }
    html += items.map((item) => renderMenuItemHtml(item, index++)).join("");
  }
  menuList.innerHTML = html;

  // Styles are set through the DOM (not inline attributes), which keeps the Content Security Policy strict.
  menuList.querySelectorAll("[data-banner]").forEach((banner) => {
    banner.style.backgroundImage = `url("${banner.dataset.banner}")`;
  });
  menuList.querySelectorAll("[data-delay]").forEach((card) => {
    card.style.setProperty("--enter-delay", `${card.dataset.delay}ms`);
  });
}

function positionTabIndicator() {
  const activeTab = menuTabsContainer.querySelector(".tab.is-active");
  if (!activeTab) return;
  tabIndicator.style.transform = `translateX(${activeTab.offsetLeft}px)`;
  tabIndicator.style.width = `${activeTab.offsetWidth}px`;
}

function selectTab(tab, { focus = false } = {}) {
  activeMenuCategory = tab.dataset.menuTab;
  tabs.forEach((item) => {
    const isActive = item === tab;
    item.classList.toggle("is-active", isActive);
    item.setAttribute("aria-selected", String(isActive));
    item.tabIndex = isActive ? 0 : -1;
  });
  menuList.setAttribute("aria-labelledby", tab.id);
  if (focus) tab.focus();
  positionTabIndicator();
  renderMenu();
}

// Hides categories that have nothing to show and makes sure the selected tab is a visible one.
function updateTabVisibility() {
  tabs.forEach((tab) => {
    tab.hidden = !menuItems.some((item) => item.category === tab.dataset.menuTab && item.available);
  });
  const visibleTabs = tabs.filter((tab) => !tab.hidden);
  const active = tabs.find((tab) => tab.dataset.menuTab === activeMenuCategory);
  if (visibleTabs.length && (!active || active.hidden)) selectTab(visibleTabs[0]);
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => selectTab(tab));
});

// Arrow keys, Home and End move between tabs, as screen-reader users expect from a tab list.
menuTabsContainer.addEventListener("keydown", (event) => {
  const visibleTabs = tabs.filter((tab) => !tab.hidden);
  const index = visibleTabs.indexOf(document.activeElement);
  if (index === -1) return;
  const targets = {
    ArrowRight: visibleTabs[(index + 1) % visibleTabs.length],
    ArrowLeft: visibleTabs[(index - 1 + visibleTabs.length) % visibleTabs.length],
    Home: visibleTabs[0],
    End: visibleTabs[visibleTabs.length - 1],
  };
  const next = targets[event.key];
  if (!next) return;
  event.preventDefault();
  selectTab(next, { focus: true });
});

window.addEventListener("resize", positionTabIndicator, { passive: true });
window.addEventListener("load", positionTabIndicator);

async function loadMenu() {
  try {
    const response = await fetch("/api/menu");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    menuItems = data.menu || [];
    menuLoaded = true;
    updateTabVisibility();
    renderMenu();
    positionTabIndicator();
  } catch {
    menuLoaded = true;
    menuList.innerHTML = `<p class="empty-state">${escapeHtml(t("menu.error"))}</p>`;
  }
}

// --- Booking form ------------------------------------------------------------------------

function currentKind() {
  return kindInputs.find((input) => input.checked)?.value === "table" ? "table" : "event";
}

// Shows the fields for the chosen kind. Hidden fields are also disabled, so the browser
// neither validates them nor sends them.
function applyKind() {
  const kind = currentKind();
  kindFields.forEach((field) => {
    const show = field.dataset.kindField === kind;
    field.hidden = !show;
    field.querySelectorAll("input, select, textarea").forEach((control) => {
      control.disabled = !show;
    });
  });
  phoneInput.required = kind === "event";
  updateNotesPlaceholder();
  loadAvailability();
}

function setKind(kind) {
  const input = kindInputs.find((item) => item.value === kind);
  if (!input) return;
  input.checked = true;
  applyKind();
}

function updateNotesPlaceholder() {
  notesInput.placeholder = t(currentKind() === "event" ? "form.notesPlaceholderEvent" : "form.notesPlaceholder");
}

kindInputs.forEach((input) => input.addEventListener("change", applyKind));
document.querySelectorAll("[data-book-kind]").forEach((link) => {
  link.addEventListener("click", () => setKind(link.dataset.bookKind));
});

reserveDate.min = venueToday();
reserveDate.max = addDays(reserveDate.min, MAX_BOOKING_DAYS_AHEAD);

// Shows the free seats per time slot for the chosen date (table bookings only).
async function loadAvailability() {
  const date = reserveDate.value;
  if (currentKind() !== "table" || !date) return;

  const selected = timeSelect.value;
  try {
    const response = await fetch(`/api/availability?date=${encodeURIComponent(date)}`);
    if (!response.ok) return;
    const data = await response.json();
    timeSelect.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = t("form.select");
    timeSelect.append(placeholder);
    data.slots.forEach((slot) => {
      const option = document.createElement("option");
      option.value = slot.time;
      option.disabled = !slot.available;
      option.textContent = slot.available
        ? t("availability.seatsLeft", { time: formatTime(slot.time), count: slot.seatsLeft })
        : t("availability.full", { time: formatTime(slot.time) });
      timeSelect.append(option);
    });
    const stillFree = data.slots.some((slot) => slot.time === selected && slot.available);
    timeSelect.value = stillFree ? selected : "";
  } catch {
    // Availability is a convenience: without it the server still checks capacity on submit.
  }
}

reserveDate.addEventListener("change", loadAvailability);

// Turnstile renders explicitly (see the script tag in index.html), so localhost can use the test key.
window.onTurnstileLoad = function onTurnstileLoad() {
  const container = reserveForm.querySelector(".cf-turnstile");
  if (!container || !window.turnstile) return;
  turnstileWidgetId = window.turnstile.render(container, {
    sitekey: IS_LOCAL_HOST ? TURNSTILE_TEST_SITEKEY : container.dataset.sitekey,
    theme: "light",
    size: "flexible",
  });
};

function resetTurnstile() {
  if (window.turnstile && turnstileWidgetId !== null) window.turnstile.reset(turnstileWidgetId);
}

reserveForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(reserveForm).entries());
  payload.kind = currentKind();
  payload.language = currentLanguage;

  // Turnstile adds a hidden "cf-turnstile-response" field once the visitor passes the check.
  // On localhost the server skips the check, so local testing works even without the widget.
  if (!payload["cf-turnstile-response"] && !IS_LOCAL_HOST) {
    showNote(formNote, t("form.verifyWait"), true);
    return;
  }

  const submitButton = reserveForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  showNote(formNote, t("form.sending"));

  try {
    const response = await fetch("/api/reservations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error("Request failed"), { result });

    const name = String(payload.name || "").trim().split(/\s+/)[0];
    const code = result.reservation?.cancellationCode || "";
    // The message stays on screen: it holds the cancellation code the guest may want to note down.
    showNote(formNote, t(payload.kind === "event" ? "form.successEvent" : "form.success", { name, code }));
    reserveForm.reset();
    setKind(payload.kind);
  } catch (error) {
    showNote(formNote, errorMessage(error.result, "form.error"), true);
    if (error.result?.code === "slot_full") loadAvailability();
  } finally {
    // Turnstile tokens are single-use, so every attempt needs a fresh one.
    resetTurnstile();
    submitButton.disabled = false;
  }
});

cancelForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(cancelForm).entries());
  showNote(cancelNote, t("cancel.sending"));

  try {
    const response = await fetch("/api/reservations/cancel", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error("Request failed"), { result });

    showNote(cancelNote, t("cancel.success"));
    cancelForm.reset();
    loadAvailability();
  } catch (error) {
    showNote(cancelNote, errorMessage(error.result, "cancel.error"), true);
  }
});

// Hides the cancel form by default; the toggle expands and collapses it.
const cancelToggle = document.querySelector("[data-cancel-toggle]");
cancelToggle.addEventListener("click", () => {
  const opening = cancelForm.hidden;
  cancelForm.hidden = !opening;
  cancelToggle.setAttribute("aria-expanded", String(opening));
  cancelToggle.classList.toggle("is-open", opening);
  if (opening) cancelForm.querySelector("input")?.focus();
});

// --- Header and navigation ------------------------------------------------------------

const updateHeader = () => {
  header.classList.toggle("is-scrolled", window.scrollY > 12);
};
updateHeader();
window.addEventListener("scroll", updateHeader, { passive: true });

function setNavOpen(open) {
  nav.classList.toggle("is-open", open);
  document.body.classList.toggle("nav-open", open);
  header.classList.toggle("is-open", open);
  navToggle.setAttribute("aria-expanded", String(open));
}

navToggle.addEventListener("click", () => setNavOpen(!nav.classList.contains("is-open")));
nav.addEventListener("click", (event) => {
  if (event.target.matches("a")) setNavOpen(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && nav.classList.contains("is-open")) {
    setNavOpen(false);
    navToggle.focus();
  }
});

// --- Reveal on scroll ---------------------------------------------------------------------

const revealTargets = document.querySelectorAll(
  ".section-heading, .gallery-grid figure, .events-section > div, .reviews-card, .feature-copy, .feature-grid article, .visit-layout > *, .reserve-copy, .reserve-form, .food-moments article, .quick-info > div",
);
revealTargets.forEach((element) => element.classList.add("reveal"));

if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
  );
  revealTargets.forEach((element) => revealObserver.observe(element));
} else {
  revealTargets.forEach((element) => element.classList.add("is-visible"));
}

// --- Hero: parallax and slideshow ------------------------------------------------------------

let lastScrollY = 0;
let parallaxQueued = false;

function applyHeroParallax() {
  parallaxQueued = false;
  if (!heroSlideshow || reduceMotion.matches) return;
  if (lastScrollY < window.innerHeight) {
    heroSlideshow.style.transform = `translate3d(0, ${lastScrollY * 0.12}px, 0) scale(1.18)`;
  }
}

if (heroSlideshow && !reduceMotion.matches) {
  heroSlideshow.style.transform = "scale(1.18)";
}

window.addEventListener(
  "scroll",
  () => {
    lastScrollY = window.scrollY;
    if (!parallaxQueued) {
      parallaxQueued = true;
      requestAnimationFrame(applyHeroParallax);
    }
  },
  { passive: true },
);

const slides = heroSlideshow ? Array.from(heroSlideshow.querySelectorAll("img")) : [];
let slideshowPaused = false;

function updatePauseButton() {
  if (!heroPause) return;
  heroPause.setAttribute("aria-pressed", String(slideshowPaused));
  heroPause.setAttribute("aria-label", t(slideshowPaused ? "hero.play" : "hero.pause"));
  heroPause.classList.toggle("is-paused", slideshowPaused);
}

// Crossfades every 7 seconds. Skipped entirely for visitors who prefer reduced motion,
// in which case the other photos are never downloaded.
if (slides.length > 1 && !reduceMotion.matches) {
  let activeIndex = 0;
  let hovering = false;

  // The first photo loads with the page; the rest wait until everything else has loaded.
  const loadRemainingSlides = () => {
    slides.forEach((image) => {
      if (image.dataset.src) {
        image.src = image.dataset.src;
        image.removeAttribute("data-src");
      }
    });
  };
  if (document.readyState === "complete") loadRemainingSlides();
  else window.addEventListener("load", loadRemainingSlides, { once: true });

  heroPause.hidden = false;
  heroPause.addEventListener("click", () => {
    slideshowPaused = !slideshowPaused;
    updatePauseButton();
  });
  heroSection.addEventListener("mouseenter", () => (hovering = true));
  heroSection.addEventListener("mouseleave", () => (hovering = false));

  setInterval(() => {
    if (slideshowPaused || hovering || document.hidden) return;
    const nextIndex = (activeIndex + 1) % slides.length;
    const next = slides[nextIndex];
    if (!next.complete || next.naturalWidth === 0) return; // not downloaded yet: try again next tick
    slides[activeIndex].classList.remove("is-active");
    next.classList.add("is-active");
    activeIndex = nextIndex;
  }, 7000);
}

// --- Animated counter -------------------------------------------------------------------------
// [data-counter="N"] counts from 0 to N once it scrolls into view; the unit comes from the translations.

function runCounter(element) {
  const target = Number(element.dataset.counter || 0);
  const suffix = () => t(element.dataset.counterSuffixKey || "");
  if (!target || reduceMotion.matches) {
    element.textContent = `${target}${suffix()}`;
    return;
  }
  const duration = 1400;
  const start = performance.now();
  function tick(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    element.textContent = `${Math.round(target * eased)}${suffix()}`;
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

const counterTargets = document.querySelectorAll("[data-counter]");
if ("IntersectionObserver" in window && counterTargets.length) {
  const counterObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          runCounter(entry.target);
          counterObserver.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.6 },
  );
  counterTargets.forEach((element) => counterObserver.observe(element));
}

// --- Phone booking bar ----------------------------------------------------------------------
// Hidden over the hero (it has the same button) and while the booking form is on screen, where it would
// only cover the fields.

const reserveBar = document.querySelector(".mobile-reserve-bar");
const reserveBarCovers = [document.querySelector(".hero"), document.querySelector("#reserve")].filter(Boolean);
if (reserveBar && reserveBarCovers.length && "IntersectionObserver" in window) {
  const onScreen = new Set();
  const reserveBarObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => (entry.isIntersecting ? onScreen.add(entry.target) : onScreen.delete(entry.target)));
    const hidden = onScreen.size > 0;
    reserveBar.classList.toggle("is-hidden", hidden);
    document.body.classList.toggle("reserve-bar-hidden", hidden);
  });
  reserveBarCovers.forEach((element) => reserveBarObserver.observe(element));
}

// --- Scroll-to-top button -----------------------------------------------------------------------

const scrollTopButton = document.querySelector("[data-scroll-top]");
const updateScrollTop = () => {
  scrollTopButton.hidden = window.scrollY <= window.innerHeight * 0.6;
};
updateScrollTop();
window.addEventListener("scroll", updateScrollTop, { passive: true });
scrollTopButton.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: reduceMotion.matches ? "auto" : "smooth" });
  document.querySelector("#top").focus({ preventScroll: true });
});

// --- Gallery lightbox ------------------------------------------------------------------------------

const lightbox = document.querySelector("[data-lightbox]");
const lightboxImg = document.querySelector("[data-lightbox-img]");
const lightboxCaption = document.querySelector("[data-lightbox-caption]");
const lightboxClose = document.querySelector("[data-lightbox-close]");
const galleryFigures = Array.from(document.querySelectorAll(".gallery-grid figure"));
let focusBeforeLightbox = null;

function updateGalleryLabels() {
  galleryFigures.forEach((figure) => {
    const caption = figure.querySelector("img")?.alt || figure.querySelector("figcaption")?.textContent || "";
    figure.setAttribute("aria-label", t("gallery.open", { caption }));
  });
}

function openLightbox(src, alt, caption) {
  focusBeforeLightbox = document.activeElement;
  lightboxImg.src = src;
  lightboxImg.alt = alt || "";
  lightboxCaption.textContent = caption || "";
  lightbox.hidden = false;
  document.body.style.overflow = "hidden";
  lightboxClose.focus();
}

function closeLightbox() {
  lightbox.hidden = true;
  lightboxImg.removeAttribute("src");
  document.body.style.overflow = "";
  focusBeforeLightbox?.focus();
}

galleryFigures.forEach((figure) => {
  figure.tabIndex = 0;
  figure.setAttribute("role", "button");
  figure.addEventListener("click", () => {
    const image = figure.querySelector("img");
    if (!image) return;
    openLightbox(image.currentSrc || image.src, image.alt, figure.querySelector("figcaption")?.textContent);
  });
  figure.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      figure.click();
    }
  });
});

lightboxClose.addEventListener("click", closeLightbox);
lightbox.addEventListener("click", (event) => {
  if (event.target === lightbox) closeLightbox();
});
document.addEventListener("keydown", (event) => {
  if (lightbox.hidden) return;
  if (event.key === "Escape") closeLightbox();
  // The close button is the only control inside the dialog, so Tab keeps focus there.
  if (event.key === "Tab") {
    event.preventDefault();
    lightboxClose.focus();
  }
});

// --- Map (loads only on request) -------------------------------------------------------------------

const mapContainer = document.querySelector("[data-map]");
document.querySelector("[data-map-load]").addEventListener("click", () => {
  const iframe = document.createElement("iframe");
  iframe.src = `${MAP_EMBED_URL}&hl=${currentLanguage}`;
  iframe.title = t("visit.mapTitle");
  iframe.loading = "lazy";
  iframe.referrerPolicy = "no-referrer-when-downgrade";
  iframe.allowFullscreen = true;
  mapContainer.replaceChildren(iframe);
  mapContainer.classList.add("is-loaded");
});

// --- Footer year ----------------------------------------------------------------------------------

document.querySelectorAll("[data-year]").forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

// --- Start ------------------------------------------------------------------------------------------

applyKind();
applyTranslations();
loadMenu();
