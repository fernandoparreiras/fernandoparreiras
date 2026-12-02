# Profile metrics — methodology and disclosure

> This document defines the sources and scope of the activity figures on Fernando Parreiras' GitHub profile.

## Update policy

The dashboard is scheduled daily at 10:17 UTC (**07:17 America/Sao_Paulo**) and can also be refreshed on demand. GitHub may delay scheduled workflows. Each successful refresh updates:

- `assets/profile-dashboard-work.svg`, the visual dashboard;
- `assets/profile-metrics.json`, the machine-readable snapshot;
- the dashboard URL in `README.md`, with a cache key tied to the workflow run;
- a plain-text Markdown metrics table in `README.md`, generated from the same snapshot for accessible reading.

The generator is public in [`scripts/generate-profile-dashboard.mjs`](../scripts/generate-profile-dashboard.mjs). The workflow uses GitHub's ephemeral workflow token for public and anonymized profile signals; an optional dedicated profile token can extend API scope without being written to generated artifacts. Every refresh is checked against the previous snapshot, and an abnormal loss of profile-wide coverage fails before publication.

## Sources and definitions

| Metric | Public definition |
| --- | --- |
| Contributions | GitHub's profile contribution calendar for a rolling 12-month UTC interval. GitHub determines what qualifies as a contribution. |
| Private contributions | GitHub's anonymized restricted-contribution count. Repository, organization, customer, and content details are not published. |
| Calendar-visible commits, issues, pull requests, and reviews | Contribution-type totals returned by GitHub's contribution calendar to the profile workflow. GitHub applies calendar eligibility and credential visibility rules. Anonymized private activity is reported separately as an aggregate. |
| Calendar contribution mix | Shares of classified calendar activities visible to the workflow. Unclassified private contributions and the repository work snapshot have separate scopes. |
| Active day and streaks | Derived only from days where GitHub reports at least one contribution. An incomplete current UTC day with zero activity is excluded from the current-streak calculation; the best day is the highest calendar count in the interval. |
| Public repositories and stars | Current, non-fork repositories owned by this profile and the stars on those repositories. No historical repository trend is fabricated. |
| Public repository language mix | Byte proportions reported by GitHub for the public owner repositories, shown after the project panels. |
| AI architecture and engineering | A curated view of languages and their documented roles in product engineering. See the [public architecture map](trustyu-ai-architecture.md) for product context. |
| Followers | Current total returned by GitHub for the public profile. A follower count is a reach signal, not a technical-quality score. |
| Product stages | Editorial, evidence-qualified labels maintained from the public architecture map. They are not inferred from commit volume or repository recency. |

The generator uses GitHub's contribution API for calendar type totals and their monthly series. The same JSON includes the independently dated repository work snapshot under `repositoryWork`.

## Repository work snapshot

The [aggregate snapshot](../assets/profile-work-activity.json) measures activity recorded under `fernandoparreiras` in repositories visible to the authenticated account across NEEDYU (`needyuai`), Tech Human (`TECH-HUMAN`) and personal repositories. It uses a fixed UTC interval shown alongside the numbers. Assignment totals are a point-in-time count of open items, regardless of their creation date.

| Metric | How it is counted |
| --- | --- |
| Pull requests reviewed | Distinct PRs with at least one review submitted by the account during the interval. GitHub's reviewer search identifies candidates. The review records confirm author, submission time and state. Pending drafts are excluded. |
| Submitted reviews | Individual submitted review records, including comments, changes requested, approvals and dismissed reviews. Multiple submissions can belong to one PR. |
| Pull requests approved / approval submissions | Distinct PRs and individual records with a review by the account in the interval whose current review state is `APPROVED`. Dismissed records are counted under submitted reviews. |
| Issues and pull requests opened | Items whose recorded GitHub author is the account and whose creation time falls inside the interval. |
| Open issues and pull requests assigned | Items currently open and assigned to the account. Multiple assignees are possible. Assignment is a measure of responsibility, separate from contribution credit. |

Coverage depends on GitHub's search index and the authenticated account's access. Account attribution indicates who GitHub recorded for the event. Organization activity can include automation or assisted work. The public files contain aggregate counts and dates. The daily workflow refreshes the calendar while carrying forward the last authenticated repository snapshot and its collection date.

To refresh the repository snapshot, run the local collector with the GitHub CLI signed in as the profile owner. The optional date is the exclusive UTC end of the authorship and review window and defaults to the start of today UTC. Write the output to a temporary file, check the result and its scope, and then update the public aggregate in `assets/profile-work-activity.json`.

```sh
node scripts/collect-profile-work-activity.mjs > /tmp/profile-work-activity.json
```

The collector refuses incomplete searches or review pages. See GitHub's documentation on [issue and PR search](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests) and [submitted reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request).

## Deliberate exclusions

Private CI, security, SAST, smoke, and specification-gate totals are not published by this profile. Lack of public visibility is shown as **not published**, never as zero.

The artifacts also omit credentials, private repository names, customer identifiers, private issue or pull-request links, internal endpoints, operational topology, and customer evidence.

## Known limitations

- GitHub timestamps profile contributions in UTC, so a local-day boundary may differ.
- The rolling window changes every day; an older contribution can leave the interval while a new one enters.
- GitHub visibility, organization SSO, token scope, and contribution-counting rules affect what the API returns.
- The native profile page and this snapshot can differ because of timing, window boundaries, and visibility. A discrepancy is recorded as a limitation; it is not reconciled by inventing a total or expanding the scope of only one metric.
- Automated activity can increase activity counts. Counts do not establish human effort, business outcome, reliability, adoption, or production readiness.
- A merged implementation, a successful workflow, a deployment, public behavior, and an operating outcome remain separate states.

For product and architecture status, use the [public Trustyu AI architecture map](trustyu-ai-architecture.md), which applies explicit evidence language and disclosure boundaries.
