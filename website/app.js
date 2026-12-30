const root = document.documentElement;
const saved = () => { try { return localStorage.getItem('cdut-site-theme'); } catch { return null; } };
root.classList.toggle('dark', saved() ? saved() === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
document.querySelector('#theme').onclick = () => {
  const dark = root.classList.toggle('dark');
  try { localStorage.setItem('cdut-site-theme', dark ? 'dark' : 'light'); } catch {}
};
const tabs = document.querySelectorAll('.choices button');
tabs.forEach((tab, i) => tab.onclick = () => {
  tabs.forEach(t => t.setAttribute('aria-pressed', String(t === tab)));
  document.querySelectorAll('.screen').forEach((screen, j) => screen.hidden = i !== j);
});
document.querySelector('input').oninput = e => {
  document.querySelector('.screen:nth-of-type(2) article').style.fontSize = e.target.value + 'px';
};
const copyBtn = document.querySelector('#copy');
if (copyBtn) {
  copyBtn.onclick = async e => {
    const btn = e.currentTarget;
    const link = document.querySelector('#web a');
    const url = link ? link.href : '';
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      btn.textContent = '已复制';
      setTimeout(() => btn.textContent = '复制地址', 1600);
    } catch { prompt('复制论坛地址', url); }
  };
}

const gallery = document.querySelector('#screens dialog');
document.querySelectorAll('.shots img').forEach(image => {
  image.parentElement.onclick = () => {
    const full = gallery.querySelector('img');
    full.src = image.src;
    full.alt = image.alt;
    gallery.showModal();
  };
});
gallery.querySelector('button').onclick = () => gallery.close();
gallery.onclick = e => { if (e.target === gallery) gallery.close(); };
