(() => {
  const section = document.getElementById("open-source");
  const list = document.getElementById("oss-list");
  if (!section || !list || !window.Site) return;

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

  fetch(source)
    .then((response) => (response.ok ? response.json() : []))
    .then((rows) => {
      const items = (Array.isArray(rows) ? rows : []).filter(valid);
      if (!items.length) return;
      list.innerHTML = items.map(card).join("");
      section.hidden = false;
      document.dispatchEvent(new CustomEvent("site:reveal"));
    })
    .catch(() => {});
})();
