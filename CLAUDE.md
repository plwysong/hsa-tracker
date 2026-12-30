# CLAUDE.md — agent guide for HSA Tracker

Local-first Mac desktop app (Electron + Express + Node built-in `node:sqlite`, no-build vanilla JS frontend). See README.md for the full feature and architecture overview. This file covers how to *operate* on the project.

## Commands

- `npm start` — headless browser mode at http://localhost:8321 (auto-quits ~3 min after the last tab closes; heartbeats from the page keep it alive)
- `npm run dev` — same, with `--watch` and auto-exit disabled (`HSA_NO_AUTOEXIT=1`), on **port 8322** so it never collides with the installed app on 8321 (open http://localhost:8322)
- `npm run app` — the real desktop window (Electron)
- `npm test` — regression tests (node:test, throwaway database, stubbed AI; fixtures in test/ are anonymized — the repo is public). Run before every release.
- `npm run installer` — full production build: packages the app, signs it with the Developer ID certificate, has Apple notarize it, produces `dist/HSA Tracker Installer.dmg`. Needs the certificate and the `hsa-tracker` notarytool login in this Mac's keychain (see the script header). `HSA_TRIAL_DIR=<temp dir> npm run installer` makes an un-notarized trial build elsewhere
- `scripts/make-test-copy.sh` — builds `dist/Test version/…/HSA Tracker Test.app`: own name, port 8399, own data folder, stand-in iCloud, keyword matching. Safe to run beside the installed app. It's the way to try the assistant connector end to end, since the connector can only open a packaged app
- `npm run make-launcher` — (legacy) rebuilds a Desktop launcher app; normally unused since the app installs to /Applications

## Release process

0. `npm test` must pass.
1. Bump `version` in package.json (semver — the in-app update notice compares against GitHub releases)
2. `npm run installer`
3. Commit + push first, so the release tag points at the commit that was built.
4. `gh release create vX.Y.Z "dist/HSA Tracker Installer.dmg" --target master --title "HSA Tracker vX.Y.Z" --notes "..."` — notes in plain words for a non-technical reader. Installed apps poll `releases/latest` (hourly cache) and show an update notice.
5. **Deploy the fresh build to this machine's /Applications** (standard step — see command below). The app is notarized, so this is about keeping the owner current, not about avoiding a security prompt.

Deploy command (used in step 5):
`pkill -f "Applications/HSA Tracker.app/Contents/MacOS"; rm -rf "/Applications/HSA Tracker.app"; ditto "dist/mac-arm64/HSA Tracker.app" "/Applications/HSA Tracker.app"; open -a "HSA Tracker"`
(Always `rm -rf` before `ditto` — copying over an existing bundle merges files and breaks the code signature.)

## Hard-won gotchas

- **The installer must never carry private or dev files.** The build's `files` list in package.json excludes CLAUDE*.md, ROADMAP.md, .claude/, data/ and the seed file, and `scripts/make-installer.sh` refuses to build if any of them end up inside the app. (Through v1.6.0's first upload, CLAUDE.local.md shipped inside the DMG; those assets were replaced/removed.)
- **Never use electron-builder's dmg target** — it corrupted the app's signature. `scripts/make-installer.sh` (used by `npm run installer`) builds the DMG with hdiutil instead.
- **Packaged app data** lives at `~/Library/Application Support/HSA Tracker/data/` (explicit `HSA_DATA_DIR` set in electron.js — don't trust Electron's userData naming). Folder-mode data lives in `./data/` (gitignored). **Updates must never touch user data.**
- **Backups write to the real iCloud Drive by default.** Any test run or test copy of the app must set `HSA_ICLOUD_DIR=<temp dir>` (a stand-in for iCloud Drive) so it never writes into the owner's iCloud. `HSA_BACKUP_TICK_MS` / `HSA_BACKUP_QUIET_MS` shorten the automatic-backup timers for testing. Likewise `HSA_PDF_SERVICES_DIR=<temp dir>` keeps tests off the real Print menu, and a test copy should switch `ai_provider` to `keywords` *before* starting, or anything it imports (Inbox folder included) is sent to the owner's AI key.
- **Looking at the desktop window on test data:** run `electron . --user-data-dir=<temp>` with `PORT`, `HSA_DATA_DIR` and `HSA_ICLOUD_DIR` set. The window loads `PORT` (8321 if unset), so a test copy can run beside the installed app.
- **The desktop app locks its API** (`src/lib/lock.js`). Only its own windows carry the app key; `curl` gets a 403. AI assistants come in through `connector/server.mjs` with a second key (`assistant.json` in the data folder) that opens only the routes in `ASSISTANT_MAY`. A new route is closed to assistants until it's listed there. Browser mode (`npm start`, `npm run dev`) is not locked and can't show approvals.
- **Assistant rule:** anything that changes the tax-free amount, changes an approved expense or can't be undone goes through the approval pop-up (`src/routes/assistant.js`, `public/approve.html`). Never add a way around it.
- **The app's own binary doubles as Node for the connector** (`ELECTRON_RUN_AS_NODE=1`), so users don't need Node. That variable must sit in the command (`/usr/bin/env ELECTRON_RUN_AS_NODE=1 …`), not in an MCP `env` block: ChatGPT drops the block inside chats and the whole app opens instead. Strip that variable before `open`ing the app from the connector: `open` passes it on, and the app would start as plain Node with no window.
- **A plain trial build uses the REAL records and port 8321.** Never launch one to test; use `make-test-copy.sh`.
- **Installed apps update themselves from the release's DMG** (`src/lib/updater.js`), so every release needs exactly one `.dmg` asset holding one `.app`, whose version matches the tag, signed with the same Developer ID and notarized. Anything else is refused and users fall back to dragging. `HSA_UPDATE_FEED=<url>` points a test copy at a stand-in release.
- **File formats:** all recognition and conversion is in `src/lib/formats.js` (by contents, then name; macOS `sips`/`textutil`/`tiffutil`/`unzip`). Stored receipts are never converted; `/receipts/:id/file` serves a viewable copy and `?download=1` the original.
- `node:sqlite` prints an ExperimentalWarning on start — normal, ignore.
- Port 8321 for `npm start` and the packaged app; `npm run dev` uses 8322 (via `PORT`). Server binds 127.0.0.1 only. `EADDRINUSE` means an app instance is already running and is tolerated (server reuses it) — this is why dev was moved off 8321, so `npm run dev` alongside the installed app doesn't make the app display the dev database.
- AI triage providers: `anthropic-api` (default, Claude Sonnet 5), `openai-api` (GPT-4o mini), `keywords` (offline fallback — also engaged automatically on API failure). On a "model not found" API error the code self-heals by querying the provider's model list and switching (see `resolveModelNotFound` in src/lib/triage.js).
- The frontend is no-build: edits to `public/` are served immediately in dev, but the packaged app bundles them — rebuild + redeploy for /Applications changes.

## Privacy rules (this repo is PUBLIC)

- **The repo must stay public.** The in-app update check calls the GitHub releases API without auth, and testers download the DMG from the public releases page; a private repo silently breaks both. (It was briefly private in Oct 2026, which stopped update notices.)

- Commits must use the repo-local git identity (already configured: the GitHub noreply email). Never commit with a personal email.
- Never commit: `data/`, any `*.db`, receipt files, `src/seed-data.json` (legacy), `CLAUDE.local.md`, or anything containing real names of medical providers, order numbers, addresses, or API keys. The .gitignore enforces this — do not weaken it.
- Anything user-specific belongs in `CLAUDE.local.md` (gitignored), never in this file or the README.
- **Real data never goes into code comments, commit messages, release notes, or test fixtures.** When a real receipt drives a fix, describe it generically and use anonymized stand-ins (see test/fixtures). Before pushing, grep the diff and message for provider names, patient names, addresses, card digits and transaction ids. (v1.7's comments and a commit message once named a real dental practice; the commits were rewritten before the repo went public.)
- Before any force-push or history operation, remember: GitHub retains orphaned commits and lists their SHAs in the public activity feed — history rewrites do not remove data from GitHub's servers.
