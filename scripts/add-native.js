// Adds the drawing library's build for another processor type:  node scripts/add-native.js canvas-darwin-x64   (run inside stage/)
'use strict';
const {execFileSync} = require('child_process'), fs = require('fs'), path = require('path'), os = require('os')
const name = process.argv[2]
if (!name) throw Error('name of the @napi-rs package, e.g. canvas-darwin-x64')
const version = require(path.resolve('node_modules/@napi-rs/canvas/package.json')).version
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'native-'))
execFileSync('npm', ['pack', `@napi-rs/${name}@${version}`, '--pack-destination', tmp], {stdio: 'inherit', shell: process.platform === 'win32'})
const tgz = fs.readdirSync(tmp).find(f => f.endsWith('.tgz'))
const dest = path.resolve('node_modules/@napi-rs', name)
fs.rmSync(dest, {recursive: true, force: true}); fs.mkdirSync(dest, {recursive: true})
execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', dest, '--strip-components=1'], {stdio: 'inherit'})
console.log('added', name, version)
