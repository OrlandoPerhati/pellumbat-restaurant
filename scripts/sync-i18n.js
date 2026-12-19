// Copies the Albanian text from public/i18n.js into public/index.html, so visitors without JavaScript
// and search engines see the same Albanian page as everyone else.
//
// Usage:
//   npm run i18n            update index.html
//   npm run i18n -- --check  only report whether index.html is out of date (exit code 1 if it is)

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const I18N_FILE = path.join(ROOT, "public", "i18n.js");
const HTML_FILE = path.join(ROOT, "public", "index.html");

function loadTranslations(source = fs.readFileSync(I18N_FILE, "utf8")) {
  return vm.runInNewContext(`${source}\ntranslations;`);
}

function escapeText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value) {
  return escapeText(value).replace(/"/g, "&quot;");
}

// Returns the updated HTML plus any keys the HTML uses that the dictionary lacks.
function syncHtml(html, dictionary) {
  const missing = new Set();
  const lookup = (key) => {
    if (!(key in dictionary)) {
      missing.add(key);
      return null;
    }
    return dictionary[key];
  };

  // Text: <tag ... data-i18n="key" ...>text</tag>. Translated elements only ever contain plain text.
  let output = html.replace(
    /(<([a-z][a-z0-9]*)\b[^>]*?\sdata-i18n="([^"]+)"[^>]*>)([\s\S]*?)(<\/\2>)/gi,
    (match, open, _tag, key, _inner, close) => {
      const value = lookup(key);
      return value === null ? match : `${open}${escapeText(value)}${close}`;
    },
  );

  // Attributes: data-i18n-placeholder / data-i18n-aria / data-i18n-alt fill placeholder / aria-label / alt.
  for (const [dataAttribute, target] of [
    ["data-i18n-placeholder", "placeholder"],
    ["data-i18n-aria", "aria-label"],
    ["data-i18n-alt", "alt"],
  ]) {
    const tagPattern = new RegExp(`<[a-z][a-z0-9]*\\b[^>]*\\s${dataAttribute}="([^"]+)"[^>]*>`, "gi");
    output = output.replace(tagPattern, (tagHtml, key) => {
      const value = lookup(key);
      if (value === null) return tagHtml;
      const attributePattern = new RegExp(`(\\s${target}=")[^"]*(")`);
      if (attributePattern.test(tagHtml)) {
        return tagHtml.replace(attributePattern, (_all, before, after) => `${before}${escapeAttribute(value)}${after}`);
      }
      return tagHtml.replace(/(\s*\/?>)$/, ` ${target}="${escapeAttribute(value)}"$1`);
    });
  }

  return { html: output, missing: [...missing] };
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const translations = loadTranslations();
  const html = fs.readFileSync(HTML_FILE, "utf8");
  const { html: updated, missing } = syncHtml(html, translations.sq);

  if (missing.length) {
    console.error(`Keys used in index.html but missing from i18n.js: ${missing.join(", ")}`);
    process.exit(1);
  }
  if (updated === html) {
    console.log("index.html already matches the Albanian translations.");
    return;
  }
  if (checkOnly) {
    console.error("index.html is out of date. Run `npm run i18n` to update it.");
    process.exit(1);
  }
  fs.writeFileSync(HTML_FILE, updated);
  console.log("index.html updated from the Albanian translations.");
}

if (require.main === module) main();

module.exports = { loadTranslations, syncHtml };
