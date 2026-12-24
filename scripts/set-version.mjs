import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = (path) => join(root, path);
const current = (await readFile(file("VERSION"), "utf8")).trim();
const request = process.argv[2];
const [major, minor, fix] = current.split(".").map(Number);
const bumps = {
  major: `${major + 1}.0.0`,
  feature: `${major}.${minor + 1}.0`,
  fix: `${major}.${minor}.${fix + 1}`,
};
const next = bumps[request] || request;
if (!/^\d+\.\d+\.\d+$/.test(next || "")) {
  console.error("usage: node scripts/set-version.mjs major|feature|fix|X.Y.Z");
  process.exit(1);
}

const rewrite = async (path, pattern, replacement) => {
  const text = await readFile(file(path), "utf8");
  if (!pattern.test(text)) throw new Error(`${path} has no version to replace`);
  await writeFile(file(path), text.replace(pattern, replacement));
};

await writeFile(file("VERSION"), `${next}\n`);
await rewrite("sw.js", /const CACHE = "anubhav-portfolio-v[^"]+";/, `const CACHE = "anubhav-portfolio-v${next}";`);
await rewrite("index.html", /\?v=[0-9][0-9.]*/g, `?v=${next}`);
const built = spawnSync(process.execPath, [file("scripts/build-pages.mjs")], { stdio: "inherit" });
if (built.status !== 0) process.exit(built.status || 1);
console.log(`${current} -> ${next}`);
