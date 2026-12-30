# HSA Tracker

A **local-first HSA eligible expense tracker** with AI receipt triage. Drop in receipts (or forward them to a dedicated email inbox), let AI split them into line items and judge HSA eligibility under IRS Pub 502, then approve or reject each item yourself. Nothing ever reaches the permanent ledger without your explicit approval, and every entry keeps its receipt, rationale, and audit trail forever.

**Why:** IRS rules let you reimburse yourself from an HSA *tax-free at any time in the future* for qualified medical expenses — as long as the expense was incurred after the HSA existed, hasn't already been reimbursed or deducted, and is documented. This app is that documentation. The dashboard's headline number is your accumulated tax-free withdrawal balance.

Everything runs on your own machine: a Node.js server, a SQLite database, and a folder of receipt files — backed up automatically to **your own iCloud Drive** (or a folder you choose). **No hosting, no subscriptions, no servers of ours: we never see your records.** The only network calls are the AI triage (your own Claude or OpenAI API key), optional IMAP email polling, and a version check against the GitHub releases page at launch. Everything else — including the OCR model for reading photo receipts — is bundled and works offline.

## Install (macOS)

1. **Download the installer** from the [releases page](https://github.com/plwysong/hsa-tracker/releases/latest).
2. Open the DMG and drag **HSA Tracker** into **Applications**.
3. **First launch:** macOS asks whether to open an app downloaded from the internet. Click **Open**.
4. In **Settings → Eligibility checks**, paste a Claude or ChatGPT API key (links are right there). The app recognizes which one it is and tests it immediately. Without a key, receipts are checked with free keyword matching.

No Node.js, no terminal, no dependencies — the app is fully self-contained.

**Hardware note:** the installer targets Apple Silicon Macs (2020 and later). On an older Intel Mac, run from source instead (below).

## Updating

The app checks the releases page each time it opens and shows an **Update available** notice when a newer version exists (the running version shows at the bottom of the sidebar). Click **Update** and keep working while it downloads, then **Restart now**, or just quit whenever you like. The app checks the new version is genuine before using it. Versions up to 2.3.1 only offer a download: quit HSA Tracker first, then drag the new one into Applications.

**Updates never touch your data.** The app lives in /Applications; your data lives in `~/Library/Application Support/HSA Tracker/`.

## Features

- **Home** — your tax-free amount and how it adds up, an estimate of income tax saved (once you pick your tax rate), expenses by year and category, and recent approvals. Before the first receipt it explains how saving receipts works; for the first few it shows what happens next.
- **Help** — how to use the app (adding receipts, withdrawing, taxes, a yearly check), how HSAs work, step-by-step account setup, and common questions. The IRS limits, tax answers and provider steps need a yearly check.
- **Drag & drop ingestion** — drop a receipt in whatever format it came in: PDF, any photo (HEIC, JPG, PNG, TIFF, WebP, AVIF, camera RAW…), Word, Pages, Excel, web pages or saved emails (.eml). Text is extracted (with OCR for photos and scans), split into line items, and AI-triaged. A file the app can't open is kept in Review with what to do next.
- **AI eligibility triage** — each line item gets a verdict, a confidence level, and a plain-English rationale that becomes part of the permanent record. Clearly ineligible items (groceries, electronics…) are set aside — never silently deleted, and can be sent back to Review. A receipt where nothing was eligible waits in Review until you agree.
- **Review** — check each item beside its receipt, then approve / reject, individually, per-receipt, or in bulk. Documents that produced nothing (unreadable, or nothing found) wait here under *Needs attention* until you add an expense by hand, try again, or mark them as having nothing to add. Supplements default to *Low confidence, needs a Letter of Medical Necessity* rather than being decided for you.
- **Paid with my HSA card** — tick it in Review (per receipt or per item) and the expense is kept as proof but not counted, because your HSA already paid for it.
- **Expenses** — searchable, filterable permanent record. Mark entries as withdrawn when you eventually take the money out. Every row opens its source receipt, with options to download it, re-check it with AI, or delete it.
- **Date your HSA was opened** — set it in Settings. Expenses dated earlier can't be reimbursed tax-free, so approved ones are kept as *records only*: still in Expenses and exports, but not counted toward what you can withdraw (unless you mark one as counting, e.g. funds moved from an earlier HSA).
- **What was actually paid, with proof** — discounts and credits are spread across a receipt's lines so each shows what was really paid, and a warning appears if the lines add up to more than was paid. A card slip uploaded alongside an invoice is recognized as proof of payment: it's linked to the invoice, kept with it (including in backups), and never counted as a second expense.
- **Possible-duplicate warning** — the same purchase arriving twice (say, an emailed receipt and a photo of the paper one) is flagged before approval; "Not a duplicate" is remembered for that pair.
- **HSA Inbox folder** — anything saved to `iCloud Drive/HSA Tracker/Inbox` (from a Mac, or an iPhone via Share → Save to Files) is imported automatically, then moved to `Inbox/Imported`.
- **Print to HSA Tracker** — the desktop app adds "Save PDF to HSA Tracker" to the Print dialog's PDF menu (an entry in `~/Library/PDF Services`), which saves straight into the Inbox.
- **Email (advanced, optional)** — point Settings at a dedicated email account (e.g. a fresh Gmail with an [app password](https://myaccount.google.com/apppasswords)) and forward receipts to it; the app checks it over IMAP while running.
- **Automatic iCloud backups & restore** — a complete backup lands in your iCloud Drive a few minutes after any change, with readable copies of every receipt; a new Mac offers to restore it on first launch.
- **Backup & export** — the **Export** menu in Expenses has the tax summary PDF (designed to hand to a tax preparer), spreadsheet CSVs, all receipt files, and a one-click zip of everything (CSV + JSON + PDF summary + all receipt files). The backup zip is also in Settings.
- **Audit trail** — every decision, edit, and processing event is logged. Rejected items are kept, not deleted.
- **Idempotent** — re-uploading the same file or re-processing the same email/order never creates duplicates.

## AI triage engines (Settings)

| Engine | Cost | Notes |
|---|---|---|
| **Claude (Anthropic) API key** (default) | Pay-per-use (pennies per receipt) | Get a key at [console.anthropic.com](https://console.anthropic.com). Uses Claude's Sonnet model — if the model is ever retired, the app switches itself to the newest Sonnet automatically. |
| **ChatGPT (OpenAI) API key** | Pay-per-use (pennies per receipt) | Get a key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys). Uses OpenAI's small "mini" model, with the same automatic switching. |
| **Offline keywords** | Free | No AI. Coarse — recognizes obvious matches and leaves everything else for you to judge in Review. Also used automatically as a fallback if the AI engine fails, with a clear warning on each result. |

## Running from source

Requires [Node.js](https://nodejs.org) 22.13+ (24 LTS recommended), and a copy of this repo (clone it, or Code → Download ZIP).

**No terminal needed:** double-click **`Setup HSA Tracker.command`** in the project folder. If macOS warns it "can't verify the developer", right-click the file → **Open** → **Open**. It installs the app's components and puts an **HSA Tracker** launcher on your Desktop — from then on, double-click that to open the app. `npm run make-launcher` rebuilds the launcher if you move the project folder.

**Terminal:**

```bash
npm install
npm start
```

`npm run app` opens the desktop window (Electron). `npm start` runs headless browser mode instead — open **http://localhost:8321**; in this mode the server quits itself a few minutes after the last tab closes (disable with `HSA_NO_AUTOEXIT=1`, which `npm run dev` sets). Either way the server binds to localhost only — nothing is exposed to your network.

## Building the standalone app

```bash
npm run dist        # self-contained dist/mac-arm64/HSA Tracker.app
npm run installer   # the above + signing + notarization + dist/HSA Tracker Installer.dmg
```

The `.app` is fully self-contained — recipients don't need Node.js or anything else. The installer script builds the DMG with `hdiutil` rather than electron-builder's dmg target, because the latter has corrupted the app's code signature.

The installer build needs a paid Apple Developer membership: a **Developer ID Application** certificate in your keychain, and a notarization login saved once with `xcrun notarytool store-credentials "hsa-tracker"`. Without them, `npm run dist` still builds an app for your own Mac.

To publish a new version: bump `version` in package.json, `npm run installer`, then
`gh release create vX.Y.Z "dist/HSA Tracker Installer.dmg" --title "HSA Tracker vX.Y.Z" --notes "..."`. Installed apps see the new release and show the update notice. Packaged builds contain no personal data.

## Where your data lives

- **Installed app:** `~/Library/Application Support/HSA Tracker/data/` — `hsa.db` (ledger, rationale, audit log, settings) plus `receipts/` (every original file).
- **Running from source** (`npm start` / `npm run app`): `hsa-tracker/data/` instead.

- **Backups:** `iCloud Drive/HSA Tracker/` by default (Settings → Backup can point it at Dropbox, Google Drive or any folder). `Backups/` holds complete snapshots (the last 30, plus one a day for two months and one a month after that) and every receipt file (stored once each); `Readable copies/` holds receipts named by date and provider, the tax summary PDF and a spreadsheet — usable without the app. API keys and email passwords are never written to a backup. Restore from Settings → Backup, or from the welcome screen on a new Mac.

`data/` is `.gitignore`d, so sharing this repo never shares your records.

## Architecture (for tinkerers)

- `electron.js` — desktop-app entry point: runs the server in-process and shows the dashboard in its own window (single-instance; quits on window close).
- `server.js` — Express entry point, localhost-only; also runs standalone for browser mode.
- `src/db.js` — schema + settings. Uses Node's built-in `node:sqlite`, so there are no native build steps.
- `src/lib/extract.js` — PDF text layer via pdfjs-dist, OCR via tesseract.js.
- `src/lib/formats.js` — recognizes a file by its contents and converts it for reading and showing, with macOS's own tools.
- `src/lib/updater.js` — downloads, verifies and swaps in a new version.
- `src/lib/triage.js` — the eligibility prompt, the two API engines, and the keyword fallback.
- `src/lib/ingest.js` — the shared pipeline: dedup → store → extract → triage → queue/discard, with an in-memory job tracker the UI polls.
- `src/lib/email.js` — optional IMAP poller (imapflow + mailparser).
- `src/lib/exporter.js` — CSV / JSON / zip / PDF summary.
- `src/routes/api.js` — the REST API.
- `public/` — no-build vanilla JS SPA; hand-rolled SVG charts.

### Roadmap

See [ROADMAP.md](ROADMAP.md) for what a great HSA app needs, how this one compares to the market, and the phased plan to get there.
