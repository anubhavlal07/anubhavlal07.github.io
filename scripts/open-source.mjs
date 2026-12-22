import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(root, "assets/json/open-source.json");

const AUTHOR = "anubhavlal07";
const LIMIT = 6;
const SEARCH = `is:pr is:merged is:public author:${AUTHOR} -user:${AUTHOR} sort:created-desc`;
const QUERY = `query ($search: String!, $cursor: String) {
  search(query: $search, type: ISSUE, first: 100, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        title
        url
        mergedAt
        repository { name nameWithOwner stargazerCount isPrivate owner { login } }
      }
    }
  }
}`;

const PREFIX = /^\s*(?:feat|feature|fix|bugfix|perf|docs?|chore|refactor|tests?|build|ci|style|revert)(?:\([^)]*\))?!?:\s*/i;
const PREFERRED = /^(feat|feature|fix|fixes|fixed|bugfix|perf|add|adds|support|implement|handle|prevent|correct)$/;
const MINOR = /^(docs?|chore|ci|tests?|build|style|refactor|revert|bump|typo)$/;

function rank(title) {
  const match = title.replace(/^\s*\[([^\]]*)\]/, "$1 ").match(/^\s*([a-z]+)(?:\(([^)]*)\))?/i);
  const type = match ? match[1].toLowerCase() : "";
  if (MINOR.test(type) || /^docs?$/i.test((match && match[2]) || "")) return 2;
  return PREFERRED.test(type) ? 0 : 1;
}

function clean(title) {
  const text = title.replace(PREFIX, "").replace(/\s+/g, " ").trim() || title.trim();
  return /^[a-z]+(?=\s|$)/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
}

const better = (a, b) => rank(a.title) - rank(b.title) || b.mergedAt.localeCompare(a.mergedAt) || a.url.localeCompare(b.url);

async function search(token) {
  const pulls = [];
  let cursor = null;
  do {
    const response = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "portfolio-snapshot" },
      body: JSON.stringify({ query: QUERY, variables: { search: SEARCH, cursor } }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`GitHub API ${response.status}`);
    const body = await response.json();
    if (body.errors?.length) throw new Error(body.errors[0].message);
    const { nodes, pageInfo } = body.data.search;
    pulls.push(...nodes);
    cursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  } while (cursor);
  return pulls;
}

function select(pulls) {
  const byRepo = new Map();
  for (const pull of pulls) {
    const repo = pull?.repository;
    if (!repo || repo.isPrivate || repo.owner.login.toLowerCase() === AUTHOR) continue;
    if (!pull.mergedAt || !pull.url.startsWith("https://github.com/")) continue;
    const current = byRepo.get(repo.nameWithOwner);
    if (!current || better(pull, current) < 0) byRepo.set(repo.nameWithOwner, pull);
  }
  return [...byRepo.values()]
    .sort((a, b) => b.repository.stargazerCount - a.repository.stargazerCount || a.repository.nameWithOwner.localeCompare(b.repository.nameWithOwner))
    .slice(0, LIMIT)
    .map((pull) => ({
      repo: pull.repository.nameWithOwner,
      name: pull.repository.name,
      stars: pull.repository.stargazerCount,
      title: clean(pull.title),
      url: pull.url,
    }));
}

try {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is not set");
  const projects = select(await search(token));
  if (!projects.length) throw new Error("no merged pull requests returned");
  const next = JSON.stringify(projects, null, 2) + "\n";
  const previous = await readFile(file, "utf8").catch(() => "");
  if (previous.replace(/\r\n/g, "\n") === next) {
    console.log("open-source.json unchanged");
  } else {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, next);
    console.log(`updated open-source.json (${projects.length} projects)`);
  }
} catch (error) {
  console.log(`::warning::open-source snapshot kept previous data: ${error.message}`);
}
