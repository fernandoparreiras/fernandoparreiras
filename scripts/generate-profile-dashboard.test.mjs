import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const generator = fileURLToPath(new URL("./generate-profile-dashboard.mjs", import.meta.url));

async function generate(t, counts, { previous, markers = true, repositories = [], work } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "profile-dashboard-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const readme = `<img src="https://raw.githubusercontent.com/example/example/main/assets/profile-dashboard.svg" />\n${markers ? "<!-- profile-metrics:start -->old<!-- profile-metrics:end -->" : ""}\n<!-- profile-work:start --><!-- profile-work:end -->\n`;
  await fs.writeFile(path.join(directory, "README.md"), readme);
  await fs.mkdir(path.join(directory, "assets"));
  if (previous) {
    await fs.writeFile(path.join(directory, "assets/profile-metrics.json"), JSON.stringify(previous));
  }
  if (work) {
    await fs.writeFile(path.join(directory, "assets/profile-work-activity.json"), JSON.stringify(work));
  }
  const days = counts.map((contributionCount, index) => ({
    date: `2026-11-${13 + index}`,
    contributionCount,
    weekday: (5 + index) % 7,
    contributionLevel: contributionCount ? "FIRST_QUARTILE" : "NONE",
  }));
  const total = counts.reduce((sum, count) => sum + count, 0);
  const wrapper = `
    import assert from "node:assert/strict";
    const NativeDate = Date;
    globalThis.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : ["2026-11-16T12:00:00Z"])); }
    };
    let calls = 0;
    globalThis.fetch = async (url, options) => {
      assert.equal(url, "https://api.github.com/graphql");
      calls += 1;
      const collection = {
        totalCommitContributions: 0,
        totalIssueContributions: 0,
        totalPullRequestContributions: 0,
        totalPullRequestReviewContributions: 0,
        restrictedContributionsCount: ${total},
        contributionCalendar: { totalContributions: ${total}, weeks: [{ contributionDays: ${JSON.stringify(days)} }] },
      };
      return { ok: true, json: async () => ({ data: { user: {
        name: "Example", login: "example", followers: { totalCount: 3 },
        contributionsCollection: collection,
        repositories: { totalCount: ${repositories.length}, nodes: ${JSON.stringify(repositories)} },
      } } }) };
    };
    await import(${JSON.stringify(generator)});
    assert.equal(calls, 13, "one profile query plus twelve monthly queries; no search fallback");
  `;
  execFileSync(process.execPath, ["--input-type=module", "-e", wrapper], {
    cwd: directory,
    env: {
      PATH: process.env.PATH,
      GH_TOKEN: "synthetic-token-never-sent",
      PROFILE_USERNAME: "example",
      PROFILE_UPDATE_README: "1",
      PROFILE_DASHBOARD_CACHE_KEY: "synthetic-run",
    },
    stdio: "pipe",
  });
  return {
    metrics: JSON.parse(await fs.readFile(path.join(directory, "assets/profile-metrics.json"), "utf8")),
    readme: await fs.readFile(path.join(directory, "README.md"), "utf8"),
    svg: await fs.readFile(path.join(directory, "assets/profile-dashboard-work.svg"), "utf8"),
  };
}

test("an interrupted streak stays zero and unclassified private activity is not fabricated", async (t) => {
  const { metrics, svg, readme } = await generate(t, [2, 2, 0, 0]);
  assert.equal(metrics.github.currentStreak, 0);
  assert.equal(metrics.github.longestStreak, 2);
  assert.equal(metrics.github.contributions, 4);
  assert.equal(metrics.github.pullRequests, 0);
  assert.equal(metrics.schemaVersion, 2);
  assert.match(metrics.scope.activityBreakdown, /not classified by type/);
  assert.match(svg, /0 API-visible classified actions/);
  assert.doesNotMatch(svg, /NaN|Infinity/);
  assert.match(readme, /Profile contributions \| 4/);
  assert.match(readme, /Calendar-visible authored pull requests \| 0/);
  assert.match(readme, /Updated \*\*2026-11-16\*\*/);
  assert.match(readme, /profile-dashboard-work\.svg\?v=synthetic-run/);
  assert.equal((readme.match(/<!-- profile-metrics:start -->/g) || []).length, 1);
});

test("repository work is preserved alongside a separate calendar and carries no raw records", async (t) => {
  const work = {
    schemaVersion: 1,
    collectedAt: "2026-11-10T12:00:00.000Z",
    window: { from: "2025-11-10T00:00:00.000Z", to: "2026-11-10T00:00:00.000Z" },
    totals: {
      reviewEvents: 305, reviewedPullRequests: 260, approvalEvents: 213, approvedPullRequests: 205,
      authoredIssues: 800, assignedOpenIssues: 300, authoredPullRequests: 700, assignedOpenPullRequests: 20,
    },
    raw: ["PRIVATE_REPOSITORY_SENTINEL"],
  };
  const { metrics, readme, svg } = await generate(t, [2, 2, 0, 0], { work });
  assert.equal(metrics.github.pullRequestReviews, 0);
  assert.deepEqual(metrics.repositoryWork.totals, work.totals);
  assert.match(svg, /Repository Work.*PRs Reviewed.*>260<.*305 review events/s);
  assert.match(readme, /Open issues assigned \| 300/);
  assert.match(readme, /collected on \*\*2026-11-10 UTC\*\*/);
  assert.doesNotMatch(JSON.stringify(metrics) + readme + svg, /PRIVATE_REPOSITORY_SENTINEL/);
  await assert.rejects(generate(t, [2, 2, 0, 0], {
    work: { ...work, totals: { ...work.totals, approvalEvents: 306 } },
  }), /Repository work review counts are inconsistent/);
});

test("an HTML-heavy public sample stays separate from the product engineering stack", async (t) => {
  const repositories = [{
    stargazerCount: 1,
    languages: {
      edges: [
        { size: 90, node: { name: "HTML" } },
        { size: 10, node: { name: "JavaScript" } },
      ],
    },
  }];
  const { svg } = await generate(t, [2, 2, 0, 0], { repositories });
  const engineeringStart = svg.indexOf("AI Architecture &amp; Engineering");
  const publicStart = svg.indexOf("Public Repository Language Mix");
  assert.ok(engineeringStart >= 0 && publicStart > engineeringStart);
  const engineeringSection = svg.slice(engineeringStart, svg.indexOf("Contributions (last year)", engineeringStart));
  assert.match(engineeringSection, />TypeScript<.*>Python<.*>Go<.*>SQL</s);
  assert.doesNotMatch(engineeringSection, /HTML|90\.0%/);
  assert.match(svg.slice(publicStart), />HTML<.*>90\.0%</s);
});

test("an incomplete empty current UTC day preserves the streak ending yesterday", async (t) => {
  const { metrics } = await generate(t, [2, 2, 2, 0]);
  assert.equal(metrics.github.currentStreak, 3);
  assert.equal(metrics.github.activeDays, 3);
});

test("an active current UTC day participates in the streak", async (t) => {
  const { metrics } = await generate(t, [0, 2, 2, 2]);
  assert.equal(metrics.github.currentStreak, 3);
  assert.equal(metrics.github.longestStreak, 3);
});

test("a collapsed credential scope is rejected before publication", async (t) => {
  await assert.rejects(generate(t, [2, 2, 0, 0], {
    previous: { github: { contributions: 20000, privateContributions: 19000, pullRequests: 89 } },
  }), /Contribution count dropped by more than 50%/);
});

test("missing README markers fail instead of silently leaving stale text", async (t) => {
  await assert.rejects(generate(t, [2, 2, 0, 0], { markers: false }), /metrics snapshot markers/);
});
