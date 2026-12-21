import {collection, outline} from './shapes.js'
import {soften} from './soften.js'
import {preview} from './metal.js'
import * as designer from './designer.js'

const $ = id => document.getElementById(id)
const api = window.desktop
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value))

// Custom cutters are stored as their outline. (Older versions stored an SVG path, `d`, which still loads.)
const custom = []
for (const c of read('custom', [])) { try { custom.push({id: c.id, name: c.name, category: 'Custom', points: soften(c.points || outline(c.d))}) } catch {} }
const saveCustom = () => write('custom', custom.map(({id, name, points}) => ({id, name, points})))
let favorites = read('favorites', [])
let category = 'All', view = 'cutters', selectedId = read('selected', 'heart'), cutterOn = false
const thumbs = new Map()

const items = () => [...collection, ...custom]
const current = () => items().find(x => x.id === selectedId) || items()[0]
const thumb = item => { if (!thumbs.has(item.id)) thumbs.set(item.id, preview(item.points, 280)); return thumbs.get(item.id) }
const payload = item => ({name: item.name, points: item.points})

function status(text, error = false) {
  const el = $('status')
  el.textContent = text
  el.classList.toggle('error', error)
  el.classList.add('visible')
  clearTimeout(status.timer)
  status.timer = setTimeout(() => el.classList.remove('visible'), 2600)
}

function renderGallery() {
  const list = items().filter(x => category === 'All' || x.category === category)
  $('shapeCount').textContent = list.length
  const track = $('galleryTrack')
  track.replaceChildren()
  if (category === 'All' || category === 'Custom') {
    const make = document.createElement('div')
    make.className = 'shape-card new-card'
    make.innerHTML = '<span class="model-slot"><span aria-hidden="true">＋</span></span><span class="shape-name">New cutter</span>'
    make.title = 'Make your own cutter from a picture'
    make.addEventListener('click', () => $('importFile').click())
    track.append(make)
  }
  if (!list.length && category !== 'Custom') {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    empty.textContent = category === 'Custom' ? 'No custom cutters yet.' : 'No cutters here.'
    track.append(empty)
    return
  }
  for (const item of list) {
    const fav = favorites.includes(item.id)
    const card = document.createElement('div')
    card.className = 'shape-card' + (item.id === selectedId ? ' selected' : '') + (cutterOn && item.id === selectedId ? ' equipped' : '')
    card.dataset.id = item.id
    card.innerHTML = '<span class="model-slot"><img alt="" draggable="false"></span><span class="shape-name"></span><button class="favorite-toggle"></button>'
    card.querySelector('img').src = thumb(item)
    card.querySelector('.shape-name').textContent = item.name
    const star = card.querySelector('.favorite-toggle')
    star.classList.toggle('active', fav)
    star.textContent = fav ? '★' : '☆'
    star.setAttribute('aria-label', fav ? 'Remove favorite' : 'Add favorite')
    star.addEventListener('click', e => { e.stopPropagation(); toggleFavorite(item.id) })
    card.addEventListener('click', e => {
      if (e.detail < 2) card._wasOn = cutterOn && selectedId === item.id     // what it was before this click pair
      select(item.id)
    })
    card.addEventListener('dblclick', () => card._wasOn ? api.send('hide') : equip(item))
    if (item.category === 'Custom') {
      const x = document.createElement('button')
      x.className = 'remove-custom'; x.textContent = '×'; x.title = 'Delete this cutter'
      x.addEventListener('click', e => { e.stopPropagation(); removeCustom(item.id) })
      card.append(x)
    }
    track.append(card)
  }
}

function select(id) {
  selectedId = id
  write('selected', id)
  const item = current()
  $('selectedName').textContent = item.name
  document.querySelectorAll('.shape-card').forEach(x => x.classList.toggle('selected', x.dataset.id === id))
  markEquipped()
  api.send('select', payload(item))
}

function equip(item) {
  select(item.id)
  api.send('equip', payload(item))
}

function toggleFavorite(id) {
  favorites = favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites, id]
  write('favorites', favorites)
  renderGallery()
  renderFavorites()
}

function setView(next) {
  view = next
  for (const v of ['cutters', 'recent', 'favorites']) $(v + 'View').hidden = v !== next
  $('settingsView').hidden = true
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('active', x.dataset.view === next))
  if (next === 'cutters') renderGallery()
  if (next === 'recent') renderHistory()
  if (next === 'favorites') renderFavorites()
}

// --- size and rotation ------------------------------------------------------------------------------------

// The slider runs on a log scale: every step multiplies the size, so small cutters are as easy to set as huge ones.
const SIZE = {min: 64, max: 960}
const fromSlider = v => Math.round(SIZE.min * Math.pow(SIZE.max / SIZE.min, v / 1000))
const toSlider = size => 1000 * Math.log(Math.max(SIZE.min, Math.min(SIZE.max, size)) / SIZE.min) / Math.log(SIZE.max / SIZE.min)
const sizeNow = () => fromSlider(Number($('sizeSlider').value))
const putSize = size => { $('sizeSlider').value = Math.round(toSlider(size)) }
let angle = 0
function showAdjust() {
  $('sizeValue').textContent = sizeNow()
  $('angleValue').textContent = Math.round(angle) + '°'
}
let queued = false
function adjust(send = true) {
  showAdjust()
  if (!send || queued) return
  queued = true                                    // at most one message every few ms while the slider is dragged
  setTimeout(() => { queued = false; api.send('adjust', {size: sizeNow(), angle}) }, 10)
}
const setSize = size => { putSize(size); adjust() }
const turn = by => { angle = ((angle + by + 540) % 360) - 180; adjust() }

// --- history ----------------------------------------------------------------------------------------------

const when = t => new Date(t).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})
async function renderHistory() {
  const list = await api.invoke('history:list')
  $('recentCount').textContent = list.length
  if (view !== 'recent') return
  const box = $('historyList')
  box.replaceChildren()
  if (!list.length) {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    empty.textContent = 'No captures yet. Double-click the desktop cutter or press Capture.'
    box.append(empty)
    return
  }
  for (const item of list) {
    const row = document.createElement('div')
    row.className = 'history-item'
    const img = document.createElement('img'); img.src = item.thumbnail; img.alt = ''
    const label = document.createElement('div'); label.className = 'when'
    label.innerHTML = '<span class="name"></span><small></small>'
    label.querySelector('.name').textContent = item.name
    label.querySelector('small').textContent = when(item.created)
    const save = document.createElement('button'); save.className = 'text-button'; save.textContent = 'Save PNG'
    save.onclick = async () => { if (await api.invoke('history:export', item.id)) status('Saved') }
    const del = document.createElement('button'); del.className = 'text-button'; del.textContent = 'Delete'
    del.onclick = async () => { await api.invoke('history:delete', item.id); renderHistory() }
    row.append(img, label, save, del)
    box.append(row)
  }
}

function renderFavorites() {
  const box = $('favoritesList')
  box.replaceChildren()
  const list = items().filter(x => favorites.includes(x.id))
  if (!list.length) {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    empty.textContent = 'No favorites yet. Hover a cutter and tap its star.'
    box.append(empty)
    return
  }
  for (const item of list) {
    const b = document.createElement('button')
    b.className = 'favorite-item'
    b.textContent = item.name
    b.onclick = () => { setView('cutters'); equip(item) }
    box.append(b)
  }
}

// --- import -----------------------------------------------------------------------------------------------

function removeCustom(id) {
  const i = custom.findIndex(c => c.id === id)
  if (i < 0 || !confirm(`Delete "${custom[i].name}"?`)) return
  custom.splice(i, 1); saveCustom()
  favorites = favorites.filter(f => f !== id); write('favorites', favorites)
  if (selectedId === id) select('heart')
  renderGallery(); renderFavorites()
}

async function startDesigner(file) {
  if (!file) return
  try {
    if (file.size > 25e6) throw Error('That file is too big')
    await designer.open(file, {
      shown: on => api.send('designer', on),
      choose: () => $('importFile').click(),
      add: ({name, points}) => {
        while (items().some(i => i.name === name)) name += ' copy'
        const item = {id: 'custom-' + Date.now(), name, category: 'Custom', points}
        try { custom.push(item); saveCustom() } catch { custom.pop(); status('Not enough storage left to keep this cutter', true); return }
        designer.close()
        category = 'Custom'
        document.querySelectorAll('.category').forEach(b => b.classList.toggle('active', b.dataset.category === category))
        setView('cutters'); renderGallery(); equip(item)
        $('galleryViewport').scrollLeft = 1e6
        status('Added ' + name)
      }
    })
  } catch (e) { status(e.message || 'That picture could not be opened', true) }
}

// --- settings ---------------------------------------------------------------------------------------------

function setTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark'
  document.documentElement.dataset.theme = next
  localStorage.setItem('theme', next)
  document.querySelectorAll('#theme button').forEach(b => b.classList.toggle('on', b.dataset.theme === next))
}
async function showPermission() {
  if (api.platform !== 'darwin') { $('permissionStatus').textContent = 'Managed by your system'; return }
  const labels = {granted: 'Allowed', denied: 'Not allowed', restricted: 'Restricted', 'not-determined': 'Not asked yet'}
  const value = await api.invoke('permission')
  $('permissionStatus').textContent = labels[value] || 'Unknown'
}
function markEquipped() {
  document.querySelectorAll('.shape-card').forEach(x => x.classList.toggle('equipped', cutterOn && x.dataset.id === selectedId))
  document.querySelector('.selected-dot')?.classList.toggle('on', cutterOn)
}
function showCutterState(on) {
  cutterOn = on
  markEquipped()
  $('cutterState').classList.toggle('on', on)
  $('cutterState').lastElementChild.textContent = on ? 'On screen' : 'Hidden'
  $('hideCutter').disabled = !on
  $('unequipButton').hidden = !on
}
function setAuto(on) {
  localStorage.setItem('auto', String(on))
  $('autoSave').setAttribute('aria-pressed', String(on))
  api.send('auto', on)
}

// --- screen permission -------------------------------------------------------------------------------------
// macOS needs the person to switch screen capture on once. This walks them through it in the window itself:
// one button asks (which puts the app in the list and opens the right Settings page), we watch for the switch
// to flip, and a Restart button finishes the job. Nothing to look up, no dialogs.
let permission = 'granted', permissionStep = 'idle', permissionTimer = 0, who = 'Desktop Cookie Cutter'
function renderBanner() {
  const banner = $('permissionBanner'), text = $('bannerText'), button = $('bannerAction')
  banner.hidden = permission === 'granted' && permissionStep === 'idle'
  $('bannerFinder').hidden = permissionStep !== 'waiting'
  $('bannerFinder').onclick = () => api.send('reveal-app')
  banner.classList.toggle('ok', permissionStep === 'restart')
  if (permissionStep === 'restart') {
    text.textContent = 'Screen capture is on. Restart Desktop Cookie Cutter once to finish.'
    button.textContent = 'Restart now'; button.onclick = () => api.send('relaunch')
  } else if (permissionStep === 'waiting') {
    text.textContent = `In the list that just opened, switch on ${who} (if it is already on, switch it off and on again). Not listed? Press the + under the list, then pick the app: use Show app in Finder to find it. This updates by itself.`
    button.textContent = 'Open settings again'; button.onclick = () => api.invoke('permission:request')
  } else {
    text.textContent = 'Desktop Cookie Cutter needs permission to see your screen so it can cut things out. Nothing is recorded or sent anywhere.'
    button.textContent = 'Allow screen capture'
    button.onclick = async () => { permissionStep = 'waiting'; renderBanner(); await api.invoke('permission:request'); watchPermission() }
  }
}
function watchPermission() {
  clearInterval(permissionTimer)
  permissionTimer = setInterval(async () => {
    permission = await api.invoke('permission')
    if (permission === 'granted') { clearInterval(permissionTimer); permissionStep = 'restart' }
    renderBanner()
  }, 1200)
}
async function checkPermission() {
  if (api.platform !== 'darwin') return
  who = (await api.invoke('permission:who')) || who
  permission = await api.invoke('permission')
  if (permission !== 'granted') { permissionStep = 'idle'; renderBanner() }
}

function setKeepVisible(on) {
  localStorage.setItem('keepVisible', String(on))
  $('keepVisible').setAttribute('aria-pressed', String(on))
  api.send('keep-visible', on)
}
async function initKeepVisible() {
  const info = await api.invoke('capture:info')
  if (!info?.canHide) { $('keepVisibleRow').hidden = true; return }
  const saved = localStorage.getItem('keepVisible')
  setKeepVisible(saved === null ? true : saved === 'true')
}

// --- wiring -----------------------------------------------------------------------------------------------

document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)))
document.querySelectorAll('.category').forEach(b => b.addEventListener('click', () => {
  category = b.dataset.category
  document.querySelectorAll('.category').forEach(x => x.classList.toggle('active', x === b))
  renderGallery()
}))
$('sizeSlider').addEventListener('input', () => adjust())
$('sizeMinus').onclick = () => setSize(sizeNow() / 1.1)
$('sizePlus').onclick = () => setSize(sizeNow() * 1.1)
$('rotateLeft').onclick = () => turn(-15)
$('rotateRight').onclick = () => turn(15)
$('captureButton').onclick = () => api.send('capture')
$('importButton').onclick = () => $('importFile').click()
$('importFile').onchange = e => { startDesigner(e.target.files[0]); e.target.value = '' }
designer.init()
for (const t of ['dragenter', 'dragover']) window.addEventListener(t, e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('window').classList.add('drop-target') } })
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('window').classList.remove('drop-target') })
window.addEventListener('drop', e => { e.preventDefault(); $('window').classList.remove('drop-target'); startDesigner(e.dataTransfer?.files?.[0]) })
$('settingsButton').onclick = () => {
  $('settingsView').hidden = false
  for (const v of ['cutters', 'recent', 'favorites']) $(v + 'View').hidden = true
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'))
  showPermission()
}
document.querySelectorAll('#theme button').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.theme)))
$('keepVisible').onclick = () => setKeepVisible($('keepVisible').getAttribute('aria-pressed') !== 'true')
$('autoSave').onclick = () => setAuto($('autoSave').getAttribute('aria-pressed') !== 'true')
// --- updates ---
const updateLabel = u => ({
  unconfigured: 'Updates are not set up for this copy', idle: 'Not checked yet', checking: 'Checking…', uptodate: 'You have the newest version (' + u.current + ')',
  available: 'Version ' + u.latest + ' is ready (you have ' + u.current + ')', downloading: 'Downloading… ' + Math.round((u.progress || 0) * 100) + '%',
  installing: 'Installing…', ready: 'Installed. Restarting…', error: u.error || 'Could not check'
}[u.status] || u.status)
function showUpdate(u) {
  $('updateStatus').textContent = updateLabel(u) + (u.status === 'available' && u.error ? ' · ' + u.error : '')
  const busy = ['checking', 'downloading', 'installing', 'ready'].includes(u.status)
  $('checkUpdate').disabled = busy; $('applyUpdate').hidden = u.status !== 'available'
  $('updateNotes').hidden = !(u.status === 'available' && u.notes); $('updateNotes').textContent = u.notes || ''
  $('settingsButton').classList.toggle('has-update', u.status === 'available')
  $('updateRow').hidden = u.status === 'unconfigured'
}
$('checkUpdate').onclick = async () => showUpdate(await api.invoke('update:check'))
$('applyUpdate').onclick = async () => showUpdate(await api.invoke('update:apply'))
api.invoke('update:state').then(showUpdate)
$('hideCutter').onclick = () => api.send('hide')
$('unequipButton').onclick = () => api.send('hide')
$('openPermissionSettings').onclick = async () => { permissionStep = 'waiting'; renderBanner(); await api.invoke('permission:request'); watchPermission() }
$('minimizeWindow').onclick = () => api.send('min')
$('closeWindow').onclick = () => api.send('quit')
$('clearHistory').onclick = async () => { await api.invoke('history:clear'); renderHistory() }
window.addEventListener('focus', () => { if (!$('settingsView').hidden) showPermission() })
window.addEventListener('keydown', e => { if (e.key === 'Escape' && cutterOn && $('designer').hidden) api.send('hide') })

api.listen((type, data) => {
  if (type === 'adjust') { putSize(data.size); angle = data.angle; adjust(false) }
  if (type === 'busy') $('window').classList.toggle('busy', data)
  if (type === 'cutter') showCutterState(data)
  if (type === 'saved') { status('Saved ' + data.name); renderHistory() }
  if (type === 'error') status(data, true)
  if (type === 'update:state') showUpdate(data)
  if (type === 'permission-needed') { permissionStep = 'idle'; permission = 'denied'; renderBanner(); status('Allow screen capture first (bar at the top)', true) }
})

if (api.platform !== 'darwin') { $('openPermissionSettings').hidden = true; $('macPermissionHelp').hidden = true }
$('shortcutLabel').textContent = api.shortcut
setTheme(localStorage.getItem('theme') || 'dark')
setAuto(localStorage.getItem('auto') === 'true')
initKeepVisible()
showCutterState(false)
checkPermission()
adjust(false)
renderGallery()
renderFavorites()
renderHistory()
$('selectedName').textContent = current().name
api.send('initial', payload(current()))
api.send('adjust', {size: sizeNow(), angle})
