package com.reka.modesl

const val VIDEO_MINI_PLAYER_JS = """
(() => {
  if (window.__modeslMiniPlayerInstalled) return;
  window.__modeslMiniPlayerInstalled = true;
  let activeVideo = null;
  let originalStyle = null;
  let originalControls = false;

  const panel = document.createElement('div');
  panel.setAttribute('aria-label', 'ModeSL video controls');
  panel.style.cssText = 'position:fixed;right:12px;bottom:10px;z-index:2147483647;display:none;align-items:center;gap:6px;padding:6px 8px;background:rgba(15,15,18,.94);color:white;border-radius:12px;font:14px sans-serif;box-shadow:0 2px 12px #0008;pointer-events:auto;';
  const button = (label, description, action) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', description);
    b.style.cssText = 'min-width:36px;height:34px;border:0;border-radius:8px;background:#303038;color:white;font:16px sans-serif;';
    b.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); action(); });
    panel.appendChild(b);
    return b;
  };
  const playButton = button('Ⅱ', 'Jeda video', () => {
    if (activeVideo.paused) activeVideo.play().catch(() => {});
    else activeVideo.pause();
    playButton.textContent = activeVideo.paused ? '▶' : 'Ⅱ';
  });
  button('−', 'Kurangi volume', () => {
    activeVideo.volume = Math.max(0, activeVideo.volume - 0.1);
    activeVideo.muted = false;
    volume.value = String(activeVideo.volume);
  });
  const volume = document.createElement('input');
  volume.type = 'range';
  volume.min = '0';
  volume.max = '1';
  volume.step = '0.05';
  volume.setAttribute('aria-label', 'Volume video');
  volume.style.cssText = 'width:72px;accent-color:#58a6ff;';
  volume.addEventListener('input', () => {
    activeVideo.volume = Number(volume.value);
    activeVideo.muted = activeVideo.volume === 0;
  });
  panel.appendChild(volume);
  button('+', 'Tambah volume', () => {
    activeVideo.volume = Math.min(1, activeVideo.volume + 0.1);
    activeVideo.muted = false;
    volume.value = String(activeVideo.volume);
  });
  button('×', 'Tutup pemutar mini', () => restore());
  document.documentElement.appendChild(panel);

  const restore = () => {
    if (!activeVideo) return;
    if (originalStyle === null) activeVideo.removeAttribute('style');
    else activeVideo.setAttribute('style', originalStyle);
    activeVideo.controls = originalControls;
    activeVideo = null;
    panel.style.display = 'none';
  };
  const minimize = video => {
    if (activeVideo === video) return;
    restore();
    activeVideo = video;
    originalStyle = video.getAttribute('style');
    originalControls = video.controls;
    video.controls = true;
    ['position', 'right', 'bottom', 'left', 'top', 'width', 'height', 'max-width',
     'max-height', 'object-fit', 'z-index', 'background'].forEach((key, index) => {
      const values = ['fixed', '12px', '54px', 'auto', 'auto', 'min(70vw, 280px)',
        'auto', '90vw', '32vh', 'contain', '2147483646', '#000'];
      video.style.setProperty(key, values[index], 'important');
    });
    playButton.textContent = video.paused ? '▶' : 'Ⅱ';
    volume.value = String(video.muted ? 0 : video.volume);
    panel.style.display = 'flex';
  };
  document.addEventListener('play', event => {
    if (event.target instanceof HTMLVideoElement) minimize(event.target);
  }, true);
  document.addEventListener('pause', event => {
    if (event.target === activeVideo && !activeVideo.ended) {
      playButton.textContent = '▶';
    }
  }, true);
  const scan = root => {
    if (root instanceof HTMLVideoElement) {
      if (!root.paused && !root.ended) minimize(root);
      return;
    }
    if (!root.querySelectorAll) return;
    root.querySelectorAll('video').forEach(video => {
      if (!video.paused && !video.ended) minimize(video);
    });
  };
  new MutationObserver(records => records.forEach(record =>
    record.addedNodes.forEach(node => { if (node.nodeType === 1) scan(node); })
  )).observe(document.documentElement, { childList: true, subtree: true });
  scan(document);
})();
"""
