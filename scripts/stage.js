// Copies just the files the app needs into ./stage (the release workflow then installs the runtime libraries there and packs it).
'use strict';
const fs = require('fs'), path = require('path')
const root = path.join(__dirname, '..'), out = path.join(root, 'stage')
fs.rmSync(out, {recursive: true, force: true}); fs.mkdirSync(out)
for (const f of ['main.js', 'preload.js', 'capture.js', 'updater.js', 'package.json', 'package-lock.json', 'README.md', 'index.html', 'app.js', 'app.css', 'designer.js', 'trace.js', 'shapes.js', 'bunny.js', 'horse.js', 'soften.js', 'cutterfile.js', 'organize.js', 'metal.js', 'overlay.html', 'overlay.js', 'scene.js', 'stamp.js', 'icon.png', 'cutter-file.icns', 'extend-info.plist', 'icon.icns', 'icon.ico', 'trayTemplate.png', 'trayTemplate@2x.png', 'desktop-cookie-cutter-logo.svg', 'desktop-cookie-cutter-logo-white.svg'])
  if (fs.existsSync(path.join(root, f))) fs.copyFileSync(path.join(root, f), path.join(out, f))
console.log('staged into stage/')
