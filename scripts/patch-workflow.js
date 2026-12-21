// Adds the .cutter file type (Mac) to the release workflow's packaging step. Safe to run any number of times.
'use strict'
const fs = require('fs'), path = require('path')
const file = path.join(__dirname, '..', '.github', 'workflows', 'release.yml')
if (!fs.existsSync(file)) { console.log('no release workflow here, nothing to patch'); process.exit(0) }
let text = fs.readFileSync(file, 'utf8')
if (text.includes('extend-info.plist')) { console.log('workflow already has the file type'); process.exit(0) }
const from = '--icon=stage/${{ matrix.icon }}'
if (!text.includes(from)) { console.log('could not find the packaging step in the workflow'); process.exit(1) }
text = text.replace(from, from + ' --extend-info=stage/extend-info.plist --extra-resource=stage/cutter-file.icns')
fs.writeFileSync(file, text)
console.log('workflow updated: .cutter files will open in the Mac app and show its icon')
