import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const login = "fernandoparreiras";
const owners = ["org:needyuai", "org:TECH-HUMAN", `user:${login}`];
const submittedStates = new Set(["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED"]);
const reviewFields = `
  totalCount
  pageInfo { hasNextPage endCursor }
  nodes { id author { login } state submittedAt }
`;

const searchReviews = `query ReviewSearch($term: String!, $after: String, $login: String!) {
  search(query: $term, type: ISSUE, first: 30, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        id
        repository { owner { login } }
        reviews(first: 15, author: $login) { ${reviewFields} }
      }
    }
  }
}`;

const nextReviews = `query ReviewPage($id: ID!, $after: String!, $login: String!) {
  node(id: $id) {
    ... on PullRequest {
      reviews(first: 100, after: $after, author: $login) { ${reviewFields} }
    }
  }
}`;

function utcWindow(args, now) {
  const date = args[0] ?? now.toISOString().slice(0, 10);
  if (args.length > 1 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Usage: node scripts/collect-profile-work-activity.mjs [YYYY-MM-DD UTC end date, exclusive]");
  }
  const end = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(+end) || end.toISOString().slice(0, 10) !== date || end > now) {
    throw new Error("The UTC end date must exist and must be today or earlier.");
  }
  const start = new Date(end);
  start.setUTCFullYear(end.getUTCFullYear() - 1);
  if (start.getUTCMonth() !== end.getUTCMonth()) start.setUTCDate(0);
  return { from: start.toISOString(), to: end.toISOString() };
}

async function github(args, label, validate = value => value) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { stdout } = await exec("gh", ["api", ...args], { maxBuffer: 8 * 1024 * 1024, timeout: 40_000 });
      return validate(JSON.parse(stdout));
    } catch (error) {
      if (error.code === "ENOENT") throw new Error("Install the GitHub CLI and authenticate as fernandoparreiras.");
      if (attempt === 3) {
        throw new Error(`GitHub ${label} did not return complete data after 3 attempts. Check CLI authentication, organization SSO and rate limits, then retry.`);
      }
      await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }
}

function graphql(query, variables) {
  const fields = Object.entries(variables).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
  return github(["graphql", "-f", `query=${query}`, ...fields], "GraphQL query", response => {
    if (!response.data || response.errors?.length) throw new Error("Partial GraphQL response.");
    return response.data;
  });
}

function searchCount(term) {
  return github(["--method", "GET", "search/issues", "-f", `q=${term}`, "-F", "per_page=1"], "search count", response => {
    if (response.incomplete_results !== false || !Number.isSafeInteger(response.total_count) || response.total_count < 0) {
      throw new Error("Incomplete search count.");
    }
    return response.total_count;
  });
}

function advance(pageInfo, cursors) {
  if (!pageInfo || typeof pageInfo.hasNextPage !== "boolean") throw new Error("Missing pagination metadata.");
  if (!pageInfo.hasNextPage) return null;
  const cursor = pageInfo.endCursor;
  if (!cursor || cursors.has(cursor)) throw new Error("A pagination cursor did not advance. Run the collection again.");
  cursors.add(cursor);
  return cursor;
}

async function allReviews(pull) {
  let page = pull.reviews;
  const expected = page?.totalCount;
  const cursors = new Set();
  const reviews = [];
  let after;
  do {
    if (!page || page.totalCount !== expected || !Array.isArray(page.nodes)) {
      throw new Error("A review connection changed or went missing. Run the collection again.");
    }
    reviews.push(...page.nodes);
    after = advance(page.pageInfo, cursors);
    if (after) {
      const data = await graphql(nextReviews, { id: pull.id, after, login });
      page = data.node?.reviews;
    }
  } while (after);
  if (reviews.length !== expected || reviews.some(review => !review?.id) ||
      new Set(reviews.map(review => review.id)).size !== expected) {
    throw new Error("Review pages did not reconcile with the reported count. Run the collection again.");
  }
  return reviews;
}

function emptyTotals() {
  return {
    reviewEvents: 0,
    reviewedPullRequests: 0,
    approvalEvents: 0,
    approvedPullRequests: 0,
    authoredIssues: 0,
    assignedOpenIssues: 0,
    authoredPullRequests: 0,
    assignedOpenPullRequests: 0,
  };
}

async function collectReviews(scope, window, totals) {
  const term = `${scope} is:pr reviewed-by:${login} updated:>=${window.from} created:<${window.to} sort:created-asc`;
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  const indexed = await searchCount(term);
  if (indexed >= 1000) {
    throw new Error("Review search reached GitHub's 1,000-result limit. Partition the candidate search by PR creation date before refreshing the snapshot.");
  }
  const pulls = new Set();
  const cursors = new Set();
  const owner = scope.split(":")[1].toLowerCase();
  let after;
  do {
    const { search } = await graphql(searchReviews, { term, login, ...(after ? { after } : {}) });
    if (!search || search.issueCount !== indexed || !Array.isArray(search.nodes)) {
      throw new Error("Review search count changed or was incomplete. Run the collection again.");
    }
    for (const pull of search.nodes) {
      if (!pull?.id || pulls.has(pull.id) || pull.repository?.owner?.login?.toLowerCase() !== owner) {
        throw new Error("Review search returned a duplicate, missing or out-of-scope candidate. Run the collection again.");
      }
      pulls.add(pull.id);
      const reviews = await allReviews(pull);
      const submitted = reviews.filter(review => {
        const timestamp = Date.parse(review.submittedAt);
        return review.author?.login?.toLowerCase() === login && submittedStates.has(review.state) &&
          timestamp >= from && timestamp < to;
      });
      const approvals = submitted.filter(review => review.state === "APPROVED").length;
      totals.reviewEvents += submitted.length;
      totals.reviewedPullRequests += Number(submitted.length > 0);
      totals.approvalEvents += approvals;
      totals.approvedPullRequests += Number(approvals > 0);
    }
    after = advance(search.pageInfo, cursors);
  } while (after);
  if (pulls.size !== indexed) throw new Error("Review search pages did not reconcile with the indexed count. Run the collection again.");
}

async function collectOwner(scope, window) {
  const totals = emptyTotals();
  const lastSecond = new Date(Date.parse(window.to) - 1000).toISOString();
  const authored = `author:${login} created:${window.from}..${lastSecond}`;
  const assigned = `assignee:${login} is:open`;
  totals.authoredIssues = await searchCount(`${scope} is:issue ${authored}`);
  totals.assignedOpenIssues = await searchCount(`${scope} is:issue ${assigned}`);
  totals.authoredPullRequests = await searchCount(`${scope} is:pr ${authored}`);
  totals.assignedOpenPullRequests = await searchCount(`${scope} is:pr ${assigned}`);
  await collectReviews(scope, window, totals);
  return totals;
}

try {
  const window = utcWindow(process.argv.slice(2), new Date());
  const viewer = await github(["user", "--jq", "{login}"], "identity check");
  if (viewer.login?.toLowerCase() !== login) throw new Error("Authenticate the GitHub CLI as fernandoparreiras before collecting this profile.");
  const totals = emptyTotals();
  for (const result of await Promise.all(owners.map(scope => collectOwner(scope, window)))) {
    for (const key of Object.keys(totals)) totals[key] += result[key];
  }
  console.log(JSON.stringify({ schemaVersion: 1, collectedAt: new Date().toISOString(), window, totals }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
