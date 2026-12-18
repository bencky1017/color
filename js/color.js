// 内部通道一律使用 0–255 的整数。字节顺序只影响十六进制和十进制的读写。
const ColorMath = (() => {
  'use strict';

  const orders = { RGB: 'rgb', ARGB: 'argb', RGBA: 'rgba' };
  const round = (value, digits) => Number(value.toFixed(digits));
  const byte = value => value.toString(16).padStart(2, '0').toUpperCase();
  const percentByte = percent => Math.round(percent * 255 / 100);

  function hex(color, mode = color.mode) {
    return [...orders[mode]].map(key => byte(color[key])).join('');
  }

  function unpack(digits, mode) {
    const color = { mode, a: 255 };
    [...orders[mode]].forEach((key, i) => {
      color[key] = parseInt(digits.slice(i * 2, i * 2 + 2), 16);
    });
    return color;
  }

  function fromHex(input, mode) {
    const match = /^(#|0x)?([0-9a-f]+)$/i.exec(input.trim());
    if (!match) return null;
    const prefix = match[1]?.toLowerCase();
    let digits = match[2];
    if (digits.length === 3 || (digits.length === 4 && prefix === '#')) {
      digits = [...digits].map(ch => ch + ch).join('');
    }
    if (digits.length === 6) return unpack(digits, 'RGB');
    if (digits.length !== 8) return null;
    // 带 # 的 8 位值遵循 CSS。无前缀时保留原工具的 ARGB 约定。
    if (prefix === '#') return unpack(digits, 'RGBA');
    if (prefix === '0x') return unpack(digits, 'ARGB');
    return unpack(digits, mode === 'RGBA' ? 'RGBA' : 'ARGB');
  }

  function fromDecimal(input, mode) {
    const text = input.trim();
    if (!/^\d+$/.test(text)) return null;
    const value = Number(text);
    if (value > 0xFFFFFFFF) return null;
    if (mode === 'RGB' && value > 0xFFFFFF) mode = 'ARGB';
    // 用无符号整数和补零后的字符串，避免 32 位有符号运算把高位解释为负数。
    return unpack(value.toString(16).padStart(orders[mode].length * 2, '0'), mode);
  }

  // HSV 与 HSL 共用色相和色度。灰度颜色沿用此前的色相，便于继续调色。
  function components({ r, g, b }, lastHue = 0) {
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    const diff = hi - lo;
    let h = lastHue;
    if (diff) {
      const sector = hi === r ? (g - b) / diff : hi === g ? 2 + (b - r) / diff : 4 + (r - g) / diff;
      h = (60 * sector + 360) % 360;
    }
    return {
      h,
      s: hi ? diff / hi : 0,
      v: hi / 255,
      hslS: diff ? diff / (255 - Math.abs(hi + lo - 255)) : 0,
      l: (hi + lo) / 510
    };
  }

  function hueToRGB(h, chroma, offset) {
    const sector = ((h % 360) + 360) % 360 / 60;
    const x = chroma * (1 - Math.abs(sector % 2 - 1));
    const parts = [[chroma, x, 0], [x, chroma, 0], [0, chroma, x],
      [0, x, chroma], [x, 0, chroma], [chroma, 0, x]][Math.floor(sector)];
    const [r, g, b] = parts.map(value => Math.max(0, Math.min(255, Math.round((value + offset) * 255))));
    return { r, g, b };
  }

  function fromHSV({ h, s, v }) {
    return hueToRGB(h, v * s, v * (1 - s));
  }

  function fromHSL(h, s, l) {
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    return hueToRGB(h, chroma, l - chroma / 2);
  }

  function parseUnit(token, max) {
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)%?$/.test(token)) return null;
    const isPercent = token.endsWith('%');
    const value = parseFloat(token);
    const limit = isPercent ? 100 : max;
    return value > limit ? null : value / limit;
  }

  // 接受 CSS 逗号格式与空格加斜杠格式，也支持在对应栏直接输入分量。
  function fromCss(input, type, mode) {
    let text = input.trim().toLowerCase();
    const fn = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(text);
    if (fn) {
      if (fn[1] !== type) return null;
      text = fn[2].trim();
    }
    const slash = text.split(/\s*\/\s*/);
    if (slash.length > 2 || (slash.length === 2 && text.includes(','))) return null;
    const parts = text.includes(',') ? text.split(/\s*,\s*/) : slash[0].split(/\s+/);
    if (slash.length === 2) {
      if (parts.length !== 3) return null;
      parts.push(slash[1]);
    }
    if (parts.length < 3 || parts.length > 4) return null;
    const hasAlpha = parts.length === 4;
    const opacity = hasAlpha ? parseUnit(parts[3], 1) : 1;
    if (opacity === null) return null;
    let rgb;
    if (type === 'rgb') {
      const channels = parts.slice(0, 3).map(token => parseUnit(token, 255));
      if (channels.includes(null)) return null;
      const [r, g, b] = channels.map(value => Math.round(value * 255));
      rgb = { r, g, b };
    } else {
      const h = Number(parts[0].replace(/deg$/, ''));
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:deg)?$/.test(parts[0]) || !Number.isFinite(h)) return null;
      const s = parseUnit(parts[1], 100), l = parseUnit(parts[2], 100);
      if (s === null || l === null) return null;
      rgb = fromHSL(h, s, l);
    }
    return { ...rgb, a: Math.round(opacity * 255), mode: hasAlpha ? (mode === 'RGB' ? 'RGBA' : mode) : 'RGB' };
  }

  function format(color) {
    const { r, g, b, a, mode } = color;
    const digits = hex(color);
    const prefix = mode === 'ARGB' ? '0x' : '#';
    const { h, hslS, l } = components(color);
    const alpha = mode === 'RGB' ? '' : ', ' + round(a / 255, 3);
    const fn = mode === 'RGB' ? '' : 'a';
    return {
      hex: digits,
      decimal: parseInt(digits, 16).toString(),
      code: prefix + digits,
      rgb: 'rgb' + fn + '(' + [r, g, b].join(', ') + alpha + ')',
      hsl: 'hsl' + fn + '(' + round(h, 2) + ', ' + round(hslS * 100, 2) + '%, ' + round(l * 100, 2) + '%' + alpha + ')'
    };
  }

  // 预览叠加在浅色棋盘上。根据合成后的亮度选择深色或白色文字。
  function ink({ r, g, b, a }) {
    const [red, green, blue] = [r, g, b].map(value => {
      const c = (value * a / 255 + 243 * (1 - a / 255)) / 255;
      return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    });
    return .2126 * red + .7152 * green + .0722 * blue > .18 ? '#101322' : '#FFFFFF';
  }

  return { byte, percentByte, hex, fromHex, fromDecimal, fromCss, components, fromHSV, format, ink };
})();
