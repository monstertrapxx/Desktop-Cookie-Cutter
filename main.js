const {app, BrowserWindow, screen, ipcMain, dialog, globalShortcut, systemPreferences, desktopCapturer, shell, nativeImage, Tray, Menu} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const {createCanvas} = require('@napi-rs/canvas')
const {capture, contour} = require('./capture')

// How far the top rim of the cutter appears to stand above its cutting edge on screen, in cutter sizes. It comes straight from
// the camera settings in metal.js, so the two can never drift apart.
const LEAN = (() => {
  try {
    const src = fs.readFileSync(path.join(__dirname, 'metal.js'), 'utf8')
    const num = re => Number(src.match(re)[1])
    const tilt = num(/VIEW = \{[^}]*tilt: ([\d.]+)/), fov = num(/VIEW = \{fov: ([\d.]+)/), height = num(/WALL = \{height: ([\d.]+)/), span = num(/SPAN = \{overlay: ([\d.]+)/)
    const D = span / (2 * Math.tan(fov / 2 * Math.PI / 180))
    return Math.tan(tilt * Math.PI / 180) * D * height / (D - height)
  } catch { return .1 }
})()
const REACH = 1                  // the cutter's canvases reach this many cutter-sizes from its centre (SPAN.overlay in metal.js is twice this)
const state = {size: 320, angle: 0}
let library, overlay, ready = false, active = false, busy = false, auto = false, drag, shape, interactive = false, box = 0, pressed = false
const waiting = new Map()
const hit = createCanvas(1, 1).getContext('2d')
const send = (win, type, data) => { if (win && !win.isDestroyed()) win.webContents.send('update', type, data) }
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
// keep saved cutters, favourites and recent captures from earlier builds that were called just "Cookie Cutter"
app.setPath('userData', path.join(app.getPath('appData'), 'Cookie Cutter'))
const history = () => path.join(app.getPath('userData'), 'history')

// ---- program updates for installed copies (Mac app / Windows exe)
// The installed files are never edited (that would break the app's signature on macOS and needs admin rights on Windows). A downloaded update,
// once its signature has checked out (updater.js), is unpacked into a "program" folder in the user's own data folder and this file hands over to
// the copy in there on the next start. If that version cannot start twice in a row it is dropped and the installed version runs again.
if (!global.__DCC_BUNDLED_DIR) {
  let ov = null
  try {
    if (!process.env.DCC_NO_OVERLAY && app.isPackaged && /\.asar/i.test(__dirname)) {
      const base = path.join(app.getPath('userData'), 'program'), curFile = path.join(base, 'current.json')
      const {cmpVer} = require('./updater')
      const cur = JSON.parse(fs.readFileSync(curFile, 'utf8'))
      const dir = path.join(base, String(cur.version))
      if (cur.version && cur.bad && cmpVer(cur.version, require('./package.json').version) > 0) global.__DCC_SKIPPED = 'update ' + cur.version + ' was set aside after failing to start'
      if (cur.version && !cur.bad && cmpVer(cur.version, require('./package.json').version) > 0 && fs.existsSync(path.join(dir, 'main.js'))) {
        const opkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
        const need = parseInt(opkg.cookieCutter && opkg.cookieCutter.minElectron, 10) || 0
        if (opkg.version !== cur.version || parseInt(process.versions.electron, 10) < need) global.__DCC_SKIPPED = 'update ' + cur.version + ' does not fit this app'
        else if ((cur.tries || 0) >= 3) { global.__DCC_SKIPPED = 'update ' + cur.version + ' was set aside after failing to start'; try { fs.writeFileSync(curFile, JSON.stringify({...cur, bad: true})) } catch {} }
        else {
          fs.writeFileSync(curFile, JSON.stringify({...cur, tries: (cur.tries || 0) + 1}))
          // A start counts as good once the window is up, or when the app is closed normally. The file is read again first, so a newer
          // update installed in the meantime is never overwritten with this older record.
          ov = {dir, version: cur.version, good: () => { try { const now = JSON.parse(fs.readFileSync(curFile, 'utf8')); if (now.version === cur.version && now.tries) fs.writeFileSync(curFile, JSON.stringify({...now, tries: 0})) } catch {} }}
        }
      }
    }
  } catch {}
  if (ov) {
    global.__DCC_BUNDLED_DIR = __dirname; global.__DCC_OVERLAY = ov
    process.env.NODE_PATH = [path.join(__dirname, 'node_modules'), process.env.NODE_PATH || ''].filter(Boolean).join(path.delimiter)
    require('module')._initPaths()
    require(path.join(ov.dir, 'main.js'))
    return
  }
}
const shortcut = 'CommandOrControl+Shift+7'
// Windows, and macOS up to 14, honour "leave this window out of screen captures". Newer macOS ignores it, so there
// the cutter has to blink out for the instant of the capture instead.
const canHide = process.platform === 'win32' || (process.platform === 'darwin' && Number(process.getSystemVersion().split('.')[0]) < 15)
let hideFromCapture = canHide

// ---- opening .cutter files: double-click one, drop it on the app icon, or "Open with".
// Only one copy of the app runs. Opening a file while it is running (Windows passes the path on the command line of a second
// launch, macOS sends an open-file event) hands the file to the copy that is already open.
if (!app.requestSingleInstanceLock()) { app.quit(); return }
const isCutterFile = p => typeof p === 'string' && /\.cutter$/i.test(p)
const cutterFilesIn = argv => argv.slice(1).filter(a => isCutterFile(a) && fs.existsSync(a))
function readCutterFiles(paths) {
  return paths.slice(0, 20).map(p => {
    const name = path.basename(p)
    try {
      if (fs.statSync(p).size > 20e6) return {name, error: 'That file is too big'}
      return {name, text: fs.readFileSync(p, 'utf8')}
    } catch { return {name, error: 'Could not be read'} }
  })
}
let libraryReady = false
const queuedFiles = cutterFilesIn(process.argv)
function openCutterFiles(paths) {
  if (!paths.length) return
  if (!libraryReady) { queuedFiles.push(...paths); return }
  try { showLibraryWindow() } catch {}
  send(library, 'files', readCutterFiles(paths))
}
app.on('open-file', (event, file) => { event.preventDefault(); openCutterFiles([file]) })
app.on('second-instance', (event, argv) => openCutterFiles(cutterFilesIn(argv)))

// Windows: make .cutter files open in this app and show its icon (per user, no administrator rights, redone if the app is moved).
async function registerFileType() {
  if (process.platform !== 'win32' || !app.isPackaged) return
  const exe = process.execPath, mark = path.join(app.getPath('userData'), 'file-type.json')
  try { if (JSON.parse(fs.readFileSync(mark, 'utf8')).exe === exe) return } catch {}
  const {execFile} = require('node:child_process')
  const run = (file, args) => new Promise(resolve => execFile(file, args, {windowsHide: true}, error => resolve(!error)))
  const set = (key, value) => run('reg.exe', ['add', 'HKCU\\Software\\Classes\\' + key, '/ve', '/d', value, '/f'])
  const id = 'DesktopCookieCutter.cutter'
  const results = [
    await set('.cutter', id),
    await set(id, 'Cookie cutter'),
    await set(id + '\\DefaultIcon', exe + ',0'),
    await set(id + '\\shell\\open\\command', '"' + exe + '" "%1"')
  ]
  if (!results.every(Boolean)) return
  try { fs.writeFileSync(mark, JSON.stringify({exe})) } catch {}
  run('ie4uinit.exe', ['-show'])           // asks Windows to refresh its icons
}

// --- the desktop cutter ----------------------------------------------------------------------------

// The cutter is drawn on canvases a little larger than it needs, and they are only re-made when the cutter outgrows
// them (or shrinks to a lot less than them), not on every step of the size slider. Everything is drawn at the exact size.
function windowWidth() {
  const need = 2 * Math.round(state.size * REACH)
  if (!box || need > box || box > need * 3) box = 2 * Math.round(need * 1.5 / 2)
  return box
}

// The cutter window is simply the whole display it is on: it never moves or resizes while the cutter is dragged or scaled
// (that was what flashed and warped). The cutter is drawn on canvases that are slid about inside it, and the picture
// reports back where its own window really is, so what is drawn and what is captured always come from the same numbers.
function place() {
  windowWidth()
  state.x = Math.round(state.x); state.y = Math.round(state.y)
  const d = screen.getDisplayNearestPoint({x: state.x, y: state.y}).bounds, b = overlay.getBounds()
  const moved = b.x !== d.x || b.y !== d.y || b.width !== d.width || b.height !== d.height
  if (moved) overlay.setBounds({x: d.x, y: d.y, width: d.width, height: d.height})
  shape = contour(state, 3)
  return moved
}

function follow() {
  place()
  send(overlay, 'move', {cx: state.x, cy: state.y})
}

function refresh(full = false) {
  if (!active || !ready) return
  lastLook = ''
  const moved = place()
  send(overlay, 'model', {size: state.size, angle: state.angle, width: box, cx: state.x, cy: state.y, instant: hideFromCapture, points: full ? state.item.points : null})
  // a window that has just been moved to another display reports its new position a moment later
  if (moved) for (const ms of [60, 250]) setTimeout(() => { if (active) send(overlay, 'move', {cx: state.x, cy: state.y}) }, ms)
  if (!overlay.isVisible()) overlay.showInactive()
}

// Where the system allows it, our windows are left out of screen captures for as long as the cutter is on the desktop. It is switched on when the
// cutter is put on and off when it is taken off, never at the moment of a capture: changing it then makes the windows blink.
let shielded = false
function shield(on) {
  on = Boolean(on && hideFromCapture)
  if (on === shielded) return
  shielded = on
  for (const w of [overlay, library]) { try { if (w && !w.isDestroyed()) w.setContentProtection(on) } catch {} }
}
function activate() {
  if (!state.item) return
  if (!active) {
    const b = library.getBounds(), d = screen.getDisplayMatching(b).workArea
    state.x = Math.round(Math.min(d.x + d.width - state.size / 2 - 20, b.x + b.width + state.size / 2 + 30))
    state.y = Math.round(d.y + d.height / 2)
    active = true
  }
  shield(true)
  refresh(true)
  send(library, 'cutter', true)
  updateTray()
}

function hideCutter() {
  active = false; drag = null; interactive = false
  shield(false)
  overlay.hide()
  send(library, 'cutter', false)
  updateTray()
}

// Only the metal rim takes the mouse; everything else on the cutter window lets clicks fall through.
let lastLook = ''
function pointer() {
  if (!active || busy || !ready) return
  const p = screen.getCursorScreenPoint()
  if (!drag) {                                    // nothing moved since the last look: nothing to work out
    const look = p.x + ',' + p.y + ',' + state.x + ',' + state.y + ',' + state.size + ',' + state.angle
    if (look === lastLook) return
    lastLook = look
  }
  if (drag) {
    if (state.x !== p.x + drag.x || state.y !== p.y + drag.y) { state.x = p.x + drag.x; state.y = p.y + drag.y; follow() }
    return
  }
  const {left, right, top, bottom, path: outline} = shape
  hit.lineWidth = 18 + state.size * .04
  const r = hit.lineWidth
  // the metal you see runs from the cutting edge (on the outline) up to the rim (LEAN higher): grab it anywhere along that
  const lean = LEAN * state.size
  const near = (y) => hit.isPointInStroke(outline, p.x, y)
  const over = p.x >= left - r && p.x <= right + r && p.y >= top - r - lean && p.y <= bottom + r && (near(p.y) || near(p.y + lean * .5) || near(p.y + lean))
  if (over !== interactive) { interactive = over; overlay.setIgnoreMouseEvents(!over) }
}

// --- updates: Settings > Updates. Looks at the newest GitHub release, installs its signed update file, restarts ---------------------
const PKG = (() => { try { return require('./package.json') } catch { return {} } })()
// A downloaded update that has got as far as showing its window is a good start: clear its failed-start count. The record is read
// again and only changed if it still names this running version, so an update installed while the app is open is never undone.
function markGood() {
  if (!global.__DCC_OVERLAY) return
  try {
    const file = path.join(app.getPath('userData'), 'program', 'current.json'), now = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (String(now.version) === String(PKG.version) && now.tries) fs.writeFileSync(file, JSON.stringify({...now, tries: 0}))
  } catch {}
}
const UPDATE_REPO = (() => { const r = String((PKG.cookieCutter && PKG.cookieCutter.updateRepo) || '').trim(); return /^[\w.-]+\/[\w.-]+$/.test(r) ? r : '' })()
const upd = require('./updater').create({
  appDir: __dirname, currentVersion: PKG.version || app.getVersion(), repo: UPDATE_REPO,
  publicKey: String((PKG.cookieCutter && PKG.cookieCutter.updateKey) || ''), overlayDir: path.join(app.getPath('userData'), 'program'),
  packaged: app.isPackaged && /\.asar/i.test(__dirname), log: (...a) => dbg(...a),
  openExternal: u => { if (/^https:\/\//i.test(u)) shell.openExternal(u) },
  relaunch: () => { app.releaseSingleInstanceLock(); app.relaunch(); app.exit(0) }
})
upd.onChange(st => send(library, 'update:state', st))

// --- the cut ---------------------------------------------------------------------------------------------

// Ask the cutter window to do something and wait for it to say it is finished.
function ask(type, data, reply, limit) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(reply); reject(Error('The cutter did not respond.')) }, limit)
    waiting.set(reply, error => { clearTimeout(timer); error ? reject(Error(error)) : resolve() })
    send(overlay, type, data)
  })
}

// Where captures go: the folder the person chose in Settings (kept in settings.json in the app's data folder), else Pictures.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {} } catch { return {} } }
const saveDir = () => { const d = readSettings().saveDir; try { if (typeof d === 'string' && fs.statSync(d).isDirectory()) return d } catch {} return app.getPath('pictures') }
async function save(png, name) {
  const defaultPath = path.join(saveDir(), `${name} ${Date.now()}.png`)
  const opts = {title: 'Save PNG', defaultPath, filters: [{name: 'PNG', extensions: ['png']}]}
  let dest = defaultPath
  if (!auto) {
    const parent = library && library.isVisible() ? library : null
    dest = (await (parent ? dialog.showSaveDialog(parent, opts) : dialog.showSaveDialog(opts))).filePath
  }
  if (!dest) return null
  fs.mkdirSync(path.dirname(dest), {recursive: true})
  fs.writeFileSync(dest, png)
  fs.mkdirSync(history(), {recursive: true})
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  fs.writeFileSync(path.join(history(), id + '.png'), png)
  fs.writeFileSync(path.join(history(), id + '.json'), JSON.stringify({id, name, created: Date.now(), file: id + '.png'}))
  return {id, name}
}

// macOS only lets an app capture the screen once the person has switched it on. Asking once registers the app in
// the Screen Recording list; the library window then walks them through the rest (see app.js).
// A real (tiny) capture of the screen and windows: this is what makes macOS list the app under Screen Recording
// and show its own "would like to record this computer's screen" prompt. A 1x1 thumbnail did not do it.
async function tryCapture() {
  for (let i = 0; i < 2; i++) await desktopCapturer.getSources({types: ['screen', 'window'], thumbnailSize: {width: 96, height: 96}}).catch(() => {})
}
const screenStatus = () => process.platform === 'darwin' ? systemPreferences.getMediaAccessStatus('screen') : 'granted'
async function screenAllowed() {
  if (screenStatus() === 'granted') return true
  await tryCapture()
  return screenStatus() === 'granted'
}

function showLibraryWindow() {
  if (!library || library.isDestroyed()) return
  if (library.isMinimized()) library.restore()
  library.show(); library.focus()
}

const dbg = (...a) => { if (process.env.DCC_DEBUG) console.log('[dcc]', ...a) }
async function stamp() {
  dbg('stamp', {busy, item: !!state.item, active})
  if (busy || !state.item) return
  if (!active) { activate(); return }
  if (screenStatus() !== 'granted' && !(await screenAllowed())) { showLibraryWindow(); send(library, 'permission-needed'); return }
  busy = true; drag = null; interactive = false
  send(library, 'busy', true)
  const showLibrary = library.isVisible() && !library.isMinimized()
  const protect = hideFromCapture
  let saved = null
  try {
    overlay.setIgnoreMouseEvents(true)
    // The cutter stays exactly where it is. Where the system lets us, its window (and ours) are simply left out of
    // the capture, so the cutter starts pressing into the screen at once while the screen is grabbed behind it.
    // Elsewhere it blinks out in place for the instant the screen is grabbed. It never lifts away.
    if (protect) {
      shield(true)                                          // already on since the cutter was put on: nothing blinks
      send(overlay, 'press'); pressed = true
      await delay(45)
    } else {
      if (showLibrary) library.hide()
      await ask('wind', null, 'cleared', 3000); await delay(70)
    }
    dbg('capturing')
    let piece
    try { piece = await capture(state) } finally {
    }
    dbg('captured', piece.width, piece.height)
    // screen coordinates: the cutter window turns them into its own, using where it really is
    await ask('strike', {png: piece.png, fromHidden: !protect, rect: {x: piece.x, y: piece.y, w: piece.width, h: piece.height}}, 'held', 9000)
    // the cutter is now hanging in the air with the piece inside it: this is when the save window opens
    if (showLibrary && !library.isVisible()) library.show()
    dbg('held')
    saved = await save(piece.png, state.item.name)
    await ask('release', {saved: Boolean(saved)}, 'done', 4000)
  } catch (error) {
    send(overlay, 'rest')
    if (showLibrary && !library.isVisible()) library.show()
    showLibraryWindow()
    send(library, 'error', error.message)
  } finally {
    if (showLibrary && !library.isDestroyed() && !library.isVisible()) library.show()
    busy = false; pressed = false
    send(library, 'busy', false)
    if (saved) send(library, 'saved', saved)
  }
}

// --- windows ---------------------------------------------------------------------------------------------

// --- menu bar icon: bring the window back, unequip the cutter, quit ------------------------------------------

let tray
function trayMenu() {
  const visible = library && !library.isDestroyed() && library.isVisible()
  return Menu.buildFromTemplate([
    {label: visible ? 'Hide window' : 'Show window', click: () => visible ? library.hide() : showLibraryWindow()},
    {label: 'Unequip cutter', enabled: active, click: hideCutter},
    {label: 'Capture now  (' + (process.platform === 'darwin' ? '⌘⇧7' : 'Ctrl+Shift+7') + ')', enabled: active, click: stamp},
    {type: 'separator'},
    {label: 'Quit Desktop Cookie Cutter', click: () => app.quit()}
  ])
}
const updateTray = () => tray?.setContextMenu(trayMenu())
function createTray() {
  const image = nativeImage.createFromPath(path.join(__dirname, 'trayTemplate.png'))
  if (process.platform === 'darwin') image.setTemplateImage(true)
  tray = new Tray(image)
  tray.setToolTip('Desktop Cookie Cutter')
  tray.on('click', () => { if (process.platform !== 'darwin') (library.isVisible() ? library.hide() : showLibraryWindow()) })
  updateTray()
  for (const e of ['show', 'hide']) library.on(e, updateTray)
}

function createLibrary() {
  const a = screen.getPrimaryDisplay().workArea
  library = new BrowserWindow({
    x: a.x + Math.max(0, a.width - 800), y: a.y + 40, width: 780, height: 400, minWidth: 640, minHeight: 360,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
    resizable: true, maximizable: false, alwaysOnTop: true, title: 'Desktop Cookie Cutter',
    ...(process.platform === 'win32' ? {icon: path.join(__dirname, 'icon.ico')} : {}),
    webPreferences: {preload: path.join(__dirname, 'preload.js'), sandbox: true}
  })
  library.setAlwaysOnTop(true, 'floating')
  library.loadFile(path.join(__dirname, 'index.html'))
  library.once('ready-to-show', () => library.show())
  library.on('closed', () => app.quit())
}

function createOverlay() {
  overlay = new BrowserWindow({
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, skipTaskbar: true,
    focusable: false, resizable: process.platform === 'linux', enableLargerThanScreen: true, alwaysOnTop: true,
    webPreferences: {preload: path.join(__dirname, 'preload.js'), sandbox: true, backgroundThrottling: false}
  })
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen: true})
  overlay.setIgnoreMouseEvents(true)
  overlay.loadFile(path.join(__dirname, 'overlay.html'))
}

ipcMain.on('action', (event, type, data) => {
  if (event.sender === overlay?.webContents) {
    switch (type) {
      case 'ready': ready = true; refresh(true); return
      case 'cleared': case 'held': case 'done': waiting.get(type)?.(data); waiting.delete(type); return
    }
  }
  if (type === 'library-ready') { libraryReady = true; const paths = queuedFiles.splice(0); if (paths.length) openCutterFiles(paths); return }
  if (type === 'closeBtn') return app.quit()
  if (busy) return
  switch (type) {
    case 'initial': state.item = data; break
    case 'select': state.item = data; if (active) refresh(true); break
    case 'equip': state.item = data; activate(); break
    case 'adjust': Object.assign(state, data); if (active) refresh(); break
    case 'drag': {
      const p = screen.getCursorScreenPoint()
      drag = data ? {x: state.x - p.x, y: state.y - p.y} : null
      break
    }
    case 'wheel':
      if (!data.rotate) break                      // scrolling no longer resizes the cutter; size is set in the window
      state.angle = Math.min(180, Math.max(-180, state.angle - data.delta * 5))
      send(library, 'adjust', {size: state.size, angle: state.angle})
      refresh()
      break
    case 'auto': auto = Boolean(data); break
    case 'keep-visible': hideFromCapture = canHide && Boolean(data); shield(active); break
    case 'designer': {
      // the designer needs room: grow the window leftwards (keeping its right edge), and put it back afterwards
      const b = library.getBounds(), wa = screen.getDisplayMatching(b).workArea
      if (data) {
        library.__before ||= b
        const w = Math.min(900, wa.width), h = Math.min(580, wa.height)
        library.setMinimumSize(640, 380)
        library.setBounds({x: Math.max(wa.x, b.x + b.width - w), y: Math.min(b.y, wa.y + wa.height - h), width: w, height: h})
      } else if (library.__before) { library.setBounds(library.__before); library.__before = null }
      break
    }
    case 'name': if (state.item) state.item = {...state.item, name: String(data || '').slice(0, 60)}; break   // a cutter was renamed
    case 'hide': hideCutter(); break
    case 'min': library.hide(); break                       // hide to the menu bar; the icon there brings it back
    case 'quit': app.quit(); break
    case 'reveal-app': { // select this app in Finder, so it can be dragged into (or added with +) the Screen Recording list
      const bundle = path.resolve(process.execPath, '..', '..', '..')
      shell.showItemInFolder(bundle.endsWith('.app') ? bundle : process.execPath)
      break
    }
    case 'relaunch': app.releaseSingleInstanceLock(); app.relaunch(); app.exit(0); break
    case 'capture': stamp(); break
    case 'permission-settings': if (process.platform === 'darwin') tryCapture().then(() => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')); break
  }
})

ipcMain.handle('invoke', async (_, type, data) => {
  switch (type) {
    case 'permission': return process.platform === 'darwin' ? screenStatus() : 'managed'
    case 'update:state': return upd.getState()
    case 'update:check': return upd.check()
    case 'update:apply': {
      if (!app.isPackaged) { const st = upd.getState(); if (st.url) shell.openExternal(st.url); return st }     // running from the source folder: never overwrite your own code
      const st = await upd.apply(); if (st.status === 'ready') setTimeout(() => upd.restart(), 1500); return st }
    case 'update:open': { const u = String(data || ''); if (/^https:\/\/github\.com\//i.test(u)) shell.openExternal(u); return true }
    case 'about': return {name: PKG.productName || 'Desktop Cookie Cutter', version: PKG.version || app.getVersion(), repo: UPDATE_REPO, source: global.__DCC_OVERLAY ? 'downloaded update' : app.isPackaged ? 'installed app' : 'source folder', skipped: global.__DCC_SKIPPED || '', where: app.isPackaged ? process.execPath : __dirname}
    case 'capture:info': return {canHide, keepVisible: hideFromCapture}
    case 'permission:who': return process.env.DCC_VIA === 'Terminal' ? 'Terminal' : 'Desktop Cookie Cutter'
    case 'permission:open':       // the system's own privacy page (Windows has no per-app screen recording switch)
      if (process.platform === 'win32') shell.openExternal('ms-settings:privacy')
      else if (process.platform === 'darwin') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
      return true
    case 'permission:reset': {      // macOS keeps the switch "on" for the OLD copy of the app after a reinstall; wipe that entry so the new copy can ask again
      if (process.platform !== 'darwin') return false
      let id = ''
      try { id = (fs.readFileSync(path.resolve(process.execPath, '..', '..', 'Info.plist'), 'utf8').match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/) || [])[1] || '' } catch {}
      if (!/^[\w.-]+$/.test(id)) return false
      await new Promise(r => require('child_process').execFile('/usr/bin/tccutil', ['reset', 'ScreenCapture', id], () => r()))
      await tryCapture()                                     // puts this copy back in the list with a fresh prompt
      shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
      return true
    }
    case 'permission:request': {
      await screenAllowed()                                  // gets this app into the Screen Recording list
      await new Promise(r => setTimeout(r, 600))             // let macOS show its own prompt first, if it is going to
      if (screenStatus() !== 'granted') shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture')
      return screenStatus()
    }
    case 'history:list': {
      fs.mkdirSync(history(), {recursive: true})
      return fs.readdirSync(history()).filter(f => f.endsWith('.json')).flatMap(f => {
        try {
          const meta = JSON.parse(fs.readFileSync(path.join(history(), f), 'utf8'))
          const image = nativeImage.createFromPath(path.join(history(), meta.file))
          if (image.isEmpty()) return []
          return [{...meta, thumbnail: image.resize({width: 160}).toDataURL()}]
        } catch { return [] }
      }).sort((a, b) => b.created - a.created)
    }
    case 'history:delete':
      for (const ext of ['.json', '.png']) try { fs.unlinkSync(path.join(history(), path.basename(String(data)) + ext)) } catch {}
      return true
    case 'history:clear': fs.rmSync(history(), {recursive: true, force: true}); return true
    case 'savedir:get': return saveDir()
    case 'savedir:choose': {
      const r = await dialog.showOpenDialog(library, {title: 'Save captures to', defaultPath: saveDir(), properties: ['openDirectory', 'createDirectory']})
      if (r.canceled || !r.filePaths[0]) return null
      try { fs.writeFileSync(settingsFile(), JSON.stringify({...readSettings(), saveDir: r.filePaths[0]})) } catch { return null }
      return r.filePaths[0]
    }
    case 'cutter:save': {         // a .cutter file: one cutter, a pack, or everything
      const text = String(data?.text || '')
      if (!text || text.length > 20e6) return {ok: false, error: 'Nothing to save'}
      const name = String(data?.name || '').replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'cutters'
      const r = await dialog.showSaveDialog(library, {title: 'Share cutters', defaultPath: path.join(app.getPath('documents'), name + '.cutter'), filters: [{name: 'Cookie cutters', extensions: ['cutter']}]})
      if (r.canceled || !r.filePath) return {ok: false}
      const file = /\.cutter$/i.test(r.filePath) ? r.filePath : r.filePath + '.cutter'
      try { fs.writeFileSync(file, text, 'utf8') } catch (e) { return {ok: false, error: 'Could not save: ' + e.message} }
      try { shell.showItemInFolder(file) } catch {}
      return {ok: true, name: path.basename(file)}
    }
    case 'cutter:open': {         // read one or more .cutter files; the window checks what is in them
      const r = await dialog.showOpenDialog(library, {title: 'Add cutters', properties: ['openFile', 'multiSelections'], filters: [{name: 'Cookie cutters', extensions: ['cutter']}]})
      if (r.canceled) return []
      return readCutterFiles(r.filePaths)
    }
    case 'history:export': {
      const id = path.basename(String(data)), file = path.join(history(), id + '.png')
      const r = await dialog.showSaveDialog(library, {title: 'Save PNG', defaultPath: path.join(saveDir(), id + '.png'), filters: [{name: 'PNG', extensions: ['png']}]})
      if (!r.canceled && r.filePath) fs.copyFileSync(file, r.filePath)
      return !r.canceled
    }
  }
})

app.whenReady().then(() => {
  markGood()        // this version got far enough to run: it is not a failed start, however quickly the app is opened and closed
  createOverlay()
  createLibrary()
  createTray()
  registerFileType().catch(() => {})
  if (process.platform === 'darwin' && screenStatus() !== 'granted') setTimeout(tryCapture, 1500)   // first launch: macOS shows its own permission prompt right away
  if (process.platform === 'darwin') try { app.dock.setIcon(path.join(__dirname, 'icon.png')) } catch {}
  dbg('start', PKG.version, __dirname)
  setInterval(pointer, 8)
  setTimeout(() => { if (UPDATE_REPO) upd.check({quiet: true}) }, 5000)
  setTimeout(() => { try { markGood() } catch {} }, 20000)     // a program update that stayed up this long is kept
  const relayout = () => { if (active) refresh() }
  screen.on('display-removed', relayout); screen.on('display-metrics-changed', relayout)
  if (!globalShortcut.register(shortcut, stamp)) dialog.showMessageBox({message: 'The capture shortcut is already in use. Use the Capture button instead.'})
})
app.on('will-quit', () => { globalShortcut.unregisterAll(); try { markGood() } catch {} })

// --- live editing -----------------------------------------------------------------------------------------
// When run from source (npm start / start.command) the app watches its own files: change a window's code or
// styles and that window reloads, change the main-process code and the whole app restarts. Nothing to press.
if (!app.isPackaged) {
  const libraryFiles = new Set(['index.html', 'app.js', 'app.css', 'designer.js', 'trace.js', 'shapes.js', 'horse.js', 'soften.js', 'cutterfile.js', 'organize.js'])
  const overlayFiles = new Set(['overlay.html', 'overlay.js', 'scene.js', 'stamp.js'])
  const restartFiles = new Set(['main.js', 'capture.js', 'preload.js', 'package.json'])
  let pending = new Set(), timer
  const apply = () => {
    if (busy) { timer = setTimeout(apply, 500); return }      // never reload in the middle of a capture
    const changed = pending; pending = new Set()
    if ([...changed].some(n => restartFiles.has(n))) { app.releaseSingleInstanceLock(); app.relaunch(); app.exit(0); return }
    if ([...changed].some(n => libraryFiles.has(n) || n === 'metal.js') && library && !library.isDestroyed()) library.webContents.reloadIgnoringCache()
    if ([...changed].some(n => overlayFiles.has(n) || n === 'metal.js') && overlay && !overlay.isDestroyed()) { ready = false; overlay.webContents.reloadIgnoringCache() }
  }
  app.whenReady().then(() => {
    try {
      fs.watch(__dirname, {recursive: true}, (_, file) => {
        if (!file || file.includes("node_modules") || file.includes(".app/") || file.startsWith(".")) return
        const name = path.basename(file)
        if (!libraryFiles.has(name) && !overlayFiles.has(name) && !restartFiles.has(name) && name !== 'metal.js') return
        pending.add(name)
        clearTimeout(timer)
        timer = setTimeout(apply, 250)
      })
    } catch { /* watching is a convenience only */ }
  })
}
app.on('window-all-closed', () => app.quit())
app.on('activate', () => { if (library && !library.isDestroyed()) library.show() })
