# Congress & Insiders ingest

Loads trades from official filings into Supabase for the **Congress trades** and **Insider activity** pages, creates
alerts for members' watch lists, and sends phone/desktop notifications (Web Push).

| Source | Where | How often |
| --- | --- | --- |
| Insider trades | SEC EDGAR Form 4 (latest-filings feed) | every 20 min on weekdays |
| House trades | Clerk's yearly PTR index + PDFs (typed filings; scanned paper is skipped) | every 20 min on weekdays |
| Senate trades | efdsearch.senate.gov, through headless Chromium | every 4 hours |
| Members, parties, committees | unitedstates/congress-legislators | every 4 hours |
| Arena estimates (Congress + hedge fund returns) | trades above + SEC 13F filings + Yahoo prices | daily |
| Leaderboard results (members' returns) | members' daily holdings record + Yahoo prices | checked every run; works once after each market close |
| Returns on profiles (the check behind the first page, the leaderboard's rules and the label on a profile) | members' saved trades + Yahoo prices | checked every run; only those nobody has checked yet |
| Weekly recap (email and phone, for members who turned it on) | members' trades + Yahoo prices | checked every run; from Saturday 9 am in each member's own time zone |
| Market news: companies’ own announcements (largest 500 and every stock a member owns or watches) | SEC EDGAR Form 8-K (latest-filings feed, and each company’s own list) | every 20 min on weekdays |
| Market news: interest rates, inflation, jobs | the Fed’s statement; the two reports’ own pages at the Bureau of Labor Statistics (its public data service, no key, when a page can’t be read) | on the day each comes out |
| Phone notifications for private messages: who wrote, never what | the database (`dm_to_push`) | every run, before and after the rest |
| The same for follow requests: someone asks to follow a member who approves their followers, or said yes | the database (`follow_to_push`) | every run, before and after the rest |
| The same for syndicates: someone is let in, asks to join, or wrote in the chat (off until a member turns it on) | the database (`syndicate_to_push`) | every run, before and after the rest |
| Arena fund size (hedge fund gross assets) | Form ADV Schedule D 7.B.(1): SEC data files to 2024 + each adviser's current ADV PDF | weekly per adviser |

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
5. Give the clock its key (see below), so the job starts on time.

For the **In the Arena** tab, run it once more with sources `arena` after Congress trades have loaded
(it then runs daily on its own). Run the migrations `20270103000000_arena.sql`, `20270104000000_arena_free_field.sql`
and `20270105000000_arena_funds_3y.sql` first (or paste `supabase/setup/all_migrations.sql`).

The public key is copied into `public_config` on every run, so the site picks it up without a code change.

## The clock

GitHub starts its own schedules when it has room, which can be hours late. So the database starts them
(`supabase/migrations/20270402000000_clock.sql`), with its own scheduler (pg_cron) and a request to GitHub (pg_net):

| What | When |
| --- | --- |
| This job, `recap returns board sec house news` (weekends `recap returns news`) | every 20 minutes |
| This job with everything but the Arena | every 4 hours |
| This job with `arena` only | once a day, from 5:30 am in New York |
| `site.yml`, which refreshes the previews of shared profile links | every hour, and it only publishes when something changed |
| Profile updates whose wait is over (`showcase_release`), without any job | every 5 minutes |

- **The key**: a fine-grained personal access token for this repository only, with one permission, Actions: read and write. An admin pastes it
  in Studio, which has the steps. It's kept in the database's vault, and no function gives it back. It works for a year at most; Studio asks
  for a new one two weeks before it stops.
- **GitHub's own schedule stays as the fallback.** The first step (`pick.mjs`) asks the database whether the clock has been doing its work,
  and if so the run ends there. No clock, no key, or no answer: it loads as before.
- **The daily run has its own line** (`concurrency` in the workflow), since it takes a quarter of an hour. It doesn't hold up the alerts, and it
  takes longer pauses between its questions to the SEC, so both together stay under the SEC's limit.
- **What someone types** under *Run workflow* goes through `pick.mjs` too: only known sources and a plain number of days reach a command.
- **Free while this repository is public.** GitHub counts minutes for private ones, and this is over 70 short runs a day.
- `select public.clock_state();` in the SQL editor says how it's doing. So does Studio, under "Outside data".

## Leaderboard results

`board` (`lib/board.mjs`) works out every ranked return itself, so nobody's browser can send one in:

- Members who show a return on the board are measured on one portfolio, from Folio's own daily record of their holdings
  (`holdings_log`), at real closing prices. A stock counts from the first close after it was saved, whatever buy date or
  price was typed in.
- Everyone's month covers the same market days. It closes on the first run after the month ends, and that's when Coins go out.
  If a price source is down, the close waits up to 5 days.
- The rules (one big bet, stocks under $5, linked brokerage only) are settings in Studio and live in the database
  (`20270303000000_fair_leaderboard.sql`).
- Members who show their syndicate their return or what they own are worked out in the same pass (`20270331000000_syndicates.sql`): the quarter
  so far, the S&P 500 over the same days, and each holding's share of the whole. None of it reaches the public board unless they're on it.

## Returns on profiles

`returns` (`lib/returns.mjs`) checks what members share against their saved trades and real closing prices, with the same
arithmetic as the `proof` function (`supabase/functions/_shared/record.mjs`):

- `proof` does this when a member opens the site. This does it for everyone else, so nothing waits for a visit.
- The database says who is due (`returns_due` in `20270318000000_first_page.sql`): shared figures that nobody has checked
  since they last changed. A member whose price doesn't arrive waits for the next run.
- The run's log is public, so it only has counts, never who.

## Weekly recap

`recap` (`lib/recap.mjs`) works out each member's finished week with the same math as the page (`supabase/functions/_shared/recap.mjs`):

- The database says who is due (`recaps_due` in `20270315000000_weekly_recap.sql`): from Saturday 9 am where they are until Monday evening, only
  between 9 am and 9 pm, and once per member and week. If a price is missing, the recap waits up to a day for it.
- Notifications go out from here. A device a member turned on for the recap gets nothing else (`push_subscriptions.alerts`).
- Emails go out through the `weekly-recap` function, which has the mail keys. Deploy it once:
  `npx supabase functions deploy weekly-recap --no-verify-jwt`. Until it's there, the site only offers the notification.
- Studio > Emails shows how many members chose it and how the last one went, and sends an example.

## Market news

`news` (`lib/news.mjs`) fills the Market news tab and the company news in For you. The table and what the site reads are in
`20270323000000_market_news.sql`. News sites aren't used: their headlines need a license.

- **Announcements** (`lib/announce.mjs`): an 8-K becomes the headline and first sentence of the company's press release, or the start of
  the filing itself. Results get one title for every company, then the company's own sentences on sales and profit per share.
  Borrowing, votes, pay and other routine paperwork is left out. Everyday names for the largest companies are in `lib/names.mjs`.
- **For everyone or for owners:** the 150 largest companies' news shows in Market news for everyone, except board seats and dividends,
  which only show to people who own the stock.
- **A new stock** gets its last 45 days on the next run. Company news stays for 90 days.
- **The Fed, inflation and jobs** (`lib/economy.mjs`) are asked for on the days in `lib/dates.mjs`. Add the next year there when it's
  published; the data check asks for it 40 days ahead. The same dates feed the "Coming up" card.
- The run's log is public, so it only has counts, never which stocks members own.

## Local runs

```bash
npm install
npm test
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SEC_USER_AGENT="Folio Analyzer you@example.com" node ingest.mjs sec house
```

## Data health

Filing sites change their format without warning, and that usually looks like "nothing new" rather than an error. After
every run `health.mjs` checks each source (rules in `lib/health.mjs`): no successful run for too long, typed filings that
suddenly can't be read, a list that came back empty or much shorter, or no new filings for unusually long.

- One GitHub issue, "Folio data needs attention", opens when something is wrong and closes itself when it's fixed.
- Studio shows the same list to admins, and the insider and Congress pages tell members when a source is behind.
- Filings that couldn't be read are remembered. After fixing a parser, raise its `PARSER` number and they're read again.
- GitHub turns scheduled jobs off after 60 days without a commit to the repository, and the clock can't start one that's off. Studio then says how
  to turn it on again.
- The issue also says when the clock needs something: a new key, or its part of the database to be set up again.

## Notes

- The Senate site uses bot protection. If it refuses GitHub's servers, the run logs a warning and continues; insider and House trades still load.
- Congress trades are reported in dollar ranges up to 45 days after the trade. Insider trades are filed within 2 business days.
- Alerts about insiders and members of Congress go to everyone who owns or watches the stock (`ci_fanout`). Hedge funds
  (`ci_fanout_fund`) and trades by members someone follows are part of Pro.
- **Nothing about Congress is part of Pro.** Federal law (5 U.S.C. 13107(c)) limits commercial use of members' reports, so
  their trades, alerts and estimated returns are free for everyone, and Folio doesn't use them to sell Pro.
- **Hedge funds** are listed in `lib/funds.mjs` (about 100 well-known funds, checked against SEC records). A manager whose
  13F moved to a new filer lists both CIKs, newest first. Periods are 3M, YTD, 1Y and 3Y; 3Y is a yearly rate (CAGR).
- **Fund size is not a return.** Form ADV reports each private fund's gross asset value (before debts, not NAV, which
  is only on the confidential Form PF). The job sums hedge funds that aren't feeders, reading the ticked fund-type and
  feeder boxes from the ADV PDF (`pdftotext`/`pdftohtml` from poppler-utils, installed by the workflow), and compares it
  with about 1 and 3 years earlier (`lib/adv-history.json`, built from the SEC's Form ADV data files, Schedule D 7.B.(1),
  filings to 2024-12-31). Growth includes money investors put in or took out and borrowing, so the Arena shows it
  beside returns, never as one. The history file also folds in the IAPD monthly files to 2026-11-30, so 1-year and 3-year growth show from the first run.
- **Arena estimates are estimates.** Congress returns replay each disclosed trade as if copied on the trade date, drawing the
  dollar amount from the reported range many times; the table keeps the median and the 10th–90th percentile range. Hedge fund
  returns rebuild each 13F's top long positions, once rebalanced at quarter end and once at the filing date; the range spans
  both. 13F filings show US-listed longs only (no shorts, cash or options), so funds that hedge heavily look different here.
- Fund CIKs are checked against the SEC's name for that CIK on every run; a mismatch is logged and skipped rather than guessed.
