import fs from "node:fs/promises";
import { readWorkActivity } from "./profile-work-activity.mjs";

const USERNAME = process.env.PROFILE_USERNAME || "fernandoparreiras";
const TOKEN = process.env.PROFILE_STATS_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const OUT = process.env.PROFILE_DASHBOARD_OUT || "assets/profile-dashboard-work.svg";
const METRICS_OUT = process.env.PROFILE_METRICS_OUT || "assets/profile-metrics.json";
const README_PATH = process.env.PROFILE_README_PATH || "README.md";
const UPDATE_README = process.env.PROFILE_UPDATE_README === "1";
const WORK_ACTIVITY_PATH = "assets/profile-work-activity.json";
const PROJECTS = [
  {
    name: "Trustyu FORGE",
    tagline: "Engineering harness + delivery integrity",
    stage: "Alpha 3.3",
    evidence: "Public architecture map",
  },
  {
    name: "Forge Base Skills",
    tagline: "Progressive team engineering practices",
    stage: "Team distribution 0.3.0",
    evidence: "Eight skills + release provenance",
  },
  {
    name: "Trustyu CRM",
    tagline: "Vertical operations product",
    stage: "Evidence per contract",
    evidence: "Private implementation context",
  },
  {
    name: "Hub Agents",
    tagline: "Multi-tenant product-agent runtime",
    stage: "Capability-specific",
    evidence: "Private implementation context",
  },
  {
    name: "Trustyu AI Works",
    tagline: "Agent, workflow and function platform",
    stage: "Development",
    evidence: "Five compiled resource kinds",
  },
  {
    name: "Trustyu Score",
    tagline: "Human-led, AI-assisted assessment",
    stage: "Professional-assisted",
    evidence: "Core 3.0.0 + assisted composition 3.10.1",
  },
  {
    name: "Trustyu Lens",
    tagline: "Problem and solution diagnosis",
    stage: "Professional-assisted",
    evidence: "Method + versioned brief",
  },
  {
    name: "Process Intelligence",
    tagline: "LLM process mapping and BPMN specs",
    stage: "POC",
    evidence: "Public claims stay bounded",
  },
  {
    name: "NEEDYU V2",
    tagline: "Meeting memory and tenant-safe AI",
    stage: "Pre-launch development",
    evidence: "Public early access interest",
  },
  {
    name: "Personal Knowledge Hub",
    tagline: "Articles, talks and Docks publishing",
    stage: "Public website",
    evidence: "Public source + delivery contracts",
  },
  {
    name: "Tech Human",
    tagline: "AI literacy, leadership and governance",
    stage: "Professional-assisted",
    evidence: "Public offerings and knowledge",
  },
  {
    name: "POR.life",
    tagline: "Faith, purpose and authorial knowledge",
    stage: "Public initiative",
    evidence: "Public site + editorial contexts",
  },
];
const FAITH_STATEMENT = "Jesus Christ at the center | CEO | POR.life";
const FAITH_REFERENCES = "Job 8:7 | Colossians 3:23";
const ENGINEERING_LANGUAGES = [
  ["TypeScript", "APIs & product platforms"],
  ["Python", "Agents, evaluation & speech"],
  ["Go", "Durable workflow runtime"],
  ["SQL", "Data, memory & retrieval"],
];

if (!TOKEN) {
  throw new Error("Missing GitHub token. Set PROFILE_STATS_TOKEN, GH_TOKEN, or GITHUB_TOKEN.");
}

const now = new Date();
const to = now.toISOString();
const fromDate = new Date(now);
fromDate.setUTCFullYear(fromDate.getUTCFullYear() - 1);
const from = fromDate.toISOString();

const gql = `
query ProfileDashboard($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    name
    login
    url
    followers { totalCount }
    following { totalCount }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalIssueContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
            weekday
          }
        }
      }
    }
    repositories(first: 100, privacy: PUBLIC, ownerAffiliations: [OWNER], isFork: false, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        primaryLanguage {
          name
          color
        }
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
  }
}
`;

async function githubGraphql(query, variables) {
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
      "user-agent": "fernandoparreiras-profile-dashboard",
    },
    body: JSON.stringify({ query, variables }),
  });
  const payload = await response.json();
  if (!response.ok || payload.errors) {
    throw new Error(JSON.stringify(payload.errors || payload, null, 2));
  }
  return payload.data;
}

async function monthlyContributionCounts(months) {
  const query = `
  query MonthlyContributionCounts($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        totalIssueContributions
        totalPullRequestContributions
      }
    }
  }`;

  const issues = [];
  const prs = [];
  for (const month of months) {
    const { start, end } = monthRange(month);
    const fromDate = `${start}T00:00:00Z`;
    const endDate = new Date(`${end}T00:00:00Z`);
    endDate.setUTCSeconds(endDate.getUTCSeconds() - 1);
    const payload = await githubGraphql(query, {
      login: USERNAME,
      from: fromDate,
      to: endDate.toISOString(),
    });
    const collection = payload.user.contributionsCollection;
    issues.push(collection.totalIssueContributions);
    prs.push(collection.totalPullRequestContributions);
  }

  return { issues, prs };
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmt(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

async function readPreviousMetrics(path) {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      return null;
    }
    throw new Error(`Could not read previous metrics snapshot: ${error.message}`);
  }
}

function validateMetrics(metrics, calendarDays, previousMetrics) {
  const values = metrics.github;
  for (const [name, value] of Object.entries(values)) {
    if (typeof value === "number" && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`Invalid metric ${name}: ${value}`);
    }
  }
  if (values.privateContributions > values.contributions) {
    throw new Error("Private contributions cannot exceed total contributions.");
  }
  if (values.activeDays > calendarDays) {
    throw new Error("Active days cannot exceed the contribution-calendar window.");
  }
  if (values.currentStreak > values.longestStreak) {
    throw new Error("Current streak cannot exceed the longest streak.");
  }
  const previous = previousMetrics?.github;
  if (previous?.contributions >= 1000 && values.contributions < previous.contributions * 0.5) {
    throw new Error("Contribution count dropped by more than 50% from the previous snapshot.");
  }
  if (previous?.privateContributions >= 1000 && values.privateContributions === 0) {
    throw new Error("Private contribution count unexpectedly became zero.");
  }
  if (previous?.pullRequests >= 20 && values.pullRequests === 0) {
    throw new Error("Pull request count unexpectedly became zero.");
  }
}

function monthKey(date) {
  return date.toISOString().slice(0, 7);
}

function lastMonths(count) {
  const months = [];
  const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(cursor);
    d.setUTCMonth(cursor.getUTCMonth() - i);
    months.push(monthKey(d));
  }
  return months;
}

function monthRange(key) {
  const [year, month] = key.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

function calcLongestStreak(days) {
  let best = 0;
  let current = 0;
  for (const day of days) {
    if (day.contributionCount > 0) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }
  }
  return best;
}

function calcCurrentStreak(days) {
  let current = 0;
  let index = days.length - 1;
  const todayUtc = now.toISOString().slice(0, 10);
  if (days[index]?.date === todayUtc && days[index].contributionCount === 0) {
    index -= 1;
  }
  for (; index >= 0; index -= 1) {
    if (days[index].contributionCount > 0) {
      current += 1;
    } else {
      break;
    }
  }
  return current;
}

function dateLabel(date) {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

function languageStats(repos) {
  const totals = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges || []) {
      const prev = totals.get(edge.node.name) || { name: edge.node.name, color: edge.node.color || "#94a3b8", size: 0 };
      prev.size += edge.size;
      totals.set(edge.node.name, prev);
    }
  }
  const total = Array.from(totals.values()).reduce((sum, item) => sum + item.size, 0);
  const top = Array.from(totals.values()).sort((a, b) => b.size - a.size).slice(0, 5);
  return top.map((item) => ({
    ...item,
    pct: total ? (item.size / total) * 100 : 0,
  }));
}

function points(values, x, y, width, height) {
  const max = Math.max(...values, 1);
  return values
    .map((value, index) => {
      const px = x + (index / Math.max(values.length - 1, 1)) * width;
      const py = y + height - (value / max) * height;
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(" ");
}

function metricCard({ x, title, value, detail, values }) {
  const line = values?.length > 1 ? points(values, 16, 95, 150, 26) : null;
  return `
    <g transform="translate(${x} 20)">
      <rect class="panel" width="182" height="138" rx="10"/>
      <text class="body" x="16" y="28">${escapeXml(title)}</text>
      <text class="number" x="16" y="63" font-size="32">${escapeXml(value)}</text>
      <text class="muted small" x="16" y="85">${escapeXml(detail)}</text>
      ${line ? `<line class="rule" x1="16" y1="121" x2="166" y2="121"/>
      <polyline class="chart-line" points="${line}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<text class="muted small" x="16" y="117">Current public snapshot</text>`}
    </g>`;
}

function pulseCard({ x, y, title, value, detail }) {
  return `
    <g transform="translate(${x} ${y})">
      <rect class="panel" width="182" height="82" rx="10"/>
      <text class="body" x="15" y="23">${escapeXml(title)}</text>
      <text class="number" x="15" y="50" font-size="24">${escapeXml(value)}</text>
      <text class="muted small" x="15" y="71">${escapeXml(detail)}</text>
    </g>`;
}

function repositoryWorkCard({ y, activity }) {
  const { collectedAt, window, totals } = activity;
  const dates = `${window.from.slice(0, 10)} to ${window.to.slice(0, 10)} UTC`;
  const eventCount = (count, name) => `${fmt(count)} ${name} event${count === 1 ? "" : "s"}`;
  const cards = [
    ["PRs Reviewed", totals.reviewedPullRequests, eventCount(totals.reviewEvents, "review")],
    ["PRs Approved", totals.approvedPullRequests, eventCount(totals.approvalEvents, "approval")],
    ["PRs Authored", totals.authoredPullRequests, "Opened within the window"],
    ["Issues Authored", totals.authoredIssues, "Opened within the window"],
    ["Open Issues Assigned", totals.assignedOpenIssues, "Open at collection"],
    ["Open PRs Assigned", totals.assignedOpenPullRequests, "Open at collection"],
  ];
  return `
    <g transform="translate(28 ${y})">
      <text class="heading" x="0" y="0">Repository Work</text>
      <text class="muted small" x="776" y="0" text-anchor="end">NEEDYU · Tech Human · Personal repositories</text>
      <rect class="panel" x="0" y="20" width="776" height="232" rx="10"/>
      <text class="muted small" x="18" y="47">Authorship and reviews · ${escapeXml(dates)}</text>
      <text class="muted small" x="758" y="47" text-anchor="end">Collected ${escapeXml(collectedAt.slice(0, 10))} UTC</text>
      <line class="rule" x1="18" y1="62" x2="758" y2="62"/>
      <line class="rule" x1="18" y1="156" x2="758" y2="156"/>
      ${cards.map(([label, count, detail], index) => `
      <g transform="translate(${18 + (index % 3) * 253} ${index < 3 ? 86 : 180})">
        <text class="body" x="0" y="0">${escapeXml(label)}</text>
        <text class="accent number" x="0" y="33" font-size="30">${fmt(count)}</text>
        <text class="muted small" x="0" y="55">${escapeXml(detail)}</text>
      </g>`).join("")}
    </g>`;
}

function contributionMixCard({ x, y, mix, total }) {
  const centerX = 197;
  const centerY = 154;
  const horizontalExtent = 98;
  const verticalExtent = 42;
  const marks = [
    { count: mix.commits.total, dx: -horizontalExtent, dy: 0 },
    { count: mix.issues.total, dx: horizontalExtent, dy: 0 },
    { count: mix.reviews.total, dx: 0, dy: -verticalExtent },
    { count: mix.pullRequests.total, dx: 0, dy: verticalExtent },
  ];
  const percentage = ({ total: count, percent }) => count > 0 && count * 100 < total ? "&lt;1%" : `${percent}%`;
  return `
    <g transform="translate(${x} ${y})">
      <rect class="panel" width="394" height="270" rx="10"/>
      <text class="subtitle" x="18" y="31">Calendar Contribution Mix</text>
      <text class="muted small" x="18" y="52">${fmt(total)} API-visible classified actions, last 12 months</text>
      <line class="rule" x1="${centerX - horizontalExtent}" y1="${centerY}" x2="${centerX + horizontalExtent}" y2="${centerY}"/>
      <line class="rule" x1="${centerX}" y1="${centerY - verticalExtent}" x2="${centerX}" y2="${centerY + verticalExtent}"/>
      ${marks.filter(({ count }) => count > 0).map(({ count, dx, dy }) => {
        const endX = centerX + dx * count / total;
        const endY = centerY + dy * count / total;
        return `<line class="chart-line" x1="${centerX}" y1="${centerY}" x2="${endX}" y2="${endY}" stroke-width="2.5" stroke-linecap="round"/>
      <circle class="chart-mark" cx="${endX}" cy="${endY}" r="3"/>`;
      }).join("")}
      <circle class="chart-mark" cx="${centerX}" cy="${centerY}" r="3"/>
      <text class="number" x="24" y="142" font-size="17">${percentage(mix.commits)}</text>
      <text class="muted small" x="24" y="169">Commits</text>
      <text class="number" x="370" y="142" font-size="17" text-anchor="end">${percentage(mix.issues)}</text>
      <text class="muted small" x="370" y="169" text-anchor="end">Issues</text>
      <text class="muted small" x="${centerX}" y="83" text-anchor="middle">Calendar PR reviews</text>
      <text class="number" x="${centerX}" y="110" font-size="17" text-anchor="middle">${percentage(mix.reviews)}</text>
      <text class="number" x="${centerX}" y="240" font-size="17" text-anchor="middle">${percentage(mix.pullRequests)}</text>
      <text class="muted small" x="${centerX}" y="259" text-anchor="middle">Pull requests</text>
    </g>`;
}

function provenanceCard({ y, updated }) {
  const scopes = [
    ["Window", "12 months", "Rolling UTC interval"],
    ["Contributions", "Profile-wide", "Private details anonymized"],
    ["Repositories", "Public only", "Owner repos + languages"],
    ["Quality Evidence", "Not published", "Private by design"],
  ];
  return `
    <g transform="translate(28 ${y})">
      <text class="heading" x="0" y="0">Metrics &amp; Data Provenance</text>
      <text class="muted small" x="776" y="0" text-anchor="end">GitHub API · generated ${escapeXml(updated)} BRT</text>
      <rect class="panel" x="0" y="20" width="776" height="144" rx="10"/>
      <text class="muted small" x="18" y="47">Exact counts where available. Private details are anonymized and missing evidence is never shown as zero.</text>
      <line class="rule" x1="18" y1="62" x2="758" y2="62"/>
      ${scopes.map(([title, value, detail], index) => `
      <g transform="translate(${18 + index * 191} 91)">
        <text class="body" x="0" y="0">${title}</text>
        <text class="number" x="0" y="29" font-size="23">${value}</text>
        <text class="muted small" x="0" y="51">${detail}</text>
      </g>`).join("")}
    </g>`;
}

function projectCard(project, index) {
  const x = (index % 2) * 394;
  const y = Math.floor(index / 2) * 125;
  return `
    <g transform="translate(${x} ${y})">
      <rect class="panel" width="382" height="113" rx="10"/>
      <text class="subtitle" x="16" y="28">${escapeXml(project.name)}</text>
      <text class="body" x="16" y="52">${escapeXml(project.tagline)}</text>
      <text class="muted small" x="16" y="74">${escapeXml(project.evidence)}</text>
      <text class="accent small" x="16" y="97">${escapeXml(project.stage)}</text>
    </g>`;
}

function languageRow(lang, index) {
  const y = 52 + index * 32;
  const trackWidth = 450;
  const width = (lang.pct / 100) * trackWidth;
  return `
    <text class="body" x="18" y="${y}">${escapeXml(lang.name)}</text>
    <rect class="track" x="208" y="${y - 10}" width="${trackWidth}" height="7" rx="3.5"/>
    <rect class="chart-mark" x="208" y="${y - 10}" width="${width.toFixed(1)}" height="7" rx="3.5"/>
    <text class="number" x="758" y="${y}" font-size="16" text-anchor="end">${lang.pct.toFixed(1)}%</text>`;
}

const calendarLevels = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

function calendarCell(x, y, level) {
  return `<rect class="heat-${level}" x="${x}" y="${y}" width="10" height="10" rx="2"/>`;
}

function contributionGrid(weeks) {
  const step = 13;
  const monthName = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
  const cells = [];
  let lastMonth = "";
  let lastLabelX = -Infinity;
  for (const [index, week] of weeks.entries()) {
    const x = 58 + index * step;
    for (const day of week.contributionDays) {
      const month = day.date.slice(0, 7);
      if (month !== lastMonth && x >= lastLabelX + 40 && x < 746) {
        cells.push(`<text class="muted small" x="${x}" y="45">${monthName.format(new Date(day.date))}</text>`);
        lastMonth = month;
        lastLabelX = x;
      }
      cells.push(calendarCell(x, 53 + day.weekday * step, calendarLevels[day.contributionLevel] ?? (day.contributionCount ? 1 : 0)));
    }
  }
  return cells.join("\n");
}

function monthlyContributionSeries(days, months) {
  const byMonth = Object.fromEntries(months.map((m) => [m, 0]));
  for (const day of days) {
    const key = day.date.slice(0, 7);
    if (key in byMonth) {
      byMonth[key] += day.contributionCount;
    }
  }
  return months.map((m) => byMonth[m] || 0);
}

const data = await githubGraphql(gql, { login: USERNAME, from, to });
const user = data.user;
const collection = user.contributionsCollection;
const calendar = collection.contributionCalendar;
const weeks = calendar.weeks;
const days = weeks.flatMap((week) => week.contributionDays).sort((a, b) => a.date.localeCompare(b.date));
const repos = user.repositories.nodes || [];
const projects = PROJECTS;

const months = lastMonths(12);
const contributionSeries = monthlyContributionSeries(days, months);
const monthlyCounts = await monthlyContributionCounts(months);
const prSeries = monthlyCounts.prs;
const issueSeries = monthlyCounts.issues;

const localDateParts = Object.fromEntries(new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Sao_Paulo",
}).formatToParts(now).map(({ type, value }) => [type, value]));
const updated = `${localDateParts.year}-${localDateParts.month}-${localDateParts.day}`;
const totalContributions = calendar.totalContributions;
const privateContributions = collection.restrictedContributionsCount;
const publicRepos = user.repositories.totalCount;
const followers = user.followers.totalCount;
const publicStars = repos.reduce((sum, repo) => sum + repo.stargazerCount, 0);
const longestStreak = calcLongestStreak(days);
const currentStreak = calcCurrentStreak(days);
const activeDays = days.filter((day) => day.contributionCount > 0).length;
const averageActiveDay = activeDays ? totalContributions / activeDays : 0;
const bestDay = days.reduce(
  (best, day) => (day.contributionCount > best.contributionCount ? day : best),
  { date: updated, contributionCount: 0 },
);
const totalPrs = collection.totalPullRequestContributions;
const totalIssues = collection.totalIssueContributions;
const totalCommits = collection.totalCommitContributions;
const totalReviews = collection.totalPullRequestReviewContributions;
const languages = languageStats(repos);
const workActivity = await readWorkActivity(WORK_ACTIVITY_PATH, now);

const contributionMixTotal = totalCommits + totalIssues + totalPrs + totalReviews;
const contributionMixDenominator = Math.max(contributionMixTotal, 1);
const contributionMix = {
  commits: { total: totalCommits, percent: Math.round((totalCommits / contributionMixDenominator) * 100) },
  issues: { total: totalIssues, percent: Math.round((totalIssues / contributionMixDenominator) * 100) },
  pullRequests: { total: totalPrs, percent: Math.round((totalPrs / contributionMixDenominator) * 100) },
  reviews: { total: totalReviews, percent: Math.round((totalReviews / contributionMixDenominator) * 100) },
};

const metricsDocument = {
  schemaVersion: 2,
  generatedAt: now.toISOString(),
  generatedLocalDate: updated,
  displayTimeZone: "America/Sao_Paulo",
  window: { from, to, basis: "rolling-12-months-utc" },
  scope: {
    contributions: "GitHub profile contribution calendar; private repository details remain anonymized",
    activityBreakdown: "Contribution-type totals visible to this API credential; anonymized private activity is not classified by type",
    repositories: "Public, non-fork repositories owned by the profile",
    languages: "Bytes reported by GitHub for those public repositories",
    qualityEvidence: "Not published from private repositories; absence is not reported as zero",
  },
  github: {
    contributions: totalContributions,
    privateContributions,
    commits: totalCommits,
    pullRequests: totalPrs,
    issues: totalIssues,
    pullRequestReviews: totalReviews,
    activeDays,
    currentStreak,
    longestStreak,
    bestDay: { date: bestDay.date, contributions: bestDay.contributionCount },
    followers,
    publicRepositories: publicRepos,
    publicStars,
  },
  ...(workActivity ? { repositoryWork: workActivity } : {}),
  products: projects.map(({ name, tagline, stage, evidence }) => ({ name, tagline, stage, evidence })),
};
const previousMetrics = await readPreviousMetrics(METRICS_OUT);
validateMetrics(metricsDocument, days.length, previousMetrics);
const WORK_SECTION_Y = 852;
const WORK_SECTION_SPACING = workActivity ? 292 : 0;
const PROJECTS_SECTION_Y = 1589 + WORK_SECTION_SPACING;
const PUBLIC_LANGUAGES_Y = PROJECTS_SECTION_Y + Math.ceil(projects.length / 2) * 125 + 54;
const PUBLIC_LANGUAGES_HEIGHT = 32 * Math.max(languages.length, 1) + 16;
const SVG_HEIGHT = PUBLIC_LANGUAGES_Y + 20 + PUBLIC_LANGUAGES_HEIGHT + 28;
const stats = [
  ["Total contributions (last year)", fmt(totalContributions)],
  ["Private contributions", privateContributions > 0 ? fmt(privateContributions) : "Token gated"],
  ["Public repositories", fmt(publicRepos)],
  ["Followers", fmt(followers)],
  ["Stars on public repositories", fmt(publicStars)],
];
const svg = `<svg width="832" height="${SVG_HEIGHT}" viewBox="0 0 832 ${SVG_HEIGHT}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="title desc">
  <title id="title">Fernando Parreiras — GitHub activity and AI architecture</title>
  <desc id="desc">Selected AI architecture and engineering languages, GitHub activity counts and charts, contribution calendar, data provenance, and twelve product contexts. ${workActivity ? "Repository work is shown in a separate snapshot with its own scope and collection date. " : ""}The public repository language chart at the end reports GitHub byte shares.</desc>
  <style>
    text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; }
    .bg { fill: #ffffff; }
    .panel { fill: #f6f8fa; stroke: #d1d9e0; }
    .tint { fill: #f6f8fa; stroke: #d1d9e0; }
    .rule { stroke: #d1d9e0; }
    .heading, .subtitle, .number, .hero { fill: #1f2328; font-weight: 650; }
    .heading { font-size: 25px; }
    .subtitle { font-size: 20px; }
    .number { font-variant-numeric: tabular-nums; }
    .hero { font-family: Georgia, "Times New Roman", serif; font-weight: 400; letter-spacing: -1.5px; }
    .body { fill: #1f2328; font-size: 16px; }
    .muted { fill: #59636e; }
    .accent { fill: #0969da; font-weight: 650; }
    .brand-accent { fill: #d8ff57; stroke: #59636e; stroke-width: 0.75; }
    .small { font-size: 14px; }
    .track, .heat-0 { fill: #eaeef2; }
    .chart-line { stroke: #0969da; }
    .chart-mark { fill: #0969da; }
    .heat-1 { fill: #aceebb; }
    .heat-2 { fill: #4ac26b; }
    .heat-3 { fill: #2da44e; }
    .heat-4 { fill: #116329; }
    @media (prefers-color-scheme: dark) {
      .bg { fill: #0d1117; }
      .panel { fill: #151b23; stroke: #30363d; }
      .tint { fill: #151b23; stroke: #30363d; }
      .rule { stroke: #30363d; }
      .heading, .subtitle, .number, .hero { fill: #f0f6fc; }
      .body { fill: #c9d1d9; }
      .muted { fill: #9198a1; }
      .accent { fill: #58a6ff; }
      .brand-accent { stroke: none; }
      .track, .heat-0 { fill: #212830; }
      .chart-line { stroke: #58a6ff; }
      .chart-mark { fill: #58a6ff; }
      .heat-1 { fill: #0e4429; }
      .heat-2 { fill: #006d32; }
      .heat-3 { fill: #26a641; }
      .heat-4 { fill: #39d353; }
    }
  </style>
  <rect class="bg" width="832" height="${SVG_HEIGHT}" rx="16"/>

  <g transform="translate(28 48)">
    <rect class="brand-accent" x="0" y="-8" width="15" height="4" rx="2"/>
    <text class="muted small" x="25" y="0" letter-spacing="1.2">FERNANDO PARREIRAS · FOUNDER · AI SYSTEMS ARCHITECT &amp; ENGINEER</text>
    <text class="hero" x="0" y="59" font-size="51">Building AI that serves people</text>
    <text class="body" x="0" y="91" style="font-size: 20px">Founder @ Trustyu.ai · Tech Human · needyu.ai · POR.life</text>
    <text class="muted" x="0" y="121" font-size="16">Agentic systems, durable memory and evidence-qualified engineering with human authority.</text>
    <g transform="translate(0 139)">
      ${[
        ["Trustyu.ai", 96], ["FORGE 3.3", 105], ["AI Works", 91], ["Agentic AI", 105],
        ["Durable Memory", 144], ["Evals", 61], ["Human Gates", 119],
      ].map(([label, width], index, chips) => {
        const x = chips.slice(0, index).reduce((sum, [, previousWidth]) => sum + previousWidth + 8, 0);
        return `<rect class="panel" x="${x}" width="${width}" height="30" rx="5"/><text class="body" x="${x + width / 2}" y="20" text-anchor="middle">${escapeXml(label)}</text>`;
      }).join("")}
    </g>
    <g transform="translate(0 188)">
      <rect class="tint" width="776" height="113" rx="10"/>
      <text class="accent" x="18" y="29" font-size="17">${escapeXml(FAITH_STATEMENT)}</text>
      <text class="muted small" x="758" y="29" text-anchor="end">${escapeXml(FAITH_REFERENCES)}</text>
      <text class="body" x="18" y="58">Jesus Christ is my only Savior and true CEO. Every business, product, and decision</text>
      <text class="body" x="18" y="81">is submitted to Him.</text>
      <text class="muted small" x="758" y="94" text-anchor="end">Faith and work, united by purpose.</text>
    </g>
  </g>

  <g transform="translate(28 394)">
    <text class="heading" x="0" y="0">GitHub Stats</text>
    <rect class="panel" x="0" y="20" width="382" height="178" rx="10"/>
    ${stats.map(([label, value], index) => `
    <text class="body" x="18" y="${52 + index * 32}">${escapeXml(label)}</text>
    <text class="number" x="362" y="${52 + index * 32}" text-anchor="end" font-size="18">${escapeXml(value)}</text>
    ${index < stats.length - 1 ? `<line class="rule" x1="18" y1="${63 + index * 32}" x2="364" y2="${63 + index * 32}"/>` : ""}`).join("")}
    <g transform="translate(394)">
      <text class="heading" x="0" y="0">AI Architecture &amp; Engineering</text>
      <rect class="panel" x="0" y="20" width="382" height="178" rx="10"/>
      ${ENGINEERING_LANGUAGES.map(([language, role], index) => `
      <text class="body" x="18" y="${50 + index * 29}" font-weight="650">${escapeXml(language)}</text>
      <text class="muted small" x="364" y="${50 + index * 29}" text-anchor="end">${escapeXml(role)}</text>
      <line class="rule" x1="18" y1="${61 + index * 29}" x2="364" y2="${61 + index * 29}"/>`).join("")}
      <text class="muted small" x="18" y="176">Selected languages across product engineering</text>
      <circle class="brand-accent" cx="360" cy="171" r="3.5"/>
    </g>
  </g>

  <g transform="translate(28 637)">
    <text class="heading" x="0" y="0">Contributions (last year)</text>
    <text class="muted small" x="776" y="0" text-anchor="end">Updated ${updated} BRT</text>
    <rect class="panel" x="0" y="20" width="776" height="150" rx="10"/>
    <text class="muted small" x="16" y="76">Mon</text>
    <text class="muted small" x="16" y="102">Wed</text>
    <text class="muted small" x="16" y="128">Fri</text>
    ${contributionGrid(weeks)}
    <text class="muted small" x="599" y="155">Less</text>
    ${Object.values(calendarLevels).map((level) => calendarCell(638 + level * 16, 145, level)).join("")}
    <text class="muted small" x="722" y="155">More</text>
  </g>

  ${workActivity ? repositoryWorkCard({ y: WORK_SECTION_Y, activity: workActivity }) : ""}

  <g transform="translate(28 ${WORK_SECTION_Y + WORK_SECTION_SPACING})">
    <text class="heading" x="0" y="0">GitHub Calendar Activity</text>
    <text class="muted small" x="776" y="0" text-anchor="end">Daily + on-demand refresh</text>
    ${metricCard({ x: 0, title: "Contributions", value: fmt(totalContributions), detail: "Last 12 months", values: contributionSeries })}
    ${metricCard({ x: 198, title: "Calendar PRs", value: fmt(totalPrs), detail: "Credential-visible subset", values: prSeries })}
    ${metricCard({ x: 396, title: "Calendar Issues", value: fmt(totalIssues), detail: "Credential-visible subset", values: issueSeries })}
    ${metricCard({ x: 594, title: "Repositories", value: fmt(publicRepos), detail: "Public owner repos" })}
  </g>

  <g transform="translate(28 ${1055 + WORK_SECTION_SPACING})">
    <text class="heading" x="0" y="0">Git Pulse</text>
    <text class="muted small" x="114" y="0">GitHub calendar · last 12 months</text>
    ${pulseCard({ x: 0, y: 20, title: "Commits", value: fmt(totalCommits), detail: "API-visible activity" })}
    ${pulseCard({ x: 191, y: 20, title: "Calendar PR Reviews", value: fmt(totalReviews), detail: "Credential-visible subset" })}
    ${pulseCard({ x: 0, y: 114, title: "Active Days", value: fmt(activeDays), detail: `${Math.round((activeDays / days.length) * 100)}% of days` })}
    ${pulseCard({ x: 191, y: 114, title: "Avg Active Day", value: averageActiveDay.toFixed(1), detail: "Contributions/day" })}
    ${pulseCard({ x: 0, y: 208, title: "Best Day", value: fmt(bestDay.contributionCount), detail: dateLabel(bestDay.date) })}
    ${pulseCard({ x: 191, y: 208, title: "Current Streak", value: `${fmt(currentStreak)}d`, detail: `Longest ${fmt(longestStreak)}d` })}
    ${contributionMixCard({ x: 382, y: 20, mix: contributionMix, total: contributionMixTotal })}
  </g>

  ${provenanceCard({ y: 1379 + WORK_SECTION_SPACING, updated })}

  <g transform="translate(28 ${PROJECTS_SECTION_Y})">
    <text class="heading" x="0" y="0">Architecture &amp; Product Contexts</text>
    <text class="muted small" x="776" y="0" text-anchor="end">Public context + evidence-qualified stage</text>
    <g transform="translate(0 20)">
      ${projects.map(projectCard).join("")}
    </g>
  </g>

  <g transform="translate(28 ${PUBLIC_LANGUAGES_Y})">
    <text class="heading" x="0" y="0">Public Repository Language Mix</text>
    <text class="muted small" x="776" y="0" text-anchor="end">Public owner repos · GitHub byte share</text>
    <rect class="panel" x="0" y="20" width="776" height="${PUBLIC_LANGUAGES_HEIGHT}" rx="10"/>
    ${languages.length ? languages.map(languageRow).join("") : `<text class="muted small" x="18" y="52">No public language data</text>`}
  </g>
</svg>`;

await fs.mkdir(OUT.split("/").slice(0, -1).join("/"), { recursive: true });
await fs.writeFile(OUT, svg.replace(/^[ \t]+$/gm, ""), "utf8");
console.log(`Generated ${OUT}`);
await fs.mkdir(METRICS_OUT.split("/").slice(0, -1).join("/"), { recursive: true });
await fs.writeFile(METRICS_OUT, `${JSON.stringify(metricsDocument, null, 2)}\n`, "utf8");
console.log(`Generated ${METRICS_OUT}`);

if (UPDATE_README) {
  const repository = process.env.GITHUB_REPOSITORY || `${USERNAME}/${USERNAME}`;
  const ref = process.env.PROFILE_DASHBOARD_REF || "main";
  const cacheKey = process.env.PROFILE_DASHBOARD_CACHE_KEY;
  const cacheSuffix = cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : "";
  const assetUrl = `https://raw.githubusercontent.com/${repository}/${ref}/${OUT}${cacheSuffix}`;
  const dashboardUrlPattern = /https:\/\/raw\.githubusercontent\.com\/[^/\s"]+\/[^/\s"]+\/[^/\s"]+\/assets\/profile-dashboard[^\s"]*\.svg(?:\?[^\s"]*)?/;
  const readme = await fs.readFile(README_PATH, "utf8");

  if (!dashboardUrlPattern.test(readme)) {
    throw new Error(`Could not find the dashboard image URL in ${README_PATH}`);
  }

  const snapshotPattern = /<!-- profile-metrics:start -->[\s\S]*?<!-- profile-metrics:end -->/;
  if (!snapshotPattern.test(readme)) {
    throw new Error(`Could not find the metrics snapshot markers in ${README_PATH}`);
  }
  const snapshot = `<!-- profile-metrics:start -->
Updated **${updated}** · [exact UTC window and JSON](assets/profile-metrics.json) · scheduled daily via GitHub Actions.

| Rolling 12-month activity | Count |
| --- | ---: |
| Profile contributions | ${fmt(totalContributions)} |
| Anonymized private contributions | ${fmt(privateContributions)} |
| Calendar-visible commits | ${fmt(totalCommits)} |
| Calendar-visible authored pull requests | ${fmt(totalPrs)} |
| Calendar-visible authored issues | ${fmt(totalIssues)} |
| Calendar-visible PR reviews | ${fmt(totalReviews)} |
| Active days | ${fmt(activeDays)} |
| Current / longest streak | ${fmt(currentStreak)} / ${fmt(longestStreak)} days |
| Public owner repositories / stars | ${fmt(publicRepos)} / ${fmt(publicStars)} |
| Followers | ${fmt(followers)} |

The breakdown above comes from the contribution calendar visible to the workflow. GitHub also reports private contributions as an anonymized aggregate. The repository work snapshot below measures review submissions, authored items and current assignments separately. [Methodology and limitations](docs/profile-metrics-methodology.md).
<!-- profile-metrics:end -->`;
  let nextReadme = readme.replace(dashboardUrlPattern, assetUrl).replace(snapshotPattern, snapshot);
  if (workActivity) {
    const workPattern = /<!-- profile-work:start -->[\s\S]*?<!-- profile-work:end -->/;
    if (!workPattern.test(readme)) {
      throw new Error(`Could not find the repository work markers in ${README_PATH}`);
    }
    const { collectedAt, window, totals } = workActivity;
    const workSnapshot = `<!-- profile-work:start -->
Authenticated snapshot collected on **${collectedAt.slice(0, 10)} UTC** across NEEDYU, Tech Human and personal repositories visible to the account. Review and authorship window: **${window.from.slice(0, 10)} to ${window.to.slice(0, 10)} UTC** (end date excluded). Open assignments reflect the collection date.

| Repository activity | Count |
| --- | ---: |
| Pull requests reviewed | ${fmt(totals.reviewedPullRequests)} |
| Submitted reviews | ${fmt(totals.reviewEvents)} |
| Pull requests approved | ${fmt(totals.approvedPullRequests)} |
| Approval submissions | ${fmt(totals.approvalEvents)} |
| Issues opened | ${fmt(totals.authoredIssues)} |
| Open issues assigned | ${fmt(totals.assignedOpenIssues)} |
| Pull requests opened | ${fmt(totals.authoredPullRequests)} |
| Open pull requests assigned | ${fmt(totals.assignedOpenPullRequests)} |

[Aggregate source and timestamp](${WORK_ACTIVITY_PATH}) · [Definitions and coverage](docs/profile-metrics-methodology.md#repository-work-snapshot)
<!-- profile-work:end -->`;
    nextReadme = nextReadme.replace(workPattern, workSnapshot);
  }
  await fs.writeFile(README_PATH, nextReadme, "utf8");
  console.log(`Updated ${README_PATH} to reference ${OUT}`);
}
