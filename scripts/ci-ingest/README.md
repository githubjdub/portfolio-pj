# Congress & Insiders ingest

Loads trades from official filings into Supabase for the **Congress & Insiders** tab, creates alerts for
Pro members' watch lists, and sends phone/desktop notifications (Web Push).

| Source | Where | How often |
| --- | --- | --- |
| Insider trades | SEC EDGAR Form 4 (latest-filings feed) | every 20 min on weekdays |
| House trades | Clerk's yearly PTR index + PDFs (typed filings; scanned paper is skipped) | every 20 min on weekdays |
| Senate trades | efdsearch.senate.gov, through headless Chromium | every 4 hours |
| Members, parties, committees | unitedstates/congress-legislators | every 4 hours |
| Arena estimates (Congress + hedge fund returns) | trades above + SEC 13F filings + Yahoo prices | daily |

It runs in GitHub Actions: `.github/workflows/congress-insiders.yml`.

## One-time setup

1. Run the migration `supabase/migrations/20270102000000_congress_insiders.sql`, or paste
   `supabase/setup/all_migrations.sql` into the Supabase SQL editor. It's safe to run more than once.
2. Make keys for notifications: `npx web-push generate-vapid-keys`.
3. In GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add:
   - `SUPABASE_URL`: `https://<project-ref>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY`: Supabase → Project Settings → API → `service_role` key
   - `SEC_USER_AGENT`: a name and a contact email, e.g. `Folio Analyzer admin@yourdomain.com` (the SEC requires one)
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: from step 2
   - `VAPID_SUBJECT`: `mailto:` plus your contact email
   - `OPENFIGI_API_KEY` (optional): free key from openfigi.com. It speeds up matching 13F CUSIPs to tickers for the Arena
4. **Actions → Congress & insider trades → Run workflow** once, with sources `members sec house senate`
   and, to fill the tab right away, `backfill_days` = `5`.

For the **In the Arena** tab, run it once more with sources `arena` after Congress trades have loaded
(it then runs daily on its own). Run the migration `20270103000000_arena.sql` first.

The public key is copied into `public_config` on every run, so the site picks it up without a code change.

## Local runs

```bash
npm install
npm test
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SEC_USER_AGENT="Folio Analyzer you@example.com" node ingest.mjs sec house
```

## Notes

- The Senate site uses bot protection. If it refuses GitHub's servers, the run logs a warning and continues; insider and House trades still load.
- Congress trades are reported in dollar ranges up to 45 days after the trade. Insider trades are filed within 2 business days.
- Alerts are only created for members whose plan is Pro (or admins), per `ci_fanout` in the migration.
- **Arena estimates are estimates.** Congress returns replay each disclosed trade as if copied on the trade date, drawing the
  dollar amount from the reported range many times; the table keeps the median and the 10th–90th percentile range. Hedge fund
  returns rebuild each 13F's top long positions, once rebalanced at quarter end and once at the filing date; the range spans
  both. 13F filings show US-listed longs only (no shorts, cash or options), so funds that hedge heavily look different here.
- Fund CIKs are checked against the SEC's name for that CIK on every run; a mismatch is logged and skipped rather than guessed.
