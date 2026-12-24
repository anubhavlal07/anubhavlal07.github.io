/**
 * Service worker for the portfolio PWA.
 *
 * Strategy: network-first with revalidation for same-origin files, cache as
 * the offline fallback. Cross-origin requests are left untouched.
 *
 * Bump CACHE when shell assets change so old caches are purged on activate.
 */
const CACHE = "anubhav-portfolio-v1.0.0";

const SHELL = [
  "./",
  "index.html",
  "manifest.json",
  "assets/css/tokens.css",
  "assets/css/base.css",
  "assets/css/nav.css",
  "assets/css/hero.css",
  "assets/css/work.css",
  "assets/css/experience.css",
  "assets/css/open-source.css",
  "assets/css/skills.css",
  "assets/css/about.css",
  "assets/css/resume.css",
  "assets/js/supabaseClient.js",
  "assets/js/icons.js",
  "assets/js/data.js",
  "assets/js/nav.js",
  "assets/js/hero.js",
  "assets/js/motion.js",
  "assets/js/background.js",
  "assets/js/work.js",
  "assets/js/open-source.js",
  "assets/js/experience.js",
  "assets/js/skills.js",
  "assets/js/about.js",
  "assets/js/resume.js",
  "assets/js/disableInput.js",
  "assets/js/analytics.js",
  "assets/js/pwa.js",
  "assets/json/profile.json",
  "assets/json/social_links.json",
  "assets/json/skills.json",
  "assets/json/skill_items.json",
  "assets/json/experience.json",
  "assets/json/education.json",
  "assets/json/projects.json",
  "assets/json/achievements.json",
  "assets/json/resume.json",
  "assets/json/open-source.json",
  "assets/img/favicon.png",
  "assets/img/avatar.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Cache what we can; a single 404 shouldn't abort the whole install.
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(new Request(url, { cache: "reload" })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // leave Supabase writes / analytics alone
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // let cross-origin hit network

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req, { cache: "no-cache" });
        if (res && res.status === 200 && res.type === "basic") cache.put(req, res.clone());
        return res;
      } catch (err) {
        const cached = await cache.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") {
          const shell = await cache.match("index.html");
          if (shell) return shell;
        }
        throw err;
      }
    })()
  );
});
