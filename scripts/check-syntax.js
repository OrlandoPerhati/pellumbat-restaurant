// Syntax check for every JavaScript file the site ships or runs. Usage: npm run check

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const FOLDERS = ["functions", "public", "scripts", "tests"];

function* javascriptFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* javascriptFiles(fullPath);
    else if (entry.name.endsWith(".js")) yield fullPath;
  }
}

let checked = 0;
let failed = 0;
for (const folder of FOLDERS) {
  for (const file of javascriptFiles(path.join(ROOT, folder))) {
    checked += 1;
    try {
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    } catch (error) {
      failed += 1;
      console.error(`✖ ${path.relative(ROOT, file)}\n${error.stderr}`);
    }
  }
}

console.log(failed ? `${failed} of ${checked} files have syntax errors.` : `Syntax OK in ${checked} files.`);
process.exit(failed ? 1 : 0);
