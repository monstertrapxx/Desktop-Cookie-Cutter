import {collection, outline} from './shapes.js'
import {soften} from './soften.js'
import {preview} from './metal.js'
import * as designer from './designer.js'
import * as files from './cutterfile.js'
import * as org from './organize.js'

const $ = id => document.getElementById(id)
const api = window.desktop
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value))

// Your own cutters are stored as their outline (older versions stored an SVG path, `d`, which still loads), each with a `key`
// that travels with it in .cutter files. Folders just list cutter ids. See organize.js for the rules.
const lib = {fixed: collection, custom: [], folders: []}
let needsSave = false
for (const c of read('custom', [])) {
  try {
    if (!c.key) needsSave = true
    lib.custom.push({id: c.id, key: c.key || files.makeKey(), name: c.name, category: 'Custom', points: soften(c.points || outline(c.d))})
  } catch {}
}
lib.folders = read('folders', []).filter(f => f && typeof f.id === 'string').map(f => ({id: f.id, name: files.cleanName(f.name, 'Folder'), ids: Array.isArray(f.ids) ? f.ids.filter(x => typeof x === 'string') : []}))
org.tidy(lib)
const saveLibrary = () => {
  try { write('custom', lib.custom.map(({id, key, name, points}) => ({id, key, name, points}))); write('folders', lib.folders); return true } catch { return false }
}
if (needsSave) saveLibrary()
// Run a change to the library; if it cannot be kept (storage full) put everything back as it was.
const snapshot = () => ({custom: lib.custom.map(c => ({...c})), folders: lib.folders.map(f => ({...f, ids: f.ids.slice()}))})
const restore = s => { lib.custom = s.custom; lib.folders = s.folders }
function commit(change) {
  const before = snapshot()
  try {
    const value = change()
    if (!saveLibrary()) throw Error('Not enough storage left to keep that')
    return {ok: true, value}
  } catch (e) { restore(before); status(e.message || 'That could not be saved', true); return {ok: false} }
}
let favorites = read('favorites', [])
let appWhere = '', category = 'All', view = 'cutters', selectedId = read('selected', 'heart'), cutterOn = false, openFolderId = null, pickedFolder = null, query = '', appVersion = '', appSource = '', lastUpdate = null
const thumbs = new Map()

const items = () => [...collection, ...lib.custom]
const current = () => items().find(x => x.id === selectedId) || items()[0]
// Each library picture has a few frames between the angled view and the straight-on view. The selected cutter, and the one under
// the mouse, tilt up to face you; the rest rest at an angle. Frames are drawn the first time they are needed.
const TILTS = [28, 23, 18, 14, 9, 5, 0]
const FACE = TILTS.length - 1
const frame = (item, k) => { const key = item.id + ':' + k; if (!thumbs.has(key)) thumbs.set(key, preview(item.points, 240, TILTS[k])); return thumbs.get(key) }
const thumb = item => frame(item, 0)
const wantFace = card => card._hover || (card.dataset.id === selectedId && !pickedFolder)
function tiltCard(card) {
  const target = wantFace(card) ? FACE : 0
  card._target = target
  if (card._timer || card._k === target) return
  card._timer = setInterval(() => {
    if (card._k === card._target) { clearInterval(card._timer); card._timer = 0; return }
    card._k += Math.sign(card._target - card._k)
    try { card._img.src = frame(card._item, card._k) } catch (e) { clearInterval(card._timer); card._timer = 0; status('Preview could not tilt: ' + (e.message || e), true) }
  }, 28)
}
// Pictures of the cutters are drawn only when their card is about to be seen, so a big library opens at once.
const seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); const c = e.target._card; if (c) e.target.src = frame(c._item, c._k) }
}, {root: null, rootMargin: '600px'}) : null
function lazyThumb(card, img) { card._img = img; img._card = card; if (!seen || thumbs.has(card._item.id + ':' + card._k)) { img.src = frame(card._item, card._k); return } seen.observe(img) }
const payload = item => ({name: item.name, points: item.points})

function status(text, error = false) {
  const el = $('status')
  el.textContent = text
  el.classList.toggle('error', error)
  el.classList.add('visible')
  clearTimeout(status.timer)
  status.timer = setTimeout(() => el.classList.remove('visible'), 2600)
}

// --- the gallery: cutters, folders, drag and drop, rename ----------------------------------------------------

let dragging = null                                   // {type: 'cutter' | 'folder', id} while a card is being dragged
function dropTarget(el, accept, onDrop) {
  el.addEventListener('dragover', e => { if (!dragging || !accept(dragging)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drop-over') })
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop-over') })
  el.addEventListener('drop', e => {
    if (!dragging || !accept(dragging)) return
    e.preventDefault(); e.stopPropagation(); el.classList.remove('drop-over')
    const d = dragging; dragging = null
    onDrop(d)
  })
}
function dragSource(el, type, id) {
  el.draggable = true
  el.addEventListener('dragstart', e => { dragging = {type, id}; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); el.classList.add('dragging') })
  el.addEventListener('dragend', () => { dragging = null; el.classList.remove('dragging'); document.querySelectorAll('.drop-over').forEach(x => x.classList.remove('drop-over')) })
}
const arrange = change => { if (commit(change).ok) { renderGallery(); renderFavorites() } }

function newCard(glyph, label, title, run, extra = '') {
  const card = document.createElement('div')
  card.className = 'shape-card new-card ' + extra
  card.innerHTML = '<span class="model-slot"><span aria-hidden="true"></span></span><span class="shape-name"></span>'
  card.querySelector('.model-slot span').textContent = glyph
  card.querySelector('.shape-name').textContent = label
  card.title = title
  card.addEventListener('click', run)
  return card
}

function cardButton(kind, text, title, run) {
  const b = document.createElement('button')
  b.className = 'card-btn ' + kind; b.textContent = text; b.title = title; b.setAttribute('aria-label', title)
  b.draggable = false
  b.addEventListener('click', e => { e.stopPropagation(); run(e) })
  b.addEventListener('dblclick', e => e.stopPropagation())
  return b
}

// Turn a card's name into a text box. Enter or clicking away keeps it, Esc cancels.
function editName(label, value, keep) {
  const input = document.createElement('input')
  input.className = 'name-edit'; input.value = value; input.maxLength = files.LIMITS.name; input.spellcheck = false
  label.replaceChildren(input)
  input.focus(); input.select()
  let done = false
  const finish = ok => { if (done) return; done = true; if (ok) keep(input.value); renderGallery() }
  input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false) })
  input.addEventListener('blur', () => finish(true))
  for (const t of ['click', 'dblclick', 'mousedown', 'dragstart']) input.addEventListener(t, e => e.stopPropagation())
}

function renameCutter(id) {
  const card = document.querySelector(`.shape-card[data-id="${CSS.escape(id)}"]`), item = lib.custom.find(c => c.id === id)
  if (!card || !item) return
  card.scrollIntoView({inline: 'nearest', block: 'nearest'})
  editName(card.querySelector('.shape-name'), item.name, text => {
    if (!commit(() => org.renameCutter(lib, id, text)).ok) return
    const now = lib.custom.find(c => c.id === id)
    if (id === selectedId && now) { $('selectedName').textContent = now.name; api.send('name', now.name) }
    renderFavorites()
  })
}
function renameFolder(id) {
  const card = document.querySelector(`.shape-card[data-folder="${CSS.escape(id)}"]`), folder = lib.folders.find(f => f.id === id)
  if (!folder) return
  if (!card) { const t = $('folderTitle'); editName(t, folder.name, text => { commit(() => org.renameFolder(lib, id, text)) }); return }
  card.scrollIntoView({inline: 'nearest', block: 'nearest'})
  editName(card.querySelector('.shape-name'), folder.name, text => { commit(() => org.renameFolder(lib, id, text)) })
}

function cutterCard(item) {
  const fav = favorites.includes(item.id), mine = item.category === 'Custom'
  const card = document.createElement('div')
  card.className = 'shape-card' + (item.id === selectedId && !pickedFolder ? ' selected' : '') + (cutterOn && item.id === selectedId ? ' equipped' : '')
  card.dataset.id = item.id
  card.innerHTML = '<span class="model-slot"><img alt="" draggable="false"></span><span class="shape-name"></span><button class="favorite-toggle"></button>'
  card._item = item
  card._k = item.id === selectedId ? FACE : 0
  lazyThumb(card, card.querySelector('img'))
  card.addEventListener('mouseenter', () => { card._hover = true; tiltCard(card) })
  card.addEventListener('mouseleave', () => { card._hover = false; tiltCard(card) })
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
  if (mine) {
    card.append(cardButton('rename', '✎', 'Rename', () => renameCutter(item.id)), cardButton('more', '⋯', 'More', e => { const r = e.currentTarget.getBoundingClientRect(); cutterMenu(item, r.left, r.bottom + 2) }))
    card.addEventListener('contextmenu', e => { e.preventDefault(); cutterMenu(item, e.clientX, e.clientY) })
    dragSource(card, 'cutter', item.id)
    dropTarget(card, d => d.type === 'cutter' && d.id !== item.id, d => arrange(() => org.place(lib, d.id, {folder: org.folderOf(lib, item.id)?.id ?? null, before: item.id})))
  }
  return card
}

const STOCK = {id: 'stock', name: 'Stock', builtin: true}
const folderById = id => id === STOCK.id ? STOCK : lib.folders.find(f => f.id === id)
function stockCard() {
  const card = document.createElement('div')
  card.className = 'shape-card folder-card'
  card.dataset.folder = STOCK.id
  card.innerHTML = '<span class="model-slot"><span class="folder-art"></span></span><span class="shape-name"></span><span class="folder-n"></span>'
  card.querySelector('.shape-name').textContent = STOCK.name
  card.querySelector('.folder-n').textContent = collection.length + ' items'
  card.title = 'Open this folder'
  card.classList.toggle('selected', pickedFolder === STOCK.id)
  card.addEventListener('click', () => pickFolder(STOCK.id))
  card.addEventListener('dblclick', () => openFolder(STOCK.id))
  return card
}

function folderCard(folder) {
  const cutters = org.inside(lib, folder)
  const card = document.createElement('div')
  card.className = 'shape-card folder-card'
  card.dataset.folder = folder.id
  card.innerHTML = '<span class="model-slot"><span class="folder-art"></span></span><span class="shape-name"></span><span class="folder-n"></span>'
  card.querySelector('.shape-name').textContent = folder.name
  card.querySelector('.folder-n').textContent = cutters.length === 1 ? '1 item' : cutters.length + ' items'
  card.title = 'Open this folder'
  card.classList.toggle('selected', pickedFolder === folder.id)
  card.addEventListener('click', () => pickFolder(folder.id))
  card.addEventListener('dblclick', () => openFolder(folder.id))
  card.append(cardButton('rename', '✎', 'Rename folder', () => renameFolder(folder.id)), cardButton('more', '⋯', 'More', e => { const r = e.currentTarget.getBoundingClientRect(); folderMenu(folder, r.left, r.bottom + 2) }))
  card.addEventListener('contextmenu', e => { e.preventDefault(); folderMenu(folder, e.clientX, e.clientY) })
  dragSource(card, 'folder', folder.id)
  dropTarget(card, d => d.type === 'cutter' || (d.type === 'folder' && d.id !== folder.id),
    d => arrange(() => d.type === 'cutter' ? org.place(lib, d.id, {folder: folder.id}) : org.placeFolder(lib, d.id, folder.id)))
  return card
}

// One click picks a folder (what Export then saves); double-click opens it.
function pickFolder(id) { pickedFolder = id; syncPick() }
function syncPick() {
  document.querySelectorAll('.shape-card').forEach(x => {
    x.classList.toggle('selected', x.dataset.folder ? x.dataset.folder === pickedFolder : Boolean(x.dataset.id) && x.dataset.id === selectedId && !pickedFolder)
    if (x._item) tiltCard(x)
  })
}
function openFolder(id) {
  openFolderId = id; pickedFolder = null
  renderGallery()
  $('galleryViewport').scrollLeft = 0
}
function closeFolder() { openFolderId = null; pickedFolder = null; renderGallery() }

function newFolder(withCutter = null) {
  if (query) { query = ''; $('search').value = '' }
  const r = commit(() => { const f = org.addFolder(lib); if (withCutter) org.place(lib, withCutter, {folder: f.id}); return f })
  if (!r.ok) return
  if (withCutter) { renderGallery(); renderFavorites(); status('Moved into "' + r.value.name + '"'); return }
  renderGallery()
  renameFolder(r.value.id)
}

function renderGallery() {
  const searching = query.trim().length > 0
  const open = !searching && openFolderId ? folderById(openFolderId) : null
  if (openFolderId && !folderById(openFolderId)) openFolderId = null
  $('folderBar').hidden = !open
  $('categories').hidden = Boolean(open)
  $('newFolderButton').hidden = Boolean(open)
  $('folderRename').hidden = !open || Boolean(open.builtin)
  if (open) $('folderTitle').textContent = open.name
  const viewport = $('galleryViewport'), keep = viewport.scrollLeft, track = $('galleryTrack')
  track.replaceChildren()
  const mineHere = !searching && ((open && !open.builtin) || (!open && (category === 'All' || category === 'Custom')))
  if (mineHere) track.append(newCard('＋', 'New cutter', 'Create a cutter from an image', () => $('importFile').click()))
  if (!open && !searching && category === 'All') track.append(stockCard())
  if (!open && mineHere) for (const f of lib.folders) track.append(folderCard(f))
  let list
  if (searching) { const q = query.trim().toLowerCase(); list = items().filter(c => (c.name || '').toLowerCase().includes(q)) }
  else if (open) list = open.builtin ? collection : org.inside(lib, open)
  else list = org.loose(lib)
  for (const item of list) track.append(cutterCard(item))
  if (!list.length && (open || searching)) { const hint = document.createElement('div'); hint.className = 'empty-state'; hint.textContent = searching ? 'No matches.' : 'This folder is empty. Drag cutters here.'; track.append(hint) }
  $('shapeCount').textContent = searching || open ? list.length : category === 'Custom' ? lib.custom.length : items().length
  viewport.scrollLeft = keep
}

// --- right-click menu ---------------------------------------------------------------------------------------
function closeMenu() { document.getElementById('ctxMenu')?.remove(); window.removeEventListener('pointerdown', menuAway, true) }
function menuAway(e) { if (!e.target.closest?.('#ctxMenu')) closeMenu() }
function openMenu(x, y, entries) {
  closeMenu()
  const menu = document.createElement('div')
  menu.id = 'ctxMenu'; menu.className = 'ctx-menu'
  for (const e of entries) {
    if (e === '-') { menu.append(document.createElement('hr')); continue }
    const b = document.createElement('button')
    b.textContent = e.label; if (e.danger) b.className = 'danger'
    b.addEventListener('click', () => { closeMenu(); e.run() })
    menu.append(b)
  }
  document.body.append(menu)
  menu.style.maxHeight = (innerHeight - 12) + 'px'
  menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px'
  setTimeout(() => window.addEventListener('pointerdown', menuAway, true), 0)
}
function cutterMenu(item, x, y) {
  const here = org.folderOf(lib, item.id)
  const entries = [
    {label: 'Rename', run: () => renameCutter(item.id)},
    {label: 'Export as a .cutter file…', run: () => share(item.name, [item], [])},
    '-'
  ]
  for (const f of lib.folders) if (f !== here) entries.push({label: 'Move to “' + f.name + '”', run: () => arrange(() => org.place(lib, item.id, {folder: f.id}))})
  entries.push({label: 'Move to a new folder', run: () => newFolder(item.id)})
  if (here) entries.push({label: 'Take out of “' + here.name + '”', run: () => arrange(() => org.place(lib, item.id, {folder: null}))})
  entries.push({label: favorites.includes(item.id) ? 'Remove from favorites' : 'Add to favorites', run: () => toggleFavorite(item.id)}, '-', {label: 'Delete', danger: true, run: () => removeCustom(item.id)})
  openMenu(x, y, entries)
}
function folderMenu(folder, x, y) {
  openMenu(x, y, [
    {label: 'Open', run: () => openFolder(folder.id)},
    {label: 'Rename', run: () => renameFolder(folder.id)},
    {label: 'Export folder as a .cutter file…', run: () => shareFolder(folder)},
    '-',
    {label: 'Delete folder', danger: true, run: () => removeFolderAsk(folder)}
  ])
}
function removeFolderAsk(folder) {
  const n = folder.ids.length
  if (!confirm(`Delete the folder "${folder.name}"?` + (n ? ` The ${n} cutter${n === 1 ? '' : 's'} inside stay in your list.` : ''))) return
  if (openFolderId === folder.id) openFolderId = null
  arrange(() => org.removeFolder(lib, folder.id))
}

// --- sharing .cutter files ----------------------------------------------------------------------------------
async function share(name, cutters, folders) {
  if (!cutters.length && !folders.some(f => f.cutters.length)) { status('Nothing to export', true); return }
  try {
    const text = files.stringify(files.build({name, cutters, folders, app: appVersion}))
    const r = await api.invoke('cutter:save', {name, text})
    if (r?.ok) status('Saved ' + r.name)
    else if (r?.error) status(r.error, true)
  } catch (e) { status('Could not save that file', true) }
}
const shareFolder = folder => share(folder.name, [], [{name: folder.name, cutters: org.inside(lib, folder)}])
const shareAll = () => share('My cutters', org.loose(lib), lib.folders.map(f => ({name: f.name, cutters: org.inside(lib, f)})))

function importText(text, label) {
  let parsed
  try { parsed = files.parse(text) } catch (e) { return {error: label + ': ' + e.message} }
  const before = snapshot()
  try {
    const r = org.merge(lib, parsed, c => ({key: c.key, name: c.name, category: 'Custom', points: soften(c.points)}))
    if (!saveLibrary()) throw Error('storage')
    return {...r, skipped: parsed.skipped}
  } catch (e) { restore(before); return {error: label + ': ' + (e.message === 'storage' ? 'Not enough storage left for that pack' : 'That file could not be read')} }
}
function importMany(list) {
  if (!list?.length) return
  const sum = {added: 0, had: 0, folders: 0, skipped: 0}, errors = []
  for (const f of list) {
    if (f.error) { errors.push(f.name + ': ' + f.error); continue }
    const r = importText(f.text, f.name)
    if (r.error) errors.push(r.error); else for (const k of Object.keys(sum)) sum[k] += r[k] || 0
  }
  if (sum.added) {
    openFolderId = null; category = 'Custom'
    document.querySelectorAll('.category').forEach(b => b.classList.toggle('active', b.dataset.category === category))
    setView('cutters'); renderGallery(); renderFavorites()
  }
  const bits = []
  if (sum.added) bits.push(`Added ${sum.added} cutter${sum.added === 1 ? '' : 's'}` + (sum.folders ? ` and ${sum.folders} folder${sum.folders === 1 ? '' : 's'}` : ''))
  else if (sum.had) bits.push('All cutters in that file already exist')
  if (sum.added && sum.had) bits.push(`${sum.had} already present`)
  if (sum.skipped) bits.push(`${sum.skipped} could not be read`)
  if (errors.length) bits.push(errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} more)` : ''))
  status(bits.join('. ') || 'Nothing to add', Boolean(errors.length) && !sum.added)
}
async function openCutterFiles() { importMany(await api.invoke('cutter:open')) }

function select(id) {
  selectedId = id
  write('selected', id)
  const item = current()
  $('selectedName').textContent = item.name
  pickedFolder = null
  syncPick()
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
    empty.textContent = 'No captures.'
    box.append(empty)
    return
  }
  for (const item of list) {
    const card = document.createElement('div')
    card.className = 'recent-card'
    const img = document.createElement('img'); img.src = item.thumbnail; img.alt = ''; img.loading = 'lazy'
    const info = document.createElement('div'); info.className = 'recent-info'
    info.innerHTML = '<span class="name"></span><small></small>'
    info.querySelector('.name').textContent = item.name
    info.querySelector('small').textContent = when(item.created)
    const actions = document.createElement('div'); actions.className = 'recent-actions'
    const save = document.createElement('button'); save.className = 'text-button'; save.textContent = 'Save PNG'
    save.onclick = async () => { if (await api.invoke('history:export', item.id)) status('Saved') }
    const del = document.createElement('button'); del.className = 'text-button'; del.textContent = 'Delete'
    del.onclick = async () => { await api.invoke('history:delete', item.id); renderHistory() }
    actions.append(save, del)
    card.append(img, info, actions)
    box.append(card)
  }
}

function renderFavorites() {
  const box = $('favoritesList')
  box.replaceChildren()
  const list = items().filter(x => favorites.includes(x.id))
  if (!list.length) {
    const empty = document.createElement('div')
    empty.className = 'empty-state'
    empty.textContent = 'No favorites. Select the star on a cutter to add it.'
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
  const item = lib.custom.find(c => c.id === id)
  if (!item || !confirm(`Delete "${item.name}"?`)) return
  if (!commit(() => org.removeCutter(lib, id)).ok) return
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
        const item = {id: org.makeId(), key: files.makeKey(), name: org.unique(items().map(i => i.name), files.cleanName(name)), category: 'Custom', points}
        const into = openFolderId && lib.folders.some(f => f.id === openFolderId) ? openFolderId : null
        if (!commit(() => { lib.custom.push(item); if (into) org.place(lib, item.id, {folder: into}) }).ok) return
        designer.close()
        if (!into) {
          category = 'Custom'
          document.querySelectorAll('.category').forEach(b => b.classList.toggle('active', b.dataset.category === category))
        }
        setView('cutters'); renderGallery(); equip(item)
        $('galleryViewport').scrollLeft = 1e6
        status('Added ' + item.name)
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
  if (api.platform !== 'darwin') { $('permissionStatus').textContent = 'Not required on Windows'; return }
  const labels = {granted: 'Allowed', denied: 'Not allowed', restricted: 'Restricted', 'not-determined': 'Not requested'}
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
  $('bannerReset').hidden = permissionStep === 'restart'
  $('bannerReset').onclick = async () => { permissionStep = 'waiting'; renderBanner(); await api.invoke('permission:reset'); watchPermission() }
  banner.classList.toggle('ok', permissionStep === 'restart')
  if (permissionStep === 'restart') {
    text.textContent = 'Permission granted. Restart the app to apply it.'
    button.textContent = 'Restart now'; button.onclick = () => api.send('relaunch')
  } else if (permissionStep === 'waiting') {
    text.textContent = `Enable ${who} in the Screen Recording list. If it is not listed, select + and add the app (use Show app in Finder).`
    button.textContent = 'Open settings again'; button.onclick = () => api.invoke('permission:request')
  } else {
    text.textContent = 'Screen recording permission is required to capture the screen. No data is recorded or sent.'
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

// While a capture is taken the cutter stays on screen where it is (the app hides it from the screenshot itself), so there is nothing to set.
async function initCapture() {
  const info = await api.invoke('capture:info')
  if (info?.canHide) api.send('keep-visible', true)
}
async function showSaveDir() { $('saveDirPath').textContent = await api.invoke('savedir:get') }

// --- wiring -----------------------------------------------------------------------------------------------

document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)))
document.querySelectorAll('.category').forEach(b => b.addEventListener('click', () => {
  category = b.dataset.category; openFolderId = null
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
$('openCutterFile').onclick = openCutterFiles
// Export: the open folder, or else the selected cutter (only your own cutters and folders can be exported, not the Stock ones)
function exportSelected() {
  const folderOf = id => lib.folders.find(f => f.id === id)
  if (pickedFolder) {                              // a folder was clicked: export that folder
    const f = folderOf(pickedFolder)
    if (f) { shareFolder(f); return }
    status('The Stock folder cannot be exported', true); return
  }
  const open = openFolderId && folderOf(openFolderId)
  const cutter = lib.custom.find(c => c.id === selectedId)
  if (open) {                                       // inside a folder: the selected cutter if it is in here, otherwise the whole folder
    if (cutter && org.inside(lib, open).some(c => c.id === cutter.id)) share(cutter.name, [cutter], [])
    else shareFolder(open)
    return
  }
  if (cutter) { share(cutter.name, [cutter], []); return }
  status('Select one of your own cutters or folders to export it', true)
}
$('exportButton').onclick = exportSelected
// right-click on empty space in the gallery
$('galleryViewport').addEventListener('contextmenu', e => {
  if (e.target.closest('.shape-card')) return
  e.preventDefault()
  openMenu(e.clientX, e.clientY, [
    {label: 'New folder', run: () => newFolder()},
    {label: 'Import…', run: openCutterFiles},
    {label: 'Export all my cutters…', run: shareAll},
  ])
})
$('folderBack').onclick = closeFolder
$('newFolderButton').onclick = () => newFolder()
$('search').addEventListener('input', e => { query = e.target.value; renderGallery(); $('galleryViewport').scrollLeft = 0 })
$('search').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { query = ''; e.target.value = ''; renderGallery(); e.target.blur() } })
dropTarget($('folderBack'), d => d.type === 'cutter', d => arrange(() => org.place(lib, d.id, {folder: null})))
$('folderRename').onclick = () => renameFolder(openFolderId)
$('importFile').onchange = e => { startDesigner(e.target.files[0]); e.target.value = '' }
designer.init()
for (const t of ['dragenter', 'dragover']) window.addEventListener(t, e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('window').classList.add('drop-target') } })
window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('window').classList.remove('drop-target') })
window.addEventListener('drop', async e => {
  e.preventDefault(); $('window').classList.remove('drop-target')
  const dropped = [...(e.dataTransfer?.files || [])]
  if (!dropped.length) return
  const packs = dropped.filter(f => /\.cutter$/i.test(f.name))
  if (packs.length) importMany(await Promise.all(packs.slice(0, 20).map(async f => f.size > files.LIMITS.file ? {name: f.name, error: 'That file is too big'} : {name: f.name, text: await f.text()})))
  else startDesigner(dropped[0])
})
$('settingsButton').onclick = () => {
  $('settingsView').hidden = false
  for (const v of ['cutters', 'recent', 'favorites']) $(v + 'View').hidden = true
  document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'))
  showPermission()
}
document.querySelectorAll('#theme button').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.theme)))
$('chooseSaveDir').onclick = async () => { const dir = await api.invoke('savedir:choose'); if (dir) { $('saveDirPath').textContent = dir; status('Captures will be saved to ' + dir) } }
$('autoSave').onclick = () => setAuto($('autoSave').getAttribute('aria-pressed') !== 'true')
// --- updates ---
const updateLabel = u => ({
  unconfigured: 'Updates are not configured', idle: 'Not checked yet', checking: 'Checking…', uptodate: 'Up to date (' + u.current + ')',
  available: 'Version ' + u.latest + ' available (installed: ' + u.current + ')', downloading: 'Downloading… ' + Math.round((u.progress || 0) * 100) + '%',
  installing: 'Installing…', ready: 'Installed. Restarting…', error: u.error || 'Could not check'
}[u.status] || u.status)
function showUpdate(u) {
  lastUpdate = u
  $('updateStatus').title = appWhere ? 'Running from: ' + appWhere : ''
  $('updateStatus').textContent = (appVersion ? appVersion + (appSource ? ' (' + appSource + ')' : '') + ' · ' : '') + updateLabel(u) + (u.status === 'available' && u.error ? ' · ' + u.error : '')
  const busy = ['checking', 'downloading', 'installing', 'ready'].includes(u.status)
  $('checkUpdate').disabled = busy; $('applyUpdate').hidden = u.status !== 'available'
  $('updateNotes').hidden = !(u.status === 'available' && u.notes); $('updateNotes').textContent = u.notes || ''
  $('settingsButton').classList.toggle('has-update', u.status === 'available')
  $('updateRow').hidden = u.status === 'unconfigured'
}
$('checkUpdate').onclick = async () => showUpdate(await api.invoke('update:check'))
$('applyUpdate').onclick = async () => showUpdate(await api.invoke('update:apply'))
api.invoke('update:state').then(showUpdate)
$('unequipButton').onclick = () => api.send('hide')
$('openPermissionSettings').onclick = async () => {
  if (api.platform !== 'darwin') { api.invoke('permission:open'); return }
  permissionStep = 'waiting'; renderBanner(); await api.invoke('permission:request'); watchPermission()
}
$('minimizeWindow').onclick = () => api.send('min')
$('closeWindow').onclick = () => api.send('quit')
$('clearHistory').onclick = async () => { await api.invoke('history:clear'); renderHistory() }
window.addEventListener('focus', () => { if (!$('settingsView').hidden) showPermission() })
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('ctxMenu')) { closeMenu(); return }
  if (e.key === 'F2' && view === 'cutters' && $('designer').hidden) { const c = lib.custom.find(x => x.id === selectedId); if (c) renameCutter(c.id); return }
  if (e.key === 'Escape' && cutterOn && $('designer').hidden) api.send('hide')
})
api.invoke('about').then(a => { appVersion = a?.version || ''; appSource = (a?.source || '') + (a?.skipped ? '; ' + a.skipped : ''); appWhere = a?.where || ''; if (lastUpdate) showUpdate(lastUpdate) }).catch(() => {})

api.listen((type, data) => {
  if (type === 'files') importMany(data)
  if (type === 'adjust') { putSize(data.size); angle = data.angle; adjust(false) }
  if (type === 'busy') $('window').classList.toggle('busy', data)
  if (type === 'cutter') showCutterState(data)
  if (type === 'saved') { status('Saved ' + data.name); renderHistory() }
  if (type === 'error') status(data, true)
  if (type === 'update:state') showUpdate(data)
  if (type === 'permission-needed') { permissionStep = 'idle'; permission = 'denied'; renderBanner(); status('Screen recording permission is required (see the bar at the top)', true) }
})

if (api.platform !== 'darwin') $('openPermissionSettings').textContent = 'Open privacy settings'
$('shortcutLabel').textContent = api.shortcut
setTheme(localStorage.getItem('theme') || 'dark')
setAuto(localStorage.getItem('auto') === 'true')
initCapture(); showSaveDir()
showCutterState(false)
checkPermission()
adjust(false)
renderGallery()
renderFavorites()
renderHistory()
$('selectedName').textContent = current().name
api.send('initial', payload(current()))
api.send('adjust', {size: sizeNow(), angle})
api.send('library-ready')
