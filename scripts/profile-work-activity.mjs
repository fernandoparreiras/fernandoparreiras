import fs from "node:fs/promises";

const countKeys = [
  "reviewEvents",
  "reviewedPullRequests",
  "approvalEvents",
  "approvedPullRequests",
  "authoredIssues",
  "assignedOpenIssues",
  "authoredPullRequests",
  "assignedOpenPullRequests",
];

export async function readWorkActivity(path, now) {
  let document;
  try {
    document = JSON.parse(await fs.readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }

  if (document?.schemaVersion !== 1) throw new Error("Unsupported repository work snapshot schema.");
  const timestamps = [document.window?.from, document.window?.to, document.collectedAt];
  const [from, to, collectedAt] = timestamps.map((value) => Date.parse(value));
  if (
    timestamps.some((value) => typeof value !== "string" || !value.endsWith("Z")) ||
    ![from, to, collectedAt].every(Number.isFinite) ||
    from >= to || to > collectedAt || collectedAt > now.getTime()
  ) {
    throw new Error("Invalid repository work snapshot dates.");
  }

  const totals = {};
  for (const key of countKeys) {
    const value = document.totals?.[key];
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(`Invalid repository work count: ${key}`);
    }
    totals[key] = value;
  }
  if (
    totals.reviewedPullRequests > totals.reviewEvents ||
    totals.approvedPullRequests > totals.approvalEvents ||
    totals.approvedPullRequests > totals.reviewedPullRequests ||
    totals.approvalEvents > totals.reviewEvents
  ) {
    throw new Error("Repository work review counts are inconsistent.");
  }

  return {
    schemaVersion: 1,
    collectedAt: new Date(collectedAt).toISOString(),
    window: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    totals,
  };
}
