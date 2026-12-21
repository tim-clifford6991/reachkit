# reachkit

Read `README.md` (nine features, what delivered means), then `docs/PROCESS.md` › Current, including Coherence. A session that is deciding also reads `docs/SPEC.md` §0 and the code for the behavior in question. A session that is building reads the SPEC section the issue names. UI: `docs/DESIGN.md`. Operating the box and the vendors: `docs/RUNBOOK.md`.

Ship the one outcome on the issue: the cause, what it deletes, the rows the pull request replaces (`docs/PROCESS.md` rule 2). Do not file a second issue.

Anything written for the owner is a few short sentences: the result, the decision needed, and the evidence (owner, 2026-12-20).

## Don't

- Never add a custom component, CSS sheet, token set, or SVG chart where daisyUI or Recharts covers it. Do not wrap daisyUI in a new `Btn`/`Card`.
- Never match pixels or copy markup from a board; it says what a screen holds, daisyUI classes say how it looks. Never add a UI dependency that is not on `docs/DESIGN.md`’s list.
- The `seo-audit` skill does not open ReachKit issues. A finding it would file goes to the product manager first. Vendor skills (daisyUI, Stripe, Supabase, Resend, Vercel) do not add a product rule.
- Never copy a rule into a memory file or into `/root/ops` that these pages do not already state.
- A decision is the harness (`/root/ops/bin/trial-judge`). Do not start copywriter, seo-master, commercialization, customer-success, growth-marketing, architect, or strategist (owner, 2026-12-20). engineer, release-qa, the daily check, the product manager, and a blocking UX read stay.
- Never keep something only because a test, gate, ruling or approved file protects it; where a library does the job, delete the custom version and its test (owner 2026-09-25, #1105).
- Never add a check that can stop a topic or a page unless it enforces one of the five reasons in `docs/PROCESS.md` rule 1 (a duplicate, not for this business, unsupported, harm, a cap); everything else is a ranking weight (owner 2026-11-23).
- Never enforce a reason twice: extend its one check, never a copy in derive, plan or write.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
