const frame = document.getElementById('preview-frame');
const hero = document.getElementById('hero-banner');
const stageMeta = document.getElementById('stage-meta');
const cssInput = document.getElementById('css-input');
const pastedStyle = document.getElementById('radia-pasted-style');
const pasteStatus = document.getElementById('paste-status');
const toggleTextBtn = document.getElementById('btn-toggle-text');
const frameBtns = Array.from(document.querySelectorAll('[data-frame]'));

function luminanceFromHex(hex) {
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function setDarkTextMode(isDark) {
  hero.classList.toggle('dark-text', isDark);
  hero.classList.toggle('light-text', !isDark);
  toggleTextBtn.setAttribute('aria-pressed', String(isDark));
}

function applyPastedCss() {
  const raw = cssInput.value.trim();
  pastedStyle.textContent = raw;

  const bgMatch = raw.match(/background-color:\s*(#[0-9a-fA-F]{6})/i);
  if (bgMatch) {
    const lum = luminanceFromHex(bgMatch[1]);
    if (lum !== null) {
      setDarkTextMode(lum > 0.42);
    }
  }

  pasteStatus.textContent = raw ? 'Applied CSS to .hero-banner' : 'Cleared custom CSS';
  updateDimensionsLabel();
}

function updateDimensionsLabel() {
  const rect = hero.getBoundingClientRect();
  const mode = frame.dataset.mode;
  const names = {
    wide: 'Wide Shallow',
    narrow: 'Narrow Tall',
    fluid: 'Fluid Viewport',
  };
  stageMeta.textContent = `Container: ${names[mode] || mode} (${Math.round(rect.width)}×${Math.round(rect.height)} px)`;
}

for (const btn of frameBtns) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.frame;
    frame.dataset.mode = mode;
    for (const b of frameBtns) {
      b.setAttribute('aria-pressed', String(b === btn));
    }
    updateDimensionsLabel();
    requestAnimationFrame(updateDimensionsLabel);
  });
}

toggleTextBtn.addEventListener('click', () => {
  const nextDark = !hero.classList.contains('dark-text');
  setDarkTextMode(nextDark);
});

document.getElementById('btn-apply-css').addEventListener('click', applyPastedCss);
document.getElementById('btn-reset-css').addEventListener('click', () => {
  cssInput.value = '';
  applyPastedCss();
});

cssInput.addEventListener('paste', () => {
  setTimeout(applyPastedCss, 0);
});

const ro = new ResizeObserver(updateDimensionsLabel);
ro.observe(hero);
updateDimensionsLabel();
