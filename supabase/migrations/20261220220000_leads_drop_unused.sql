-- Drops what no code reads, after the production reads proved it unused (SPEC §12 Recovery).
-- `drafts.opened_at` stays: it holds written rows.
drop index if exists idx_drafts_veto_reminder_due;
alter table drafts drop column if exists veto_reminded_at;
alter table leads
  drop column if exists draft_sent_at,
  drop column if exists first_page_title,
  drop column if exists first_page_markdown;
-- The mentions reference their week, so they go first.
drop table if exists llm_mentions;
drop table if exists llm_mention_reads;
