const path = require('path');
const fs = require('fs');
const { pathToFileURL, fileURLToPath } = require('url');
const {
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  nativeImage,
  shell,
} = require('electron');
const chokidar = require('chokidar');
const windowStateKeeper = require('electron-window-state');
const sharedState = require('../shared/shared-state');
const renderMarkdown = require('../renderer/render-markdown');
const sanitizeContent = require('./content');
const styles = require('./styles');

const defaultOptions = {
  width: 800,
  height: 600,
  x: undefined,
  y: undefined,
};

const markdownExtensions = new Set([
  '.markdown',
  '.mdown',
  '.mkdn',
  '.md',
  '.mkd',
  '.mdwn',
  '.mdtxt',
  '.mdtext',
]);

function isExistingPath(filePath) {
  if (typeof filePath !== 'string' || !filePath || !path.isAbsolute(filePath)) {
    return false;
  }

  try {
    return fs.statSync(filePath).isFile() || fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function isSafeExternalUrl(href) {
  if (typeof href !== 'string') {
    return false;
  }

  try {
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

function resolveLink({ filePath, href }) {
  if (typeof href !== 'string') {
    return null;
  }

  const basePath = typeof filePath === 'string' && path.isAbsolute(filePath)
    ? filePath
    : path.resolve();
  let parsed;

  try {
    parsed = new URL(href, pathToFileURL(basePath));
  } catch {
    return null;
  }

  if (parsed.protocol === 'file:') {
    let targetPath;
    try {
      targetPath = fileURLToPath(parsed);
    } catch {
      return null;
    }

    if (!isExistingPath(targetPath)) {
      return null;
    }

    if (parsed.hash && targetPath === filePath) {
      return { type: 'hash', path: targetPath, hash: parsed.hash };
    }

    const stat = fs.statSync(targetPath);
    if (stat.isDirectory()) {
      return { type: 'directory', path: targetPath };
    }

    if (markdownExtensions.has(path.extname(targetPath).toLowerCase())) {
      return { type: 'markdown-file', path: targetPath };
    }

    return { type: 'file', path: targetPath };
  }

  if (isSafeExternalUrl(href)) {
    return { type: 'external', href };
  }

  if (parsed.protocol === 'emoji:' || parsed.protocol === 'data:') {
    return { type: 'external', href };
  }

  return null;
}

module.exports = function createWindow(options) {
  let mainWindowState;
  let windowOptions;
  const preservestate = options.window.preservestate && options.window.preservestate !== 'false';
  const autoHideMenuBar = options.window.autohidemenubar && options.window.autohidemenubar !== 'false';

  if (preservestate) {
    mainWindowState = windowStateKeeper({
      file: 'vmd-window-state.json',
      defaultWidth: defaultOptions.width,
      defaultHeight: defaultOptions.height,
    });
    windowOptions = Object.assign({}, defaultOptions, mainWindowState, options);
  } else {
    windowOptions = Object.assign({}, defaultOptions, options);
  }

  let fromFile = typeof windowOptions.filePath !== 'undefined';
  const preloadPath = path.resolve(__dirname, 'client-api.js');
  let watcher;

  let win = new BrowserWindow({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      preload: preloadPath,
      sandbox: true,
      webviewTag: false,
    },
    icon: path.join(__dirname, '..', 'assets/app-icon/png/512.png'),
    width: windowOptions.width,
    height: windowOptions.height,
    x: windowOptions.x,
    y: windowOptions.y,
    autoHideMenuBar,
  });

  function updateTitle() {
    const prefix = windowOptions.title || (fromFile && path.basename(windowOptions.filePath));
    win.setTitle(prefix ? `${prefix} - vmd` : 'vmd');

    if (fromFile && process.platform === 'darwin') {
      win.setRepresentedFilename(path.resolve(windowOptions.filePath));
    }
  }

  function isThisWindowEvent(ev) {
    return ev && ev.sender === win.webContents;
  }

  function validMarkdownPath(filePath) {
    return isExistingPath(filePath)
      && fs.statSync(filePath).isFile()
      && markdownExtensions.has(path.extname(filePath).toLowerCase());
  }

  function onOpenFile(ev, filePath) {
    if (isThisWindowEvent(ev) && validMarkdownPath(filePath)) {
      createWindow(Object.assign({}, windowOptions, { filePath }));
    }
  }

  function onOpenFileDialog(ev) {
    if (isThisWindowEvent(ev)) {
      windowOptions.handlers.openFileDialog(win);
    }
  }

  function onSetFilePath(ev, filePath) {
    if (isThisWindowEvent(ev) && validMarkdownPath(filePath)) {
      sharedState.setFilePath(win.id, filePath);
    }
  }

  function onSetSelection(ev, selection) {
    if (isThisWindowEvent(ev) && typeof selection === 'string') {
      sharedState.setSelection(win.id, selection);
    }
  }

  function onClearSelection(ev) {
    if (isThisWindowEvent(ev)) {
      sharedState.clearSelection(win.id);
    }
  }

  function onSetHistoryStatus(ev, status) {
    if (isThisWindowEvent(ev) && status && typeof status === 'object') {
      sharedState.setHistoryStatus(win.id, {
        canGoBack: status.canGoBack === true,
        canGoForward: status.canGoForward === true,
      });
    }
  }

  function onCloseWindow(ev) {
    if (isThisWindowEvent(ev)) {
      win.close();
    }
  }

  function onOpenExternal(ev, href) {
    if (isThisWindowEvent(ev) && isSafeExternalUrl(href)) {
      shell.openExternal(href);
    }
  }

  function onOpenPath(ev, filePath) {
    if (isThisWindowEvent(ev) && isExistingPath(filePath)) {
      shell.openPath(filePath);
    }
  }

  function onCopyText(ev, value) {
    if (isThisWindowEvent(ev) && typeof value === 'string') {
      clipboard.writeText(value);
    }
  }

  function onCopyImage(ev, image) {
    if (!isThisWindowEvent(ev) || !image || typeof image !== 'object') {
      return;
    }

    let native;
    if (typeof image.dataUrl === 'string' && image.dataUrl.startsWith('data:image/')) {
      native = nativeImage.createFromDataURL(image.dataUrl);
    } else if (isExistingPath(image.path)) {
      native = nativeImage.createFromPath(image.path);
    }

    if (native && !native.isEmpty()) {
      clipboard.writeImage(native);
    }
  }

  function onResolveLink(ev, link) {
    if (!isThisWindowEvent(ev)) {
      return;
    }

    // eslint-disable-next-line no-param-reassign
    ev.returnValue = link && typeof link === 'object' ? resolveLink(link) : null;
  }

  function contextLink(link) {
    if (!link || typeof link !== 'object') {
      return null;
    }

    if (link.type === 'external' && isSafeExternalUrl(link.href)) {
      return { type: 'external', href: link.href };
    }

    if (['directory', 'file', 'markdown-file'].includes(link.type) && isExistingPath(link.path)) {
      return { type: link.type, path: link.path };
    }

    if (link.type === 'hash' && typeof link.hash === 'string' && isExistingPath(link.path)) {
      return { type: 'hash', path: link.path, hash: link.hash };
    }

    return null;
  }

  function onShowContextMenu(ev, model) {
    if (!isThisWindowEvent(ev) || !model || typeof model !== 'object') {
      return;
    }

    const link = contextLink(model.link);
    const image = contextLink(model.img);
    const template = [];

    if (link && ['directory', 'file'].includes(link.type)) {
      template.push({
        label: link.type === 'directory' ? 'Open folder' : 'Open file',
        click: () => shell.openPath(link.path),
      });
    }

    if (link && link.type === 'markdown-file') {
      template.push(
        {
          label: 'Open file',
          click: () => ev.sender.send('context-action', { type: 'navigate-file', path: link.path }),
        },
        {
          label: 'Open file in new window',
          click: () => ev.sender.send('context-action', { type: 'open-file', path: link.path }),
        },
      );
    }

    if (image && image.type === 'file') {
      template.push({ label: 'Open image', click: () => shell.openPath(image.path) });
    }

    if (link && link.type === 'hash') {
      template.push({
        label: 'Scroll to anchor',
        click: () => ev.sender.send('context-action', {
          type: 'navigate-hash',
          path: link.path,
          hash: link.hash,
        }),
      });
    }

    if (link && link.type === 'external') {
      template.push({ label: 'Open link', click: () => shell.openExternal(link.href) });
    }

    if (template.length) {
      template.push({ type: 'separator' });
    }

    if (typeof model.selection === 'string' && model.selection) {
      template.push({ label: 'Copy', role: 'copy' });
    }

    if (link && link.type === 'external') {
      template.push({ label: 'Copy link address', click: () => clipboard.writeText(link.href) });
    }

    if (image && image.type === 'external') {
      template.push({ label: 'Copy image address', click: () => clipboard.writeText(image.href) });
    }

    if (link && link.path) {
      template.push({ label: 'Copy path', click: () => clipboard.writeText(link.path) });
    }

    if (image && image.path) {
      template.push({ label: 'Copy image path', click: () => clipboard.writeText(image.path) });
    }

    if (image) {
      template.push({
        label: 'Copy image',
        click: () => ev.sender.send('context-action', { type: 'copy-image', image }),
      });
    }

    template.push(
      { label: 'Select All', role: 'selectAll' },
      { type: 'separator' },
      {
        label: 'Inspect Element',
        click: () => win.webContents.inspectElement(
          Number.isInteger(model.x) ? model.x : 0,
          Number.isInteger(model.y) ? model.y : 0,
        ),
      },
    );

    Menu.buildFromTemplate(template).popup({ window: win });
  }

  function onClose() {
    if (watcher) {
      watcher.close();
    }

    ipcMain.removeListener('open-file', onOpenFile);
    ipcMain.removeListener('open-file-dialog', onOpenFileDialog);
    ipcMain.removeListener('set-file-path', onSetFilePath);
    ipcMain.removeListener('set-selection', onSetSelection);
    ipcMain.removeListener('clear-selection', onClearSelection);
    ipcMain.removeListener('set-history-status', onSetHistoryStatus);
    ipcMain.removeListener('close-window', onCloseWindow);
    ipcMain.removeListener('open-external', onOpenExternal);
    ipcMain.removeListener('open-path', onOpenPath);
    ipcMain.removeListener('copy-text', onCopyText);
    ipcMain.removeListener('copy-image', onCopyImage);
    ipcMain.removeListener('resolve-link', onResolveLink);
    ipcMain.removeListener('show-context-menu', onShowContextMenu);
  }

  function getRenderedStyles() {
    return {
      mainStyle: windowOptions.mainStylesheet
        ? styles.getStylesheet(windowOptions.mainStylesheet)
        : styles.getStylesheet(require.resolve('github-markdown-css')),
      extraStyle: windowOptions.extraStylesheet
        ? styles.getStylesheet(windowOptions.extraStylesheet)
        : '',
      highlightStyle: windowOptions.highlightStylesheet
        ? styles.getStylesheet(windowOptions.highlightStylesheet)
        : `${styles.getHighlightTheme('default')}\n${styles.getHighlightTheme(windowOptions.highlightTheme)}`,
    };
  }

  function sendMarkdown() {
    if (!win) {
      return;
    }

    const contents = fromFile
      ? fs.readFileSync(windowOptions.filePath, { encoding: 'utf8' })
      : windowOptions.contents;
    const isHTML = windowOptions.filePath && /\.html?$/.test(windowOptions.filePath);
    const resolved = fromFile ? path.dirname(windowOptions.filePath) : process.cwd();
    const baseUrl = pathToFileURL(`${path.resolve(resolved)}${path.sep}`).toString();

    const send = (err, rendered) => {
      if (err) {
        console.error(err);
        return;
      }

      win.webContents.send('md', Object.assign({}, getRenderedStyles(), {
        filePath: windowOptions.filePath,
        isHTML,
        baseUrl,
        contents: sanitizeContent(rendered),
        zoom: options.zoom,
      }));
    };

    if (isHTML) {
      send(null, contents);
      return;
    }

    renderMarkdown(contents, global.conf, send);
  }

  function changeFile(filePath) {
    if (watcher) {
      watcher.unwatch(windowOptions.filePath);
      watcher.add(filePath);
    }

    windowOptions.filePath = filePath;
    fromFile = true;
    updateTitle();
    sendMarkdown();
  }

  updateTitle();
  const rendererUrl = pathToFileURL(path.join(__dirname, '..', 'renderer', 'vmd.html')).toString();
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) {
      event.preventDefault();
    }
  });
  win.webContents.session.setPermissionCheckHandler(() => false);
  win.webContents.session.setPermissionRequestHandler((contents, permission, callback) => {
    callback(false);
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'vmd.html'));
  win.on('close', onClose);
  win.webContents.on('did-finish-load', sendMarkdown);

  win.on('closed', () => {
    win = null;
  });

  win.on('focus', () => {
    if (win) {
      sharedState.setFocusedWindow(win.id);
    }
  });

  if (win.isFocused()) {
    sharedState.setFocusedWindow(win.id);
  }

  if (preservestate) {
    mainWindowState.manage(win);
  }

  if (windowOptions.devTools) {
    win.webContents.openDevTools();
  }

  if (fromFile) {
    watcher = chokidar.watch(windowOptions.filePath, { usePolling: true });
    watcher.on('change', sendMarkdown);
  }

  ipcMain.on('open-file', onOpenFile);
  ipcMain.on('open-file-dialog', onOpenFileDialog);
  ipcMain.on('set-file-path', onSetFilePath);
  ipcMain.on('set-selection', onSetSelection);
  ipcMain.on('clear-selection', onClearSelection);
  ipcMain.on('set-history-status', onSetHistoryStatus);
  ipcMain.on('close-window', onCloseWindow);
  ipcMain.on('open-external', onOpenExternal);
  ipcMain.on('open-path', onOpenPath);
  ipcMain.on('copy-text', onCopyText);
  ipcMain.on('copy-image', onCopyImage);
  ipcMain.on('resolve-link', onResolveLink);
  ipcMain.on('show-context-menu', onShowContextMenu);

  sharedState.subscribe(() => {
    if (!win) {
      return;
    }

    const state = sharedState.getWindowState(win.id);
    if (state && state.filePath && state.filePath !== windowOptions.filePath) {
      changeFile(state.filePath);
    }
  });

  return { win, changeFile };
};
