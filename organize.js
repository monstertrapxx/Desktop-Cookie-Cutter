// How the user's own cutters are arranged: a flat list of cutters, plus folders that hold some of them.
// Pure functions on `lib = {fixed: [{id, name}], custom: [{id, key, name, points}], folders: [{id, name, ids: []}]}`
// so the arrangement rules can be tested without a window. A cutter is either loose or in exactly one folder.
const LIMIT = 28
const rand = () => Math.random().toString(36).slice(2, 8)
export const makeId = () => 'custom-' + Date.now().toString(36) + rand()
export const makeFolderId = () => 'f_' + Date.now().toString(36) + rand()

export const folderOf = (lib, id) => lib.folders.find(f => f.ids.includes(id))
export const loose = lib => lib.custom.filter(c => !folderOf(lib, c.id))
export const inside = (lib, folder) => folder.ids.map(id => lib.custom.find(c => c.id === id)).filter(Boolean)

// `want` made unique among `names` (case does not matter): "Heart", "Heart 2", "Heart 3" …
export function unique(names, want, selfName = '') {
  const taken = new Set(names.filter(n => n.toLowerCase() !== String(selfName).toLowerCase()).map(n => n.toLowerCase()))
  let name = want.slice(0, LIMIT), n = 2
  while (taken.has(name.toLowerCase())) { const tail = ' ' + n++; name = want.slice(0, LIMIT - tail.length).trim() + tail }
  return name
}
const cutterNames = lib => [...lib.fixed, ...lib.custom].map(c => c.name)

export function renameCutter(lib, id, want) {
  const c = lib.custom.find(x => x.id === id)
  if (!c) return null
  const text = String(want ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMIT)
  if (!text) return c.name
  c.name = unique(cutterNames(lib), text, c.name)
  return c.name
}
export function renameFolder(lib, id, want) {
  const f = lib.folders.find(x => x.id === id)
  if (!f) return null
  const text = String(want ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMIT)
  if (!text) return f.name
  f.name = unique(lib.folders.map(x => x.name), text, f.name)
  return f.name
}
export function addFolder(lib, want = 'New folder') {
  const f = {id: makeFolderId(), name: unique(lib.folders.map(x => x.name), want), ids: []}
  lib.folders.push(f)
  return f
}
// Folders go; the cutters in them stay (they become loose).
export const removeFolder = (lib, id) => { lib.folders = lib.folders.filter(f => f.id !== id) }
export function removeCutter(lib, id) {
  lib.custom = lib.custom.filter(c => c.id !== id)
  for (const f of lib.folders) f.ids = f.ids.filter(x => x !== id)
}

// Put cutter `id` in `folder` (a folder id) or loose (null), just before cutter `before` when given, else at the end.
export function place(lib, id, {folder = null, before = null} = {}) {
  const at = lib.custom.findIndex(c => c.id === id)
  if (at < 0 || before === id) return false
  const target = folder ? lib.folders.find(f => f.id === folder) : null
  if (folder && !target) return false
  for (const f of lib.folders) f.ids = f.ids.filter(x => x !== id)
  if (target) {
    const i = before ? target.ids.indexOf(before) : -1
    i < 0 ? target.ids.push(id) : target.ids.splice(i, 0, id)
  } else {
    const [c] = lib.custom.splice(at, 1)
    const i = before ? lib.custom.findIndex(x => x.id === before) : -1
    i < 0 ? lib.custom.push(c) : lib.custom.splice(i, 0, c)
  }
  return true
}
// Moves folder `id` to sit just before folder `before` (or to the end).
export function placeFolder(lib, id, before = null) {
  const at = lib.folders.findIndex(f => f.id === id)
  if (at < 0 || before === id) return false
  const [f] = lib.folders.splice(at, 1)
  const i = before ? lib.folders.findIndex(x => x.id === before) : -1
  i < 0 ? lib.folders.push(f) : lib.folders.splice(i, 0, f)
  return true
}

// After loading: a folder can only list cutters that exist, and a cutter lives in one folder at most.
export function tidy(lib) {
  const seen = new Set(), have = new Set(lib.custom.map(c => c.id))
  for (const f of lib.folders) f.ids = f.ids.filter(id => have.has(id) && !seen.has(id) && seen.add(id))
}

// Adds what a .cutter file holds (see cutterfile.js parse()). A cutter whose key is already here is skipped, so the same pack
// can be imported twice. A folder with the same name as one you have is filled up instead of doubled.
// `make({key, name, points})` turns a read cutter into a stored one (the caller smooths its outline); returns a summary.
export function merge(lib, parsed, make) {
  const keys = new Set(lib.custom.map(c => c.key))
  let added = 0, had = 0, madeFolders = 0
  const add = c => {
    if (keys.has(c.key)) { had++; return null }
    keys.add(c.key)
    const item = make({...c, name: unique(cutterNames(lib), c.name)})
    item.id = makeId()
    lib.custom.push(item)
    added++
    return item
  }
  for (const c of parsed.cutters) add(c)
  for (const pf of parsed.folders) {
    if (!pf.cutters.length) continue
    let f = lib.folders.find(x => x.name.toLowerCase() === pf.name.toLowerCase())
    if (!f) { f = addFolder(lib, pf.name); madeFolders++ }
    for (const c of pf.cutters) { const item = add(c); if (item) f.ids.push(item.id) }
  }
  return {added, had, folders: madeFolders}
}
