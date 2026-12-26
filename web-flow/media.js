// 图片仅支持站内绝对路径和 HTTPS。图片不使用论坛的授权请求头或引用页信息。
export function resolveImage(raw, origin) {
  if (!/^(?:https:\/\/|\/(?!\/))/i.test(raw) || /[\s\\]/.test(raw)) return null;
  try {
    const url = new URL(raw, origin);
    if (url.username || url.password || (url.origin !== origin && url.protocol !== 'https:')) return null;
    if (url.origin === origin && !/^\/(assets|uploads|images)\//.test(url.pathname)) return null;
    return url;
  } catch { return null; }
}

function control(text, fn, title = text) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', title);
  button.title = title;
  button.onclick = fn;
  return button;
}

export function imageTile(raw, alt) {
  const url = resolveImage(raw, location.origin);
  if (!url) return document.createTextNode('〔图片地址不可用〕');
  const tile = control('', () => {
    if (tile.dataset.ready) {
      const post = tile.closest('.post-card');
      const group = post ? document.querySelectorAll('.post-card:not([hidden]) .image-tile')
        : tile.closest('.md-body').querySelectorAll('.image-tile');
      openViewer([...group], tile);
    } else load();
  }, alt || '帖子图片');
  tile.className = 'image-tile';
  const img = new Image();
  img.alt = alt || '帖子图片';
  img.referrerPolicy = 'no-referrer';
  img.loading = 'lazy';
  img.decoding = 'async';
  const label = document.createElement('span');
  function load() {
    tile.disabled = true;
    tile.textContent = '正在加载图片…';
    tile.append(img);
    img.onload = () => {
      tile.dataset.ready = 'true';
      tile.disabled = false;
      label.textContent = alt ? alt + ' · 查看大图' : '查看大图';
      tile.replaceChildren(img, label);
    };
    img.onerror = () => {
      tile.disabled = false;
      tile.textContent = '加载失败 · 点击重试';
    };
    img.src = url.href;
  }
  if (url.origin !== location.origin) {
    tile.textContent = (alt || '外部图片') + ' · 点击加载 ' + url.hostname;
  } else load();
  return tile;
}

// 只浏览已点击或站内已加载的图片，避免翻页时向第三方发起未确认的请求。
function openViewer(tiles, start) {
  const images = tiles.filter(t => t.dataset.ready).map(t => t.querySelector('img'));
  let index = images.indexOf(start.querySelector('img'));
  const viewer = document.createElement('dialog');
  viewer.className = 'photo-viewer';
  viewer.setAttribute('aria-label', '大图浏览');
  const canvas = document.createElement('div');
  canvas.className = 'photo-stage';
  const photo = new Image();
  photo.draggable = false;
  photo.referrerPolicy = 'no-referrer';
  canvas.append(photo);
  const caption = document.createElement('div');
  caption.setAttribute('aria-live', 'polite');
  const toolbar = document.createElement('div');
  const reset = control('100%', () => zoom(1), '还原大小');
  const prev = control('‹', () => show(index - 1), '上一张');
  const next = control('›', () => show(index + 1), '下一张');
  const close = control('×', () => viewer.close(), '关闭大图');
  toolbar.append(prev, control('−', () => zoom(scale - 0.5), '缩小'), reset,
    control('＋', () => zoom(scale + 0.5), '放大'), next, close);
  viewer.append(caption, canvas, toolbar);
  let scale = 1, x = 0, y = 0;
  const clamp = (v, bound) => Math.min(bound, Math.max(-bound, v));
  function zoom(value) {
    scale = Math.max(1, Math.min(value, 5));
    x = clamp(x, (scale - 1) * canvas.clientWidth / 2);
    y = clamp(y, (scale - 1) * canvas.clientHeight / 2);
    reset.textContent = Math.round(scale * 100) + '%';
    photo.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    canvas.style.cursor = scale > 1 ? 'grab' : 'zoom-in';
  }
  function show(i) {
    if (i < 0 || i >= images.length) return;
    index = i;
    photo.alt = images[i].alt;
    photo.src = images[i].src;
    caption.textContent = (i + 1) + ' / ' + images.length + '　' + photo.alt;
    prev.disabled = i === 0;
    next.disabled = i === images.length - 1;
    zoom(1);
  }
  viewer.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
    if (e.key === '+') zoom(scale + 0.5);
    if (e.key === '-') zoom(scale - 0.5);
  };
  canvas.ondblclick = () => zoom(scale === 1 ? 2 : 1);
  canvas.onwheel = e => { e.preventDefault(); zoom(scale - Math.sign(e.deltaY) * 0.25); };
  const points = new Map();
  let swipe, span;
  function distance() {
    const [a,b] = points.values();
    return Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
  }
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    points.set(e.pointerId, e);
    swipe = points.size === 1 && scale === 1 ? e : null;
    if (points.size === 2) span = distance();
  };
  canvas.onpointermove = e => {
    const last = points.get(e.pointerId);
    if (!last) return;
    points.set(e.pointerId, e);
    if (points.size >= 2) {
      const now = distance();
      zoom(scale * now / span);
      span = now;
    } else if (scale > 1) {
      x += e.clientX - last.clientX;
      y += e.clientY - last.clientY;
      zoom(scale);
    }
  };
  canvas.onpointerup = e => {
    points.delete(e.pointerId);
    if (swipe && Math.abs(e.clientX - swipe.clientX) > Math.max(55, Math.abs(e.clientY - swipe.clientY))) {
      show(index + Math.sign(swipe.clientX - e.clientX));
    }
    swipe = null;
  };
  canvas.onpointercancel = e => { points.delete(e.pointerId); swipe = null; };
  const leave = () => viewer.close();
  window.addEventListener('hashchange', leave);
  viewer.onclose = () => {
    window.removeEventListener('hashchange', leave);
    viewer.remove();
  };
  document.body.append(viewer);
  viewer.showModal();
  show(index);
  close.focus();
}
