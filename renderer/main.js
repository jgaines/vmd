(() => {
  const { vmd } = window;
  const hist = window.createHistory();
  const zoom = window.createZoom(1);
  let initialContent = true;

  hist.subscribe(() => {
    vmd.setHistoryStatus({
      canGoBack: hist.canGoBack(),
      canGoForward: hist.canGoForward(),
    });
  });

  function isMarkdownPath(filePath) {
    return [
      '.markdown',
      '.mdown',
      '.mkdn',
      '.md',
      '.mkd',
      '.mdwn',
      '.mdtxt',
      '.mdtext',
    ].some(extension => filePath.toLowerCase().endsWith(extension));
  }

  function getImageDataUrl(imageUrl, callback) {
    const img = new window.Image();

    img.onload = function handleImgLoaded() {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      canvas.getContext('2d').drawImage(img, 0, 0);
      callback(canvas.toDataURL('image/png'));
    };

    img.src = imageUrl;
  }

  function copyImage(imageInfo) {
    if (!imageInfo) {
      return;
    }

    if (imageInfo.type === 'external') {
      getImageDataUrl(imageInfo.href, dataUrl => vmd.copyImage({ dataUrl }));
      return;
    }

    if (imageInfo.type === 'file') {
      vmd.copyImage({ path: imageInfo.path });
    }
  }

  function scrollToHash(hash) {
    if (!hash) {
      document.body.scrollIntoView(true);
      return;
    }

    const hashName = hash.slice(1);
    const el = document.getElementById(hashName) || document.querySelector(`a[name="${hashName}"]`);

    if (el) {
      el.scrollIntoView(true);
    }
  }

  function navigateTo(item) {
    if (item === null) {
      return;
    }

    const currentFilePath = document.body.getAttribute('data-filepath');
    const isSameFile = !item.filePath || currentFilePath === item.filePath;

    if (isSameFile) {
      scrollToHash(item.hash);
      return;
    }

    if (item.filePath) {
      vmd.setFilePath(item.filePath);
    }
  }

  function findClosestNode(nodeName, el) {
    let closestNode = el;
    for (; closestNode && closestNode !== document; closestNode = closestNode.parentNode) {
      if (closestNode.nodeName === nodeName) {
        return closestNode;
      }
    }

    return null;
  }

  function getLinkType(el) {
    if (!el) {
      return null;
    }

    const href = el.getAttribute('href') || el.getAttribute('src');
    if (!href) {
      return null;
    }

    return vmd.resolveLink({
      filePath: document.body.getAttribute('data-filepath'),
      href,
    });
  }

  function handleLink(ev) {
    if (ev.target === document.querySelector('.welcome-page')) {
      vmd.openFileDialog();
      return;
    }

    const link = getLinkType(findClosestNode('A', ev.target));
    if (!link) {
      return;
    }

    if (link.type === 'external') {
      vmd.openExternal(link.href);
      return;
    }

    if (link.type === 'hash') {
      navigateTo(hist.push({ filePath: link.path, hash: link.hash }));
      return;
    }

    if (link.type === 'directory' || link.type === 'file') {
      vmd.openPath(link.path);
      return;
    }

    if (link.type === 'markdown-file') {
      if (ev.shiftKey) {
        vmd.openFile(link.path);
        return;
      }

      navigateTo(hist.push({ filePath: link.path }));
    }
  }

  function updateSelection() {
    const selection = window.getSelection();
    const text = selection && selection.toString();

    if (text) {
      vmd.setSelection(text);
      return;
    }

    vmd.clearSelection();
  }

  function findInPage() {
    const term = window.prompt('Find in page');
    if (term) {
      window.find(term);
    }
  }

  vmd.on('print', () => window.print());
  vmd.on('find', findInPage);
  vmd.on('zoom-in', () => zoom.zoomIn());
  vmd.on('zoom-out', () => zoom.zoomOut());
  vmd.on('zoom-reset', () => zoom.reset());
  vmd.on('history-back', () => navigateTo(hist.back()));
  vmd.on('history-forward', () => navigateTo(hist.forward()));
  vmd.on('context-action', action => {
    if (action.type === 'navigate-hash') {
      navigateTo(hist.push({ filePath: action.path, hash: action.hash }));
    } else if (action.type === 'navigate-file') {
      navigateTo(hist.push({ filePath: action.path }));
    } else if (action.type === 'open-file') {
      vmd.openFile(action.path);
    } else if (action.type === 'copy-image') {
      copyImage(action.image);
    }
  });

  vmd.on('md', data => {
    const { body } = document;
    const pageContent = document.querySelector('.page-content');

    if (initialContent) {
      zoom.init(data.zoom);
      initialContent = false;
    }

    document.getElementById('main-style').textContent = data.mainStyle || '';
    document.getElementById('highlight-style').textContent = data.highlightStyle || '';
    document.getElementById('extra-style').textContent = data.extraStyle || '';

    if (data.filePath) {
      body.setAttribute('data-filepath', data.filePath);
      if (hist.current() === null) {
        hist.push({ filePath: data.filePath });
      }
    } else {
      body.removeAttribute('data-filepath');
      hist.push({ hash: '' });
    }

    document.querySelector('base').href = data.baseUrl || window.location.href;
    pageContent.innerHTML = `<div class="markdown-body">${data.contents}</div>`;
  });

  window.addEventListener('click', ev => {
    ev.preventDefault();
    handleLink(ev);
  });

  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      vmd.closeWindow();
    }
  });

  window.addEventListener('mouseup', updateSelection);
  window.addEventListener('keyup', updateSelection);

  document.addEventListener('drop', ev => {
    ev.preventDefault();
    ev.stopPropagation();

    const file = ev.dataTransfer.files.length && ev.dataTransfer.files[0];
    const filePath = file && vmd.getPathForFile(file);

    if (!filePath || !isMarkdownPath(filePath)) {
      return;
    }

    if (ev.shiftKey) {
      vmd.openFile(filePath);
      return;
    }

    vmd.setFilePath(filePath);
  });

  document.addEventListener('dragover', ev => {
    ev.preventDefault();
    ev.stopPropagation();
  });

  document.addEventListener('dragenter', ev => {
    ev.preventDefault();
    ev.stopPropagation();
  });

  document.addEventListener('dragleave', ev => {
    ev.preventDefault();
    ev.stopPropagation();
  });

  setInterval(updateSelection, 1000);

  window.addEventListener('contextmenu', ev => {
    ev.preventDefault();

    const selection = window.getSelection();
    const selectionText = selection && selection.toString();
    const el = document.elementFromPoint(ev.x, ev.y) || null;

    vmd.showContextMenu({
      x: ev.x,
      y: ev.y,
      selection: selectionText,
      link: getLinkType(findClosestNode('A', el)),
      img: getLinkType(findClosestNode('IMG', el)),
    });
  }, false);
})();
