# Job Automation

Desktop app (Windows) that applies to Naukri jobs in the background across multiple accounts.

## Run in development
    npm install
    npm run dev            # demo mode by default: sample jobs, never touches Naukri

## Build the installer (creates desktop + Start-menu shortcuts)
    npm run dist           # -> release/Job Automation Setup x.y.z.exe

## Auto-update
1. Set `build.publish[0].owner` in package.json to your GitHub user.
2. Bump `version`, commit, then `git tag vX.Y.Z && git push --tags`.
3. The Release workflow builds on Windows and publishes a GitHub Release.
   Installed apps check on launch and every 3 hours, download quietly and install on restart.

## Layout
- `electron/main.ts`         window, tray, IPC, start-with-Windows
- `electron/updater.ts`      electron-updater wiring
- `electron/engine/filters.ts`   match score, spam and duplicate rules (tested)
- `electron/engine/scheduler.ts` per-account loops, parallel cap, daily cap, random gaps
- `electron/engine/naukri.ts`    Playwright client (Edge, one profile per account) + demo client
- `electron/engine/db.ts`        SQLite store
- `src/`                     React dashboard

## Status
The real Naukri search/apply steps are stubs until verified against the live site with a real account.
