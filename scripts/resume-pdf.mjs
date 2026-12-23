import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, extname, join, sep } from "node:path";
import puppeteer from "puppeteer";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "assets/resume");
const pdfFile = join(outDir, "Anubhav-Lal-Resume.pdf");
const hashFile = join(outDir, "resume.sha256");
const MAX_PAGES = 2;
const STATIC_FONT_AGENT = "Mozilla/5.0";
const WEIGHTS = [400, 500, 600, 700];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

const server = createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
    if (!file.startsWith(join(root, sep))) throw new Error("outside root");
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

let browser;
try {
  browser = await puppeteer.launch({ args: process.env.CI ? ["--no-sandbox"] : [] });
  const page = await browser.newPage();
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const { hostname } = new URL(request.url());
    if (hostname.endsWith(".supabase.co")) request.abort();
    else if (hostname === "fonts.googleapis.com") request.continue({ headers: { ...request.headers(), "user-agent": STATIC_FONT_AGENT } });
    else request.continue();
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/?notrack`, { waitUntil: "load" });
  await page.waitForFunction(() => window.Site?.content?.resume?.experience?.length);
  await page.click("#resume-link");
  await page.waitForSelector("#resume-dialog[open] .resume-section");
  await page.waitForFunction(() => document.getElementById("resume-print-font")?.sheet);
  await page.emulateMediaType("print");

  const missing = await page.evaluate(async (weights) => {
    const body = document.getElementById("resume-dialog-body");
    const failed = [];
    for (const weight of weights) {
      const faces = await document.fonts.load(`${weight} 16px Inter`, body.textContent).catch(() => []);
      if (!faces.length || faces.some((face) => face.status !== "loaded")) failed.push(weight);
    }
    const italic = await document.fonts.load("italic 700 16px Inter", body.textContent).catch(() => []);
    if (!italic.length || italic.some((face) => face.status !== "loaded")) failed.push("700 italic");
    await document.fonts.ready;
    document.title = `${document.querySelector(".resume-name").textContent} - Resume`;
    return failed;
  }, WEIGHTS);
  if (missing.length) throw new Error(`Inter did not load for weight(s) ${missing.join(", ")}`);

  const hash = createHash("sha256");
  hash.update(await page.$eval("#resume-dialog-body", (body) => body.innerHTML));
  for (const name of ["tokens", "base", "resume"]) {
    hash.update((await readFile(join(root, `assets/css/${name}.css`), "utf8")).replace(/\r\n/g, "\n"));
  }
  const next = `${hash.digest("hex")}\n`;
  const previous = await readFile(hashFile, "utf8").catch(() => "");
  const exists = await readFile(pdfFile).then(() => true, () => false);

  if (exists && previous.trim() === next.trim()) {
    console.log("resume unchanged");
  } else {
    const pdf = Buffer.from(await page.pdf({ preferCSSPageSize: true, tagged: true }));
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
    if (pages < 1 || pages > MAX_PAGES) throw new Error(`resume has ${pages} pages, limit is ${MAX_PAGES}`);
    await mkdir(outDir, { recursive: true });
    await writeFile(pdfFile, pdf);
    await writeFile(hashFile, next);
    console.log(`wrote resume PDF (${pages} pages)`);
  }
} finally {
  await browser?.close();
  server.close();
}
