// Moves the site's public address from pellumbat-e-paqes.pages.dev (or the current domain) to your own
// domain: canonical links, social-preview tags, structured data, sitemap and robots.txt.
//
// Usage: npm run set-domain -- pellumbatepaqes.al
//
// Connect the domain in Cloudflare first (Pages > pellumbat-e-paqes > Custom domains), then run this
// and deploy. Running it again with another domain is fine.

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const FILES = ["public/index.html", "public/privacy.html", "public/sitemap.xml", "public/robots.txt"];

const input = String(process.argv[2] || "")
  .trim()
  .toLowerCase()
  .replace(/^https?:\/\//, "")
  .replace(/\/+$/, "");

if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(input)) {
  console.error("Give the domain without spaces, for example: npm run set-domain -- pellumbatepaqes.al");
  process.exit(1);
}

const indexHtml = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
const canonical = indexHtml.match(/<link rel="canonical" href="(https:\/\/[^/"]+)\/"/);
if (!canonical) {
  console.error('Could not find <link rel="canonical"> in public/index.html.');
  process.exit(1);
}

const currentOrigin = canonical[1];
const newOrigin = `https://${input}`;
if (currentOrigin === newOrigin) {
  console.log(`The site already uses ${newOrigin}.`);
  process.exit(0);
}

for (const file of FILES) {
  const fullPath = path.join(ROOT, file);
  const text = fs.readFileSync(fullPath, "utf8");
  const count = text.split(currentOrigin).length - 1;
  if (!count) continue;
  fs.writeFileSync(fullPath, text.replaceAll(currentOrigin, newOrigin));
  console.log(`${file}: ${count} address(es) updated`);
}
console.log(`\nDone: ${currentOrigin} -> ${newOrigin}. Run the tests, then deploy.`);
