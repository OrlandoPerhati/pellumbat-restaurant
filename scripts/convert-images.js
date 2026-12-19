// Builds the website's images from the originals in assets-src/ (that folder is not deployed).
//
//   assets-src/venue/<name>.png|jpg      -> public/assets/venue/<name>.webp        same size, WebP
//   assets-src/categories/<name>.*       -> public/assets/categories/<name>.webp   1200x600 banner crop
//   assets-src/venue/exterior-main.*     -> public/assets/og-image.jpg             link preview (WhatsApp, Facebook)
//
// Menu banners follow the sub-category name: "Pije Vendi" -> categories/pije-vendi.webp.
//
// Run with: npm run images            (only converts originals that changed)
//           npm run images -- --force (converts everything again)

const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");

const ROOT = path.join(__dirname, "..");
const SOURCE_DIR = path.join(ROOT, "assets-src");
const OUTPUT_DIR = path.join(ROOT, "public", "assets");
const INDEX_HTML = path.join(ROOT, "public", "index.html");
const IMAGE_PATTERN = /\.(png|jpe?g|webp)$/i;
const OG_SOURCE = "exterior-main";
const OG_RATIO = 1.91; // the shape Facebook and WhatsApp use for large link previews
const OG_MAX_WIDTH = 1200;

const force = process.argv.includes("--force");

async function listImages(dir) {
  try {
    return (await fs.readdir(dir)).filter((name) => IMAGE_PATTERN.test(name)).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

async function isUpToDate(source, output) {
  if (force) return false;
  try {
    const [sourceStat, outputStat] = await Promise.all([fs.stat(source), fs.stat(output)]);
    return outputStat.mtimeMs >= sourceStat.mtimeMs;
  } catch {
    return false; // the output does not exist yet
  }
}

function kb(bytes) {
  return `${Math.round(bytes / 1024)} KB`;
}

async function report(source, output) {
  const [before, after, meta] = await Promise.all([fs.stat(source), fs.stat(output), sharp(output).metadata()]);
  console.log(
    `${path.relative(ROOT, output).padEnd(44)} ${`${meta.width}x${meta.height}`.padStart(9)}  ${kb(before.size).padStart(8)} -> ${kb(after.size)}`,
  );
  return meta;
}

// Keeps the og:image size tags in index.html true to the generated file.
async function updateOgSize(width, height) {
  const html = await fs.readFile(INDEX_HTML, "utf8");
  const updated = html
    .replace(/(<meta property="og:image:width" content=")\d+(")/, `$1${width}$2`)
    .replace(/(<meta property="og:image:height" content=")\d+(")/, `$1${height}$2`);
  if (updated !== html) {
    await fs.writeFile(INDEX_HTML, updated);
    console.log(`Updated og:image size in index.html to ${width}x${height}.`);
  }
}

async function main() {
  let converted = 0;

  for (const name of await listImages(path.join(SOURCE_DIR, "venue"))) {
    const source = path.join(SOURCE_DIR, "venue", name);
    const base = name.replace(IMAGE_PATTERN, "");
    const output = path.join(OUTPUT_DIR, "venue", `${base}.webp`);
    if (!(await isUpToDate(source, output))) {
      await fs.mkdir(path.dirname(output), { recursive: true });
      await sharp(source).webp({ quality: 82, effort: 6 }).toFile(output);
      await report(source, output);
      converted += 1;
    }

    if (base === OG_SOURCE) {
      const ogOutput = path.join(OUTPUT_DIR, "og-image.jpg");
      if (!(await isUpToDate(source, ogOutput))) {
        const { width, height } = await sharp(source).metadata();
        // Largest 1.91:1 crop the photo allows, never enlarged beyond the original.
        let cropWidth = Math.min(width, Math.round(height * OG_RATIO));
        let cropHeight = Math.round(cropWidth / OG_RATIO);
        if (cropWidth > OG_MAX_WIDTH) {
          cropWidth = OG_MAX_WIDTH;
          cropHeight = Math.round(OG_MAX_WIDTH / OG_RATIO);
        }
        await sharp(source)
          .resize({ width: cropWidth, height: cropHeight, fit: "cover", position: "centre" })
          .jpeg({ quality: 84, mozjpeg: true })
          .toFile(ogOutput);
        const meta = await report(source, ogOutput);
        await updateOgSize(meta.width, meta.height);
        converted += 1;
      }
    }
  }

  for (const name of await listImages(path.join(SOURCE_DIR, "categories"))) {
    const source = path.join(SOURCE_DIR, "categories", name);
    const output = path.join(OUTPUT_DIR, "categories", `${name.replace(IMAGE_PATTERN, "")}.webp`);
    if (await isUpToDate(source, output)) continue;
    await fs.mkdir(path.dirname(output), { recursive: true });
    // Banners are wide strips (about 4:1 on desktop, 2:1 on phones), so a 2:1 crop is all they show.
    await sharp(source)
      .resize({ width: 1200, height: 600, fit: "cover", position: "centre", withoutEnlargement: true })
      .webp({ quality: 76, effort: 6 })
      .toFile(output);
    await report(source, output);
    converted += 1;
  }

  console.log(converted ? `\nConverted ${converted} image(s).` : "All images are up to date.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
