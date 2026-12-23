(() => {
  if (!window.Site) return;

  const number = (value) => value.toLocaleString("en-US");
  const counted = (stats) =>
    stats && Number.isInteger(stats.merged) && stats.merged > 0 && Number.isInteger(stats.popular) && stats.popular >= 0;

  Site.ossProof = (stats) =>
    counted(stats)
      ? `<a class="hero-proof-link" href="#open-source"><strong>${number(stats.merged)}</strong> merged pull requests in other people’s projects, <strong>${number(stats.popular)}</strong> in repositories with 1,000+ stars</a>`
      : "";

  Site.ossStats = (stats) =>
    counted(stats)
      ? `<div class="oss-stat"><dt>Merged pull requests</dt><dd>${number(stats.merged)}</dd></div><div class="oss-stat"><dt>In repositories with 1,000+ stars</dt><dd>${number(stats.popular)}</dd></div>`
      : "";

  const section = document.getElementById("open-source");
  const list = document.getElementById("oss-list");
  if (!section || !list) return;

  const totals = document.getElementById("oss-stats");
  const proof = document.getElementById("hero-proof");
  const { esc } = Site;
  const source = new URL("../json/open-source.json", (document.currentScript && document.currentScript.src) || location.href);

  const stars = (count) => (count >= 1000 ? `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(count));

  const valid = (item) =>
    item && item.repo && item.name && item.title && Number.isFinite(item.stars) && String(item.url).startsWith("https://github.com/");

  function card(item) {
    const owner = String(item.repo).split("/")[0];
    const words = String(item.title).split(" ");
    const last = words.pop();
    const lead = words.length ? `${words.join(" ")} ` : "";
    return `<li class="oss-item" data-reveal>
      <article class="tile oss-card">
        <div class="oss-head">
          <h3 class="oss-project"><span class="oss-owner">${esc(owner)}/</span><span class="oss-name">${esc(item.name)}</span></h3>
          <p class="oss-stars"><span aria-hidden="true">★</span> ${esc(stars(item.stars))}<span class="visually-hidden"> stars</span></p>
        </div>
        <a class="oss-link" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(lead)}<span class="oss-tail">${esc(last)}${Site.icon("external")}</span><span class="visually-hidden"> (${esc(item.repo)} pull request, opens in a new tab)</span></a>
      </article>
    </li>`;
  }

  const fill = (element, html) => {
    if (!element || !html) return;
    element.innerHTML = html;
    element.hidden = false;
  };

  fetch(source)
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      const rows = Array.isArray(data) ? data : data && data.projects;
      const stats = data && data.stats;
      fill(proof, Site.ossProof(stats));
      fill(totals, Site.ossStats(stats));
      const items = (Array.isArray(rows) ? rows : []).filter(valid);
      if (!items.length) return;
      list.innerHTML = items.map(card).join("");
      section.hidden = false;
      document.dispatchEvent(new CustomEvent("site:reveal"));
    })
    .catch(() => {});
})();
