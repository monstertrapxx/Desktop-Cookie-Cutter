#!/bin/bash
# Double-click this (or run: bash first-release.command). It sets up everything once and publishes version 2.1.0 on GitHub.
cd "$(dirname "$0")" || exit 1
REPO="monstertrapxx/Desktop-Cookie-Cutter"
say() { printf "\n\033[1m%s\033[0m\n" "$1"; }
command -v node >/dev/null || { say "Node.js is missing. Install it from https://nodejs.org then run this again."; exit 1; }

say "1/5  Installing the app's libraries..."
npm install || exit 1

say "2/5  Making your update-signing key (only the first time)..."
npm run make-keys || exit 1

say "3/5  Adding the GitHub build file..."
mkdir -p .github/workflows
cat > .github/workflows/release.yml <<'YAML'
# Runs when you push a tag like v2.1.0 (npm run release does that for you). Builds the Mac (Apple Silicon + Intel) and Windows apps,
# signs the in-app update, and publishes one GitHub release with everything attached.
name: release
on:
  push:
    tags: ['v*']
  workflow_dispatch:
permissions:
  contents: write
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - name: tag matches package.json
        run: node -e "const v=require('./package.json').version; const t=process.env.GITHUB_REF_NAME; if (t.startsWith('v') && 'v'+v !== t) { console.error('Tag '+t+' does not match package.json version '+v); process.exit(1); }"
      - run: npm ci
      - run: npm test
  app:
    needs: check
    strategy:
      fail-fast: false
      matrix:
        include:
          - { os: macos-14, platform: darwin, arch: arm64, icon: icon.icns, native: '', asset: Desktop-Cookie-Cutter-Mac-Apple-Silicon.zip }
          - { os: macos-14, platform: darwin, arch: x64, icon: icon.icns, native: canvas-darwin-x64, asset: Desktop-Cookie-Cutter-Mac-Intel.zip }
          - { os: windows-latest, platform: win32, arch: x64, icon: icon.ico, native: '', asset: Desktop-Cookie-Cutter-Windows.zip }
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - name: stage the app files and install the runtime libraries
        shell: bash
        run: |
          node scripts/stage.js
          cd stage
          npm ci --omit=dev
          if [ -n "${{ matrix.native }}" ]; then node ../scripts/add-native.js ${{ matrix.native }}; fi
      - name: package
        shell: bash
        run: |
          npm ci
          npx @electron/packager stage "Desktop Cookie Cutter" --platform=${{ matrix.platform }} --arch=${{ matrix.arch }} \
            --out=dist --overwrite --prune=false --icon=stage/${{ matrix.icon }} --asar.unpackDir=node_modules/@napi-rs
      - name: sign (ad hoc) and zip, Mac
        if: matrix.platform == 'darwin'
        run: |
          APP="dist/Desktop Cookie Cutter-darwin-${{ matrix.arch }}/Desktop Cookie Cutter.app"
          codesign --force --deep --sign - "$APP"
          ditto -c -k --sequesterRsrc --keepParent "$APP" "${{ matrix.asset }}"
      - name: zip, Windows
        if: matrix.platform == 'win32'
        shell: pwsh
        run: Compress-Archive -Path "dist/Desktop Cookie Cutter-win32-x64" -DestinationPath "${{ matrix.asset }}"
      - uses: actions/upload-artifact@v4
        with: { name: "app-${{ matrix.asset }}", path: "${{ matrix.asset }}", if-no-files-found: error }
  update:
    needs: check
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - name: signed update file (the in-app updater downloads this)
        run: node scripts/make-update-zip.js
        env: { UPDATE_SIGNING_KEY: '${{ secrets.UPDATE_SIGNING_KEY }}' }
      - uses: actions/upload-artifact@v4
        with:
          name: update
          path: |
            dist/desktop-cookie-cutter-update-*.zip
            dist/desktop-cookie-cutter-update-*.zip.sig
          if-no-files-found: error
  publish:
    needs: [app, update]
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/download-artifact@v4
        with: { path: assets, merge-multiple: true }
      - uses: softprops/action-gh-release@v2
        with:
          name: Desktop Cookie Cutter ${{ github.ref_name }}
          tag_name: ${{ github.ref_name }}
          body_path: RELEASE-NOTES.txt
          files: assets/*
          make_latest: true
YAML

say "4/5  One thing only you can do on GitHub."
pbcopy < .signing/update-private.pem 2>/dev/null
echo "Your secret key is now COPIED to the clipboard. I'm opening two GitHub pages."
echo ""
echo "  Page 1 (New secret):  Name = UPDATE_SIGNING_KEY   Value = paste (Cmd+V)   then press Add secret"
echo "  Page 2 (Workflow permissions):  choose 'Read and write permissions' and press Save"
echo ""
open "https://github.com/$REPO/settings/secrets/actions/new"
open "https://github.com/$REPO/settings/actions"
read -p "When both are done, press Enter here... " _

say "5/5  Publishing version $(node -p "require('./package.json').version")..."
git add -A
git commit -m "Updates, new logo, four starter shapes" || true
npm run release || exit 1
say "Done. In about 10 minutes the release appears at https://github.com/$REPO/releases"
echo "Back up .signing/update-private.pem somewhere safe (it is never uploaded)."
