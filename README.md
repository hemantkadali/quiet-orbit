# Quiet Orbit

Quiet Orbit is a personal study tracker built with plain HTML, CSS and JavaScript. Version 2.0 keeps the original app and visual identity while improving data handling, timer efficiency and sync conflict recovery.

## Features

- A separate stopwatch slot for each task, grouped by topic
- Pomodoro mode and focus mode
- Daily goal, streaks, focus-time charts, session records and a year grid
- Planner calendar for completed tasks and planned events
- Exam countdowns and manual time entry
- CSV export, full backup and restore
- Editing, weekly review with topic targets, forgotten-timer warning
- Installable and usable offline
- Mini widget view, floating on supported desktop browsers
- Optional sync between devices (see `SYNC.md`)
- Animated formula background with adjustable effects
- System, light and glass dark appearance
- Responsive layouts for phone, tablet, laptop and desktop

## Version 2.0 changes

- Deletion history is stored as tombstones and included in sync/backup merges. This prevents a record deleted on one device from being reintroduced by a later merge from another device.
- Sync verifies the server row after an upload and schedules a merge/retry if another device wrote during the upload window.
- Backup restore validates the archive structure, month keys and session records before changing app data, and rejects files larger than 20 MB.
- The stopwatch animation loop sleeps while no timer or break countdown is active, and resumes when needed.
- The animated formula background pauses when the tab is hidden, reduced motion is enabled, the effect is disabled or focus mode is active.
- The service-worker cache was versioned so clients receive the updated app shell.
- A static JavaScript syntax check is available through `npm run check`.

## Files

- `index.html`: page structure
- `style.css`: layout, themes and effects
- `app.js`: timers, planner, reports, backup validation and local storage
- `sync.js`, `config.js`: optional Supabase sync
- `sw.js`: offline support
- `capacitor.config.json`, `package.json`: Android packaging configuration
- `.github/workflows/build-apk.yml`: Android debug APK build

## Run locally

You can open `index.html` directly for basic local use. For service-worker/offline installation and sync, serve the folder over HTTPS (or localhost). No frontend build step is required.

For the JavaScript syntax check:

```sh
npm install
npm run check
```

## Publish with GitHub Pages

In the repository, go to **Settings > Pages**, choose **Deploy from a branch**, select `main` and `/ (root)`, then save.

## Your data and backups

Study data is stored in this browser's local storage unless optional sync is configured. Clearing site data can remove local records. Download a full backup periodically and keep a copy somewhere safe. Restoring a backup merges its records into the current app; matching IDs use the backup's version, and deletion history is applied after records are merged.

## Optional cloud sync

Follow `SYNC.md`. Use only your Supabase project URL and public anon/publishable key in `config.js`. Never put a service-role or secret key in a client-side app.

Sync is best-effort conflict recovery, not a transactional multi-user database. Avoid making simultaneous edits on several devices when possible, and keep regular backups. If a network failure occurs during a sync, check the Sync panel and run **Sync now** after reconnecting.

## Android

The GitHub Actions workflow builds a debug APK on pushes to `main` and on manual runs. Download the `quiet-orbit-apk` artifact from the workflow run. Debug APKs are for testing; they are not a Play Store release. Read `ANDROID_RELEASE.md` before preparing a signed release.

## Built with

HTML, CSS, JavaScript, Capacitor and optional Supabase.
