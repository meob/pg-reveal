import { readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Root of the project (contains series.json).
const root = resolve(process.argv[2] || ".");

// Directory containing the published series images (relative to root).
const seriesDirName = "series";
const seriesDir = join(root, seriesDirName);

// Output manifest consumed by the web app.
const manifestPath = join(root, "series.json");

// Prefixes kept out of the published manifest.
const excludedPrefixes = new Set([]);

// Supported image extensions.
const extensions = new Set(["jpg", "jpeg", "png", "webp", "svg"]);

// Prefix_01.ext, Prefix_02.ext, ...
const filePattern = /^(.+)_(\d{2})\.(jpg|jpeg|png|webp|svg)$/i;

const groups = new Map();

for (const name of readdirSync(seriesDir)) {
  const match = filePattern.exec(name);
  if (!match) continue;

  const prefix = match[1];
  if (excludedPrefixes.has(prefix)) continue;

  const number = Number(match[2]);
  if (!extensions.has(match[3].toLowerCase())) continue;

  if (!groups.has(prefix)) groups.set(prefix, new Map());
  groups.get(prefix).set(number, name);
}

const series = [];

for (const [id, filesByNumber] of groups) {
  const numbers = [...filesByNumber.keys()].sort((a, b) => a - b);
  const last = numbers[numbers.length - 1];
  const missing = [];

  for (let n = 1; n <= last; n++) {
    if (!filesByNumber.has(n)) missing.push(n);
  }

  if (missing.length > 0) {
    console.warn(`Skipping "${id}": missing ${missing.map((n) => String(n).padStart(2, "0")).join(", ")}`);
    continue;
  }

  series.push({
    id,
    files: numbers.map((n) => `${seriesDirName}/${filesByNumber.get(n)}`),
  });
}

series.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(manifestPath, `${JSON.stringify({ series }, null, 2)}\n`);
console.log(`Wrote ${series.length} series to ${manifestPath}`);
