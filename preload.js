const {contextBridge, ipcRenderer} = require('electron')
const mac = process.platform === 'darwin'
contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  shortcut: mac ? '⌘ ⇧ 7' : 'Ctrl + Shift + 7',
  send: (type, data) => ipcRenderer.send('action', type, data),
  invoke: (type, data) => ipcRenderer.invoke('invoke', type, data),
  listen: fn => ipcRenderer.on('update', (_, type, data) => fn(type, data))
})
