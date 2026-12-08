-- supabase/migrations/20261208120000_leads_deadline_mails.sql
--
-- The launch's deadline mails, recorded on the lead they went to: `{"open": "<sent at>", ...}`, so a re-run sends none twice
-- and the opening-day mail's 24 hours are counted from its first send. Docs: docs/DESIGN.md *Free-scan nurture*.
-- Expand-only: one new column with a default, which old code never reads, and the file re-runs cleanly.

alter table leads add column if not exists deadline_mails jsonb not null default '{}'::jsonb;
