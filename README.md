# DAILY.

Every day counts. A personal daily operating system: five daily prayers, health numbers, habits, a top three and a reflection, with XP, medals, streaks, graphs and a full history. It installs on iPhone and PC from one web address and works offline.

## What it does

- **Today:** a ring with one segment per objective, five prayers, steps, calories, protein, water, workout, sleep, habits, your top three and an optional reflection.
- **Daily quote:** a new one each day from a bank of 1,010, with a Randomise button. Choose the kinds, or hide it, in Settings > Scoring and categories.
- **Any day:** step back or forward from Today, up to a year ahead.
- **Progress:** completion, XP, steps, calories, protein, water, sleep, each prayer, each habit, this week against last, and monthly summaries. Any period, as graphs or tables.
- **History:** a colour-coded calendar, a year heatmap, and every day open for editing.
- **Settings:** habits, targets, categories, XP, medals, streaks, badges, theme, reminders, backup and account.

### Rules worth knowing

- **Percentage:** objectives done ÷ objectives that count. Optional and record-only habits never count. Weekly habits count on days you do them. Tap the ring to see the working.
- **Spiritual entries** have their own record. They never earn XP or touch the percentage. The database refuses XP on them too.
- **Calories** are scored only as "in range" or not, and the range can't start below 1,200 kcal.
- **History is frozen.** Each day stores its own checklist, targets and XP values, so changing or deleting a habit affects today onwards only.
- **Days ahead** can be filled in early. They earn XP, and count towards streaks and graphs, once the day arrives.
- **XP** is one ledger line per habit per day, corrected to match the records. Repeating an action can't add twice.
- **Streaks:** a day counts at 60% or more, with one grace day a week. Both can be changed.
- **Sleep** belongs to the day you woke up.
- **A day** is a calendar date in your chosen time zone (Europe/London to start with).

## Technology

React, TypeScript, Vite, Recharts, Lucide, Supabase, and one stylesheet built on CSS variables. Tailwind isn't used: the design needed a few dozen precise rules, and plain CSS avoided a dependency. The service worker is 50 lines in `src/sw.js`, for the same reason.

| Where | What |
|---|---|
| `src/lib` | Dates, scoring, XP, streaks, statistics. Pure functions |
| `src/data` | Device storage, sync, cloud adapters, backup, reminders |
| `src/pages`, `src/ui` | Screens and shared parts |
| `supabase/migrations` | Database tables and access rules |
| `tests/unit`, `tests/e2e` | Tests |

Records are saved to the device first (IndexedDB) and then sent to the cloud. When devices disagree about one item, the newest change wins. Every row's id comes from what it is, such as `2026-12-31:h_steps`, so duplicates can't exist.

## Put it online

### From a phone or any browser

1. Create a **public** repository named `daily` at <https://github.com/new>. It holds only the app, never your records.
2. **Settings > Pages > Source: GitHub Actions.**
3. Upload `daily.zip` without unzipping it.
4. **Add file > Create new file**, name it `.github/workflows/deploy.yml`, and paste the contents of that file from this project.

The Actions tab shows progress. The app appears at `https://YOUR-USERNAME.github.io/daily/`. **To update,** upload a newer `daily.zip`.

### From a computer with Git

Unzip `daily.zip`, which already contains the commit history, then:

```sh
git remote add origin https://github.com/YOUR-USERNAME/daily.git
git push -u origin main
```

## Turn on sync

Without this, records stay on one device.

1. Create a free project at <https://supabase.com>.
2. Open **SQL Editor**, paste all of `supabase/migrations/20261231000000_daily.sql`, and run it once.
3. **Authentication > URL Configuration:** set the Site URL to your app's address, so confirmation and password emails come back to it.
4. Copy the project URL and the **publishable (anon)** key from the project's API settings.
5. Give them to the app, either way:
   - in GitHub, **Settings > Secrets and variables > Actions > Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then re-run the deploy; or
   - in the app, **Settings > Sync and account**, on each device.
6. Create your account in the app. What you've already recorded comes with you.
7. Then turn off new sign-ups in Supabase's Authentication settings, so nobody else can register.

The publishable key is meant to be public. Row Level Security limits every table to the signed-in owner. Never use the `service_role` or secret key; the app refuses it.

Supabase pauses free projects that go unused for a while. Your data is kept, and you can resume from their dashboard.

**Database changes** go in a new file in `supabase/migrations`, never by editing an old one. With the Supabase CLI, `supabase db push` applies them.

## Install

- **iPhone or iPad:** open the address in Safari, then Share > Add to Home Screen. Do this before recording much: Safari and the Home Screen app keep separate storage until you sign in.
- **Windows or Mac:** open it in Chrome or Edge and use the install icon in the address bar, or just bookmark it.

## Work on it

Needs Node 20.19 or later.

```sh
git clone https://github.com/YOUR-USERNAME/daily.git
cd daily
npm install
cp .env.example .env.local   # optional: add your Supabase values
npm run dev
```

| Command | Does |
|---|---|
| `npm test` | Rule, date, storage, backup and sync tests |
| `npm run build` | Type check and production build into `dist` |
| `npm run test:e2e` | Browser and database tests of `dist` |
| `npm run build:single` | One-file edition for a private Claude page |

**Git workflow:** work on a branch, open a pull request into `main`, and merging deploys it. Tests must pass first.

**Tests:** the end-to-end suite starts a real PostgreSQL, PostgREST and Supabase Auth. Point it at them with `PG_BIN`, `POSTGREST` (binary), `SUPABASE_AUTH` (folder holding `auth` and `migrations`) and `CHROME`. Its sample records are generated in `tests/e2e/demo.mjs` and never ship with the app.

## The quote bank

`src/data/quotes.json` holds one quote per line, so it's easy to edit. Give a new one an unused `id` and one of the kinds `quran`, `hadith`, `sufi`, `stoic`, `wisdom` or `drive`. `npm test` checks the format. The day's quote depends only on the date and the kinds you've chosen, so every device shows the same one, and none repeats until all have been shown.

- **Quran:** Pickthall's 1930 translation, often part of a verse. The plainer line underneath is a paraphrase written for this app, not a published translation.
- **Hadith:** short paraphrases written for this app, each with its collection and number. Look up the reference for the full wording.
- **Everything else:** quoted from older public-domain books and translations, so some of the English is old-fashioned.

## Reminders

A web app can't alert you while closed unless a push server is running, and this project has none. Settings > Reminders instead saves a calendar file with daily alerts, which works on iPhone. While the app is open or in a background tab, it can also show its own notifications.

## If something's wrong

| Problem | Try |
|---|---|
| The deploy fails at "configure-pages" | Set Pages > Source to GitHub Actions, then re-run |
| Blank page or 404 | Check the address ends in `/daily/` and the last deploy is green |
| An old version keeps showing | Close the app fully and open it twice |
| "Sync problem" mentions a missing table | Run the migration, step 2 of sync |
| The confirmation link goes to the wrong place | Set the Site URL, step 3 of sync |
| Entries aren't on the other device | Check both say Synced and use the same email |

Without sync, records exist only on that device. Save a backup now and then from Settings > Your data.
