// Which one topic a migration filename belongs to: a sub-token narrows its parent, and a name with none or two has no owner.
export interface MigrationTopic {
  readonly token: string;
  readonly owner: string;
}

export interface MigrationSubtoken {
  readonly token: string;
  readonly parent: string;
  readonly owner: string;
}

export const MIGRATION_TOPICS: readonly MigrationTopic[] = [
  { token: "baseline", owner: "BP-002" },
  { token: "rls", owner: "BP-002" },
  { token: "domainblocks", owner: "BP-002" },
  { token: "users", owner: "BP-017" },
  { token: "sites", owner: "BP-017" },
  { token: "scans", owner: "BP-012" },
  { token: "fetches", owner: "BP-007" },
  { token: "opportunities", owner: "BP-013" },
  { token: "drafts", owner: "BP-014" },
  { token: "publications", owner: "BP-045" },
  { token: "destinations", owner: "BP-058" },
  { token: "leads", owner: "BP-029" },
  { token: "suppressions", owner: "BP-029" },
  { token: "jobs", owner: "issue 799" },
  { token: "limits", owner: "issue 2152" },
];

export const MIGRATION_SUBTOKENS: readonly MigrationSubtoken[] = [
  { token: "users_billing", parent: "users", owner: "BP-030" },
  { token: "users_provisioning", parent: "users", owner: "BP-032" },
  { token: "users_subscription", parent: "users", owner: "BP-060" },
  { token: "users_identity", parent: "users", owner: "BP-061" },
  { token: "users_erasure", parent: "users", owner: "BP-063" },
  { token: "sites_provisioning", parent: "sites", owner: "BP-031" },
  { token: "sites_hosting", parent: "sites", owner: "BP-060" },
  { token: "sites_setup", parent: "sites", owner: "BP-033" },
  { token: "sites_erasure", parent: "sites", owner: "BP-063" },
  { token: "scans_freepath", parent: "scans", owner: "BP-023" },
  { token: "scans_verdict", parent: "scans", owner: "BP-024" },
  { token: "scans_gallery", parent: "scans", owner: "SPEC.md §2 Gallery lists every report" },
  { token: "opportunities_core", parent: "opportunities", owner: "BP-040" },
  { token: "opportunities_supply", parent: "opportunities", owner: "BP-041" },
  { token: "opportunities_verdicts", parent: "opportunities", owner: "BP-051" },
  { token: "drafts_core", parent: "drafts", owner: "BP-042" },
  { token: "drafts_claims", parent: "drafts", owner: "BP-043" },
  { token: "drafts_publishing", parent: "drafts", owner: "BP-045" },
  { token: "sites_publishing", parent: "sites", owner: "BP-045" },
  { token: "drafts_veto", parent: "drafts", owner: "BP-046" },
  { token: "sites_settings", parent: "sites", owner: "BP-057" },
  { token: "sites_profile", parent: "sites", owner: "SPEC.md §12 ruling 8" },
  { token: "sites_content", parent: "sites", owner: "SPEC.md §7 2026-09-20" },
];

export function topicOf(filename: string): MigrationTopic | null {
  const base = filename
    .replace(/^.*\//, "")
    .replace(/\.sql$/, "");
  const words = base.split("_").filter((word) => word.length > 0);

  const subtokenMatches = MIGRATION_SUBTOKENS.filter((sub) =>
    containsSubsequence(words, sub.token.split("_"))
  );
  const parentsConsumed = new Set(subtokenMatches.map((sub) => sub.parent));

  const topicMatches = MIGRATION_TOPICS.filter(
    (topic) => words.includes(topic.token) && !parentsConsumed.has(topic.token)
  );

  const matches: MigrationTopic[] = [
    ...subtokenMatches.map((sub) => ({ token: sub.token, owner: sub.owner })),
    ...topicMatches,
  ];

  if (matches.length !== 1) return null;
  const [only] = matches;
  return only ?? null;
}

function containsSubsequence(
  haystack: readonly string[],
  needle: readonly string[]
): boolean {
  if (needle.length === 0) return false;
  for (let start = 0; start + needle.length <= haystack.length; start++) {
    let matched = true;
    for (let offset = 0; offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}
