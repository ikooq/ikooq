// Reads public GitHub data for the profile cards and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits cleanly (render.mjs then uses sample data).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(HERE, 'data');
const OUT_FILE = path.join(OUT_DIR, 'github.json');

const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('fetch: GITHUB_TOKEN is not set, skipping. The cards will use sample data.');
  process.exit(0);
}

const config = JSON.parse(await fs.readFile(path.join(HERE, 'config.json'), 'utf8'));
const login = config.username;

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'profile-cards',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) throw new Error(`GitHub GraphQL ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (json.errors?.length) throw new Error(`GitHub GraphQL: ${json.errors.map((e) => e.message).join('; ')}`);
  return json.data;
}

const LEVELS = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

// 1. Profile, calendar and search counts (search keeps PRs and issues public-only, whatever the token can see).
const main = await gql(
  `query($login: String!, $prQ: String!, $issueQ: String!) {
    user(login: $login) {
      login
      name
      createdAt
      followers { totalCount }
      contributionsCollection {
        contributionYears
        contributionCalendar {
          totalContributions
          weeks { contributionDays { date contributionCount contributionLevel } }
        }
      }
    }
    prs: search(query: $prQ, type: ISSUE) { issueCount }
    issues: search(query: $issueQ, type: ISSUE) { issueCount }
  }`,
  { login, prQ: `author:${login} is:pr is:public`, issueQ: `author:${login} is:issue is:public` },
);
const user = main.user;
if (!user) throw new Error(`No GitHub user called ${login}`);

// 2. Commits for every year since the account started.
const years = user.contributionsCollection.contributionYears;
const yearFields = years
  .map((y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") { totalCommitContributions }`)
  .join('\n');
const yearData = await gql(`query($login: String!) { user(login: $login) { ${yearFields} } }`, { login });
const commits = years.reduce((sum, y) => sum + yearData.user[`y${y}`].totalCommitContributions, 0);

// 3. Public repos you own (not forks): stars and language sizes.
const repos = [];
let cursor = null;
do {
  const page = await gql(
    `query($login: String!, $cursor: String) {
      user(login: $login) {
        repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
          pageInfo { hasNextPage endCursor }
          nodes {
            name
            stargazerCount
            languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
          }
        }
      }
    }`,
    { login, cursor },
  );
  const conn = page.user.repositories;
  repos.push(...conn.nodes);
  cursor = conn.pageInfo.hasNextPage ? conn.pageInfo.endCursor : null;
} while (cursor);

const langSizes = new Map();
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    const prev = langSizes.get(edge.node.name) ?? { name: edge.node.name, color: edge.node.color, size: 0 };
    prev.size += edge.size;
    langSizes.set(edge.node.name, prev);
  }
}

const calendar = user.contributionsCollection.contributionCalendar.weeks
  .flatMap((w) => w.contributionDays)
  .map((d) => ({ date: d.date, count: d.contributionCount, level: LEVELS[d.contributionLevel] ?? 0 }));

const data = {
  fetchedAt: new Date().toISOString(),
  login: user.login,
  createdAt: user.createdAt,
  stats: {
    commits,
    prs: main.prs.issueCount,
    issues: main.issues.issueCount,
    stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
    repos: repos.length,
    followers: user.followers.totalCount,
  },
  totalContributions: user.contributionsCollection.contributionCalendar.totalContributions,
  calendar,
  languages: [...langSizes.values()].sort((a, b) => b.size - a.size),
};

await fs.mkdir(OUT_DIR, { recursive: true });
await fs.writeFile(OUT_FILE, JSON.stringify(data, null, 2) + '\n');
console.log(
  `fetch: saved ${path.relative(process.cwd(), OUT_FILE)}: ${data.stats.commits} commits, ${data.stats.prs} PRs, ` +
    `${data.stats.issues} issues, ${data.stats.stars} stars, ${data.stats.repos} repos, ${data.totalContributions} contributions this year`,
);
