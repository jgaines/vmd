const {
  contextBridge,
  ipcRenderer,
  webUtils,
} = require('electron');

function listen(channel, listener) {
  ipcRenderer.on(channel, (event, ...args) => listener(...args));
}

contextBridge.exposeInMainWorld('vmd', {
  clearSelection() {
    ipcRenderer.send('clear-selection');
  },

  closeWindow() {
    ipcRenderer.send('close-window');
  },

  copyImage(image) {
    ipcRenderer.send('copy-image', image);
  },

  copyText(value) {
    ipcRenderer.send('copy-text', value);
  },

  getPathForFile(file) {
    return webUtils.getPathForFile(file);
  },

  on(channel, listener) {
    listen(channel, listener);
  },

  openExternal(href) {
    ipcRenderer.send('open-external', href);
  },

  openFile(filePath) {
    ipcRenderer.send('open-file', filePath);
  },

  openFileDialog() {
    ipcRenderer.send('open-file-dialog');
  },

  openPath(filePath) {
    ipcRenderer.send('open-path', filePath);
  },

  resolveLink(link) {
    return ipcRenderer.sendSync('resolve-link', link);
  },

  setFilePath(filePath) {
    ipcRenderer.send('set-file-path', filePath);
  },

  setHistoryStatus(status) {
    ipcRenderer.send('set-history-status', status);
  },

  setSelection(selection) {
    ipcRenderer.send('set-selection', selection);
  },

  showContextMenu(model) {
    ipcRenderer.send('show-context-menu', model);
  },
});
