# Releasing Desktop Cookie Cutter

## One-time set-up (about 5 minutes)
1. `cd` into this folder and run `npm install` (once), then `npm run make-keys`.
   This makes your update-signing key. The public half goes into `package.json` by itself. The private half is `.signing/update-private.pem`:
   back it up, never share it, never commit it (git ignores it). Lose it and people who already have the app can't get updates any more.
2. On GitHub: your repo > Settings > Secrets and variables > Actions > New repository secret.
   Name `UPDATE_SIGNING_KEY`, value = the whole text of `.signing/update-private.pem`.
3. Repo > Settings > Actions > General > Workflow permissions > "Read and write permissions".
4. Commit and push (`git add -A && git commit -m "updater" && git push`).

## Every release
1. Change `"version"` in `package.json` (for example 2.1.0 to 2.2.0).
2. Write what's new in `RELEASE-NOTES.txt` (people read it before they update).
3. `git add -A && git commit -m "v2.2.0"`
4. `npm run release`

That tags the commit and pushes it. About 10 minutes later GitHub has built the Mac (Apple Silicon and Intel) and Windows apps and published them,
with a signed update file. Everyone who has the app sees a red dot on the gear in Settings and can press **Update and restart**.
`npm run release -- --dry` only checks.

## How updates stay safe
Every update is a zip plus a signature made with your private key. The app only knows the public key, so it refuses anything not signed by you,
anything altered and any old version replayed as new. Nothing is written until all checks pass. The installed app is never edited: the update
goes in a `program` folder in the person's own data folder and is used from the next start. If it fails to start twice, the installed version takes over again.
Saved cutters, favourites and recent captures are never touched.
The Electron runtime itself is not part of an in-app update. If you raise Electron's major version, raise `cookieCutter.minElectron` in `package.json`
and give people the full download from the Releases page.
