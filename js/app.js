'use strict';

const $ = id => document.getElementById(id);
const C = ColorMath;
const root = document.documentElement;
const initial = C.fromHex('3B68F0', 'RGB');
const area = $('area');
const fields = ['hex', 'decimal', 'r', 'g', 'b', 'a', 'rgb', 'hsl'].map($);
const modes = document.querySelectorAll('[data-mode]');
const categories = document.querySelectorAll('[data-list]');
const copyButtons = document.querySelectorAll('[data-copy]');
let color = initial;
let hsv = C.components(color);
let values = C.format(color);
let edit = null;
let invalid = null;
let toastTimer;
let validationTimer;

function toast(message) {
  clearTimeout(toastTimer);
  const host = document.querySelector('dialog[open]') || document.body;
  host.append($('toast'));
  $('toast').textContent = message;
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2100);
}

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem('color.' + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem('color.' + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function showError() {
  clearTimeout(validationTimer);
  if (!invalid) return;
  invalid.setAttribute('aria-invalid', 'true');
  invalid.closest('.value, .css-values').after($('error'));
  $('error').textContent = errors[invalid.id] || '通道值必须是 0 至 255 之间的整数。';
}

function setError(field) {
  clearTimeout(validationTimer);
  if (invalid) invalid.removeAttribute('aria-invalid');
  invalid = field;
  $('error').textContent = '';
  for (const button of [...copyButtons, $('favorite'), $('expand')]) button.disabled = !!field;
  if (!field) return;
  // 连续输入时先保留原有布局，避免每输入一位就移动下方控件。
  const text = field.value.trim();
  const partial = !text || (field.id === 'hex' && /^(?:#|0x)?[a-f\d]{0,7}$/i.test(text)) ||
    (['rgb', 'hsl'].includes(field.id) && !text.endsWith(')'));
  if (partial) validationTimer = setTimeout(showError, 500);
  else showError();
}

function alphaPercent(a) {
  const fraction = a / 255 * 100;
  const nearest = Math.round(fraction);
  return C.percentByte(nearest) === a ? nearest : Number(fraction.toFixed(1));
}

function render(skip) {
  values = C.format(color);
  const rgb = '#' + C.hex(color, 'RGB');
  const hue = Math.round(hsv.h);
  root.style.setProperty('--color', values.rgb);
  root.style.setProperty('--opaque', rgb);
  root.style.setProperty('--hue', 'hsl(' + hue + ', 100%, 50%)');
  root.style.setProperty('--text', C.ink(color));
  $('native-color').value = rgb;
  $('code').textContent = $('viewer-code').textContent = values.code;
  $('sample-rgb').textContent = values.rgb;

  $('cursor').style.left = hsv.s * 100 + '%';
  $('cursor').style.top = (1 - hsv.v) * 100 + '%';
  area.setAttribute('aria-valuenow', Math.round(hsv.s * 100));
  area.setAttribute('aria-valuetext', '饱和度 ' + Math.round(hsv.s * 100) + '%，明度 ' + Math.round(hsv.v * 100) + '%');
  $('hue').value = hue;
  $('hue-value').value = hue + '°';
  $('alpha').value = Math.round(color.a / 255 * 100);
  $('alpha-value').value = alphaPercent(color.a) + '%';
  $('alpha').setAttribute('aria-valuetext', $('alpha-value').value);

  for (const button of modes) button.setAttribute('aria-pressed', button.dataset.mode === color.mode);
  $('order').textContent = [...color.mode].map(c => c + c).join('');
  $('limit').textContent = color.mode === 'RGB' ? '0 – 16,777,215' : '0 – 4,294,967,295';
  for (const field of fields) {
    if (field !== skip) field.value = values[field.id] ?? color[field.id];
  }
  for (const id of ['rgb', 'hsl']) {
    const name = id.toUpperCase() + (color.mode === 'RGB' ? '' : 'A');
    $(id).labels[0].textContent = name;
    const button = document.querySelector('[data-copy="' + id + '"]');
    button.title = '复制 ' + name + ' 颜色';
    button.setAttribute('aria-label', button.title);
  }
  updateSelection();
}

// 所有输入共享一个颜色状态。拖动时保留连续 HSV，避免在黑色和灰色处丢失色相。
function update(next, skip = null, exactHSV = null) {
  if (invalid) setError(null);
  color = next;
  hsv = exactHSV || C.components(next, hsv.h);
  render(skip);
}

function apply(next) {
  update(next);
  remember();
}

function withAlpha(a, currentMode = color.mode) {
  const mode = currentMode === 'RGB' && a !== 255 ? 'ARGB' : currentMode;
  return { ...color, a, mode };
}

function parseField(field) {
  const { id } = field;
  const input = field.value.trim();
  const mode = edit?.mode ?? color.mode;
  if (id === 'hex') return C.fromHex(input, mode);
  if (id === 'decimal') return C.fromDecimal(input, mode);
  if (id === 'rgb' || id === 'hsl') return C.fromCss(input, id, mode);
  if (!/^\d+$/.test(input) || Number(input) > 255) return null;
  return id === 'a' ? withAlpha(Number(input), mode) : { ...color, [id]: Number(input) };
}

const errors = {
  hex: '请输入 6 位或 8 位十六进制颜色，也可使用 #RGB、#RGBA 简写。',
  decimal: '请输入 0 至 4,294,967,295 之间的十进制整数。',
  rgb: '请检查 RGB 颜色，例如 rgba(59, 104, 240, 0.5)。',
  hsl: '请检查 HSL 颜色，例如 hsl(225, 86%, 59%)。'
};

for (const field of fields) {
  field.addEventListener('focus', () => { edit = color; });
  field.addEventListener('input', () => {
    const next = parseField(field);
    if (next) update(next, field);
    else setError(field);
  });
  field.addEventListener('blur', () => {
    if (invalid === field) showError();
    if (!invalid) {
      if (edit !== color) remember();
      field.value = values[field.id] ?? color[field.id];
    }
    edit = null;
  });
  field.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      update(edit || color);
      field.select();
    } else if (event.key === 'Enter') {
      if (invalid) showError();
      else field.blur();
    }
  });
}

for (const button of modes) {
  button.onclick = () => {
    const mode = button.dataset.mode;
    apply({ ...color, mode, a: mode === 'RGB' ? 255 : color.a });
  };
}

$('reset').onclick = () => {
  update(initial);
  toast('已恢复默认颜色');
};

function setHSV(next) {
  update({ ...color, ...C.fromHSV(next) }, null, next);
}
function clamp(n) { return Math.min(1, Math.max(0, n)); }
function moveCursor(event) {
  const box = area.getBoundingClientRect();
  setHSV({ h: hsv.h, s: clamp((event.clientX - box.left) / box.width), v: clamp(1 - (event.clientY - box.top) / box.height) });
}
area.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  area.setPointerCapture(event.pointerId);
  moveCursor(event);
};
area.onpointermove = event => {
  if (area.hasPointerCapture(event.pointerId)) moveCursor(event);
};
area.onlostpointercapture = () => remember();
area.onkeydown = event => {
  const step = event.shiftKey ? .1 : .01;
  const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowDown: [0, -step], ArrowUp: [0, step] }[event.key];
  if (!delta) return;
  event.preventDefault();
  setHSV({ h: hsv.h, s: clamp(hsv.s + delta[0]), v: clamp(hsv.v + delta[1]) });
};
area.onkeyup = event => {
  if (event.key.startsWith('Arrow')) remember();
};
$('hue').oninput = event => setHSV({ ...hsv, h: event.target.valueAsNumber });
$('alpha').oninput = event => update(withAlpha(C.percentByte(event.target.valueAsNumber)));
$('hue').onchange = $('alpha').onchange = () => remember();

$('random').onclick = () => {
  const [r, g, b] = crypto.getRandomValues(new Uint8Array(3));
  apply({ ...color, r, g, b });
};
function setPicked(hex) {
  const { r, g, b } = C.fromHex(hex, 'RGB');
  update({ ...color, r, g, b });
}
$('native-color').oninput = event => setPicked(event.target.value);
$('native-color').onchange = () => remember();
if (window.EyeDropper) {
  $('pick').querySelector('span').textContent = '屏幕取色';
  $('pick').title = '从屏幕任意位置取色，按 Esc 取消';
}
$('pick').onclick = async () => {
  if (!window.EyeDropper) return $('native-color').click();
  try {
    const { sRGBHex } = await new EyeDropper().open();
    setPicked(sRGBHex);
    remember();
  } catch (error) {
    if (error.name !== 'AbortError') $('native-color').click();
  }
};

// 最近使用只记录完成的操作，不写入拖动或键入期间的中间值。
const palettes = [
  ['3B68F0', '28A2F4', '13BCD0', '14B997', '4CC66C', 'F5C543', 'FF8A36', 'F45353', 'EC538C', 'A463E8', '7056E8', '28344B'],
  ['233552', '3B557D', '5791BA', '8CC9D6', 'A1DFD0', 'DBF2B9', 'FFF0AB', 'FFD381', 'FDA96D', 'F47D6A', 'D3536C', '8E446D'],
  ['FFB6C1', 'F3B5DC', 'D3B2F9', 'B6B5FA', 'A6C7FB', 'AEE0FA', 'B1E8D5', 'CCEDBE', 'F4EDAE', 'FCD69D', 'FCB694', 'EE9F94'],
  ['FFFFFF', 'F7F8FC', 'E9EDF4', 'DAE0EA', 'BAC4D3', '99A6B9', '738298', '52637C', '37445B', '232E42', '11192C', '000000']
];
function storedColors(name) {
  const codes = read(name, []);
  return Array.isArray(codes) ? codes.filter(code => typeof code === 'string' && C.fromHex(code, 'RGB')) : [];
}
const recent = storedColors('recent');
const saved = storedColors('saved');
let group = 'common';
let palette = 0;

function remember() {
  if (invalid || recent[0] === values.code) return;
  const old = recent.indexOf(values.code);
  if (old !== -1) recent.splice(old, 1);
  recent.unshift(values.code);
  if (recent.length > 12) recent.pop();
  save('recent', recent);
  if (group === 'recent') drawChips();
}

function updateSelection() {
  const isSaved = saved.includes(values.code);
  $('favorite').setAttribute('aria-pressed', isSaved);
  $('favorite').title = isSaved ? '取消收藏' : '收藏颜色';
  $('favorite').setAttribute('aria-label', $('favorite').title);
  for (const button of $('chips').children) {
    button.setAttribute('aria-pressed', button.dataset.code === values.code);
  }
}

function drawChips() {
  const codes = group === 'common' ? palettes[palette].map(x => '#' + x) : (group === 'saved' ? saved : recent);
  for (const button of categories) button.setAttribute('aria-pressed', button.dataset.list === group);
  $('next').hidden = group !== 'common';
  $('clear-recent').hidden = group !== 'recent' || !codes.length;
  $('empty').hidden = !!codes.length;
  $('empty').textContent = group === 'saved' ? '点击颜色预览上的星标，将常用的颜色收藏在这里。' : '完成一次转换后，颜色会显示在这里。';
  const nodes = codes.map(code => {
    const c = C.fromHex(code, 'RGB');
    const button = document.createElement('button');
    button.dataset.code = code;
    button.title = '使用 ' + c.mode + ' ' + code;
    button.setAttribute('aria-label', button.title);
    button.style.setProperty('--paint', C.format(c).rgb);
    button.style.setProperty('--contrast', C.ink(c));
    button.innerHTML = '<span class="chip" aria-hidden="true"><svg><use href="#i-check"/></svg></span>';
    button.append(document.createTextNode(c.mode === 'RGB' ? code : C.hex(c)));
    button.onclick = () => {
      apply(c);
      if (group === 'recent') $('chips').firstElementChild.focus({ preventScroll: true });
    };
    return button;
  });
  $('chips').replaceChildren(...nodes);
  updateSelection();
}
for (const button of categories) {
  button.onclick = () => {
    group = button.dataset.list;
    drawChips();
  };
}
$('next').onclick = () => {
  palette = (palette + 1) % palettes.length;
  drawChips();
};
$('favorite').onclick = () => {
  const index = saved.indexOf(values.code);
  if (index < 0) saved.unshift(values.code);
  else saved.splice(index, 1);
  const persisted = save('saved', saved);
  toast(!persisted ? '浏览器存储不可用，仅在本页生效' : index < 0 ? '已加入我的收藏' : '已取消收藏');
  if (group === 'saved') drawChips();
  else updateSelection();
};
$('clear-recent').onclick = () => {
  recent.length = 0;
  save('recent', recent);
  drawChips();
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 部分本地文件或非安全上下文仅支持基于选区的复制。
    const input = document.createElement('textarea');
    input.value = text;
    input.className = 'sr-only';
    const previous = document.activeElement;
    (document.querySelector('dialog[open]') || document.body).append(input);
    input.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      input.remove();
      previous?.focus({ preventScroll: true });
    }
  }
}

for (const button of copyButtons) {
  const icon = button.querySelector('use');
  let timer;
  button.onclick = async () => {
    const field = button.dataset.copy;
    const text = values[field];
    remember();
    if (!await copyText(text)) {
      if (field !== 'code') $(field).select();
      return toast('无法访问剪贴板，请手动复制色值');
    }
    icon.setAttribute('href', '#i-check');
    button.classList.add('copied');
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.classList.remove('copied');
      icon.setAttribute('href', '#i-copy');
    }, 1500);
    toast('已复制 ' + text);
  };
}

// 对照表中的第一列是透明度，Alpha 与不透明度同向变化。
function drawChart() {
  const round = $('rounding').value === 'floor' ? Math.floor : Math.round;
  const rows = [];
  for (let transparency = 0; transparency <= 100; transparency += 5) {
    const percent = 100 - transparency;
    const alpha = round(percent * 255 / 100);
    const row = document.createElement('button');
    row.setAttribute('aria-label', '应用 ' + percent + '% 不透明度，Alpha ' + alpha);
    row.setAttribute('aria-pressed', alpha === color.a);
    for (const text of [transparency + '%', percent + '%', C.byte(alpha), String(alpha)]) {
      const cell = document.createElement('span');
      cell.textContent = text;
      row.append(cell);
    }
    const legend = document.createElement('span');
    legend.className = 'legend checker';
    legend.style.setProperty('--paint', '#' + C.hex(color, 'RGB') + C.byte(alpha));
    row.append(legend);
    row.onclick = () => {
      apply(withAlpha(alpha));
      $('chart').close();
      toast('已应用 Alpha ' + C.byte(alpha));
    };
    rows.push(row);
  }
  $('rows').replaceChildren(...rows);
}
$('rounding').onchange = drawChart;
$('open-table').onclick = () => {
  drawChart();
  $('chart').showModal();
  $('rows').scrollTop = 0;
};
$('expand').onclick = () => $('viewer').showModal();
$('help').onclick = () => $('guide').showModal();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

function updateTool(id, symbol, title) {
  const button = $(id);
  button.querySelector('use').setAttribute('href', '#i-' + symbol);
  button.title = title;
  button.setAttribute('aria-label', title);
}
function syncTheme() {
  const dark = root.dataset.theme === 'dark';
  updateTool('theme', dark ? 'sun' : 'moon', dark ? '切换到浅色模式' : '切换到深色模式');
}
$('theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  save('theme', root.dataset.theme);
  syncTheme();
};
$('full').hidden = !document.fullscreenEnabled;
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await root.requestFullscreen();
  } catch {
    toast('浏览器未允许全屏显示');
  }
};
document.addEventListener('fullscreenchange', () => {
  const full = !!document.fullscreenElement;
  updateTool('full', full ? 'restore' : 'full', full ? '退出全屏' : '全屏显示');
});

syncTheme();
drawChips();
render();
