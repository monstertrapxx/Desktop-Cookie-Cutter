#!/bin/bash
# Publishes the version in package.json as a new release (and the in-app update). Run:  bash release-update.command
cd "$(dirname "$0")" || exit 1
npm install || exit 1
npm test || { echo "The tests failed, so nothing was published."; exit 1; }
node scripts/patch-workflow.js || exit 1
git add -A
git commit -m "Version $(node -p "require('./package.json').version")" || true
npm run release
