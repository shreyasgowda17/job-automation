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

## How it works
- **Link account**: log in once in an Edge window; the app reads role, skills, experience, locations and CTC from the Naukri profile.
- **Each round** (every 10 min while running): Naukri recommended jobs + keyword search for jobs posted in the last 24 h (configurable) at your experience.
- **Filters**: duplicates across accounts, spam phrases, consultancies, company-site jobs, experience mismatch, block-lists, match score.
- **Recruiter questions**: answered from the profile and preferences (virtual interview, immediate joiner, CTC, experience, location).
  Unknown ones go to *Recruiter answers*; answer once and waiting jobs are retried.
- Closing the window quits the app.

## Layout
- `electron/main.ts`              window, IPC, linking, profile sync
- `electron/engine/naukri.ts`     Playwright client (Edge, one profile per account): search, recommended, apply, chatbot
- `electron/engine/answers.ts`    recruiter question answering (tested)
- `electron/engine/profile.ts`    profile extraction + search plan (tested)
- `electron/engine/filters.ts`    match score, spam and duplicate rules (tested)
- `electron/engine/scheduler.ts`  per-account loops, 2 in parallel, random gaps
- `electron/engine/db.ts`         SQLite store
- `src/`                          React UI
