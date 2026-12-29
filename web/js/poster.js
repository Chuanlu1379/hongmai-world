// poster.js — 宋刻书卷风竖版「故事签」高清 PNG 海报生成（含纯前端零依赖 ISO/IEC 18004 二维码编码器与个人朱砂花押钤印）
import {
  DB, SITE_CONFIG, publicSiteBase, collectColor, MOTIF_COLORS, bookYearOf, timeText, timeTierLabel,
  esc, showModal, ensureStoryText, zh,
} from './core.js?v=3.1';

// ================================================================ 1. 纯前端 ISO/IEC 18004 QR Code 编码器（Byte 模式，ECC Level L，支持 V1–V6 达 134 字节）
const QR_VERSIONS_L = [
  null,
  { ver: 1, total: 26, data: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { ver: 2, total: 44, data: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { ver: 3, total: 70, data: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { ver: 4, total: 100, data: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { ver: 5, total: 134, data: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { ver: 6, total: 172, data: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGF() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly; // length = deg + 1, poly[0] = 1
}

function rsRemainder(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return Array.from(rem);
}

function formatBitsL(mask) {
  // ECC Level L = 01
  const data5 = (0b01 << 3) | (mask & 7);
  let rem = data5 << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >> bit) & 1) rem ^= (0x537 << (bit - 10));
  }
  return ((data5 << 10) | rem) ^ 0x5412;
}

function maskCond(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function scorePenalty(mat, size) {
  let score = 0;
  // N1: 行列连续同色 >= 5
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  // N2: 2x2 同色块
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
    }
  }
  return score;
}

export function encodeQR(text) {
  const bytes = Array.from(new TextEncoder().encode(text));
  // Mode(4) + Count(8) + Data(8*N) <= spec.data * 8  => N <= spec.data - 2
  let spec = QR_VERSIONS_L.find(s => s && bytes.length <= s.data - 2);
  if (!spec) {
    // 超长 URL 自动截断查询参数兜底，确保绝不报错
    const shortBytes = bytes.slice(0, 134);
    bytes.length = 0;
    bytes.push(...shortBytes);
    spec = QR_VERSIONS_L[6];
  }

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);

  const maxDataBits = spec.data * 8;
  const term = Math.min(4, maxDataBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataWords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let w = 0;
    for (let j = 0; j < 8; j++) w = (w << 1) | bits[i + j];
    dataWords.push(w);
  }
  const pads = [0xec, 0x11];
  let pi = 0;
  while (dataWords.length < spec.data) {
    dataWords.push(pads[pi % 2]);
    pi++;
  }

  // 分块计算 RS 纠错码并交织
  const blockDataLen = spec.data / spec.blocks;
  const dataBlocks = [], ecBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const db = dataWords.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(db);
    ecBlocks.push(rsRemainder(db, spec.ecPerBlock));
  }
  const allWords = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) allWords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) allWords.push(ecBlocks[b][i]);
  }

  const streamBits = [];
  for (const w of allWords) pushBitsTo(streamBits, w, 8);

  const size = 17 + 4 * spec.ver;
  const baseMat = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    baseMat[r][c] = val ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // 三个 7x7 定位图案 + 白色分隔带
  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // 校正图案 (Alignment)
  if (spec.align.length) {
    for (const ar of spec.align) {
      for (const ac of spec.align) {
        if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= size - 8) || (ar >= size - 8 && ac <= 8)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(ar + dr, ac + dc, dark);
          }
        }
      }
    }
  }

  // 时钟线 (Timing)
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // 固定暗模块 + 预留格式信息区
  setFunc(size - 8, 8, 1);
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(8, i, 0);
    if (!isFunc[i][8]) setFunc(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, 0);
    if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, 0);
  }

  // 双列蛇形填充数据位
  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step++) {
      const r = up ? (size - 1 - step) : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!isFunc[r][c]) {
          baseMat[r][c] = bitIdx < streamBits.length ? streamBits[bitIdx++] : 0;
        }
      }
    }
    up = !up;
  }

  // 评估 8 种掩模并写入格式信息位
  let bestMat = null, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const mat = baseMat.map(row => Uint8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskCond(mask, r, c)) mat[r][c] ^= 1;
      }
    }
    writeFormatInfo(mat, size, formatBitsL(mask));
    const sc = scorePenalty(mat, size);
    if (sc < bestScore) { bestScore = sc; bestMat = mat; }
  }
  return { size, modules: bestMat };
}

function pushBitsTo(arr, val, len) {
  for (let i = len - 1; i >= 0; i--) arr.push((val >> i) & 1);
}

function writeFormatInfo(mat, size, fmt) {
  const b = (i) => (fmt >> i) & 1;
  // 左上水平 (row 8)
  const tlCols = [0, 1, 2, 3, 4, 5, 7, 8];
  for (let k = 0; k < 8; k++) mat[8][tlCols[k]] = b(14 - k);
  // 左上垂直 (col 8)
  const tlRows = [7, 5, 4, 3, 2, 1, 0];
  for (let k = 0; k < 7; k++) mat[tlRows[k]][8] = b(6 - k);
  // 左下垂直 (col 8)
  for (let k = 0; k < 7; k++) mat[size - 1 - k][8] = b(14 - k);
  // 右上水平 (row 8)
  for (let k = 0; k < 8; k++) mat[8][size - 8 + k] = b(7 - k);
}

// ================================================================ 2. 宋刻书卷竖版「故事签」Canvas 渲染器
let cachedLogoImg = null;
function loadBrandLogo() {
  if (cachedLogoImg) return Promise.resolve(cachedLogoImg);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { cachedLogoImg = img; resolve(img); };
    img.onerror = () => resolve(null);
    img.src = 'logo.png';
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx, text, maxW, maxLines = 99) {
  text = /^https?:\/\//i.test(text) ? String(text) : zh(String(text || ''));
  const lines = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      lines.push(cur); cur = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const test = cur + ch;
    if (ctx.measureText(test).width > maxW && cur.length > 0) {
      lines.push(cur);
      cur = ch;
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = lines[lines.length - 1].slice(0, -1) + '……';
        return lines;
      }
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function pickExcerpt(r) {
  const raw = (r.x || r.s || '').trim();
  if (!raw) return '（原文載入中）';
  if (raw.length <= 185) return raw;
  // 若有证据句，优先保证包含关键时空/归因句附近段落
  const anchor = (r.ev && (r.ev.t || r.ev.p || r.ev.i)) || '';
  if (anchor && raw.includes(anchor)) {
    const idx = raw.indexOf(anchor);
    if (idx > 140) {
      const start = Math.max(0, raw.lastIndexOf('。', idx - 45) + 1);
      const sub = raw.slice(start, start + 180).trim();
      return (start > 0 ? '……' : '') + sub + (start + 180 < raw.length ? '……' : '');
    }
  }
  return raw.slice(0, 182) + '……';
}

function buildShareUrl(storyId, customBase = '') {
  const base = publicSiteBase(customBase);
  const sep = base.endsWith('.html') ? '' : '/';
  return `${base}${sep}#/story/${storyId}`;
}

async function drawStoryPosterCanvas(r, shareUrl) {
  const logoImg = await loadBrandLogo();
  const W = 760, H = 1140, SCALE = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * SCALE);
  canvas.height = Math.round(H * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  const kaiFont = '"Kaiti TC","Kaiti SC","STKaiti","KaiTi","楷体","Noto Serif TC",serif';
  const serifFont = '"Noto Serif TC","Noto Serif SC","Songti SC","STSong","SimSun","宋体",serif';
  const origFillText = ctx.fillText.bind(ctx);
  const convTxt = (s) => (/^https?:\/\//i.test(s) ? String(s) : zh(String(s)));
  ctx.fillText = (txt, x, y, maxW) => (maxW !== undefined ? origFillText(convTxt(txt), x, y, maxW) : origFillText(convTxt(txt), x, y));
  const origMeasureText = ctx.measureText.bind(ctx);
  ctx.measureText = (txt) => origMeasureText(convTxt(txt));

  // 1. 宣纸温润底纹
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#f8f0de');
  grad.addColorStop(0.55, '#f3e7cd');
  grad.addColorStop(1, '#ecdec0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(150, 118, 76, 0.055)';
  ctx.lineWidth = 1;
  for (let y = 8; y < H; y += 5) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }

  // 2. 宋刻本乌丝栏双边版框（外粗边 + 内细边）
  const m1 = 24, m2 = 31;
  ctx.strokeStyle = '#5d4631';
  ctx.lineWidth = 3;
  ctx.strokeRect(m1, m1, W - m1 * 2, H - m1 * 2);
  ctx.strokeStyle = '#a98e67';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(m2, m2, W - m2 * 2, H - m2 * 2);

  // 版心顶部单黑鱼尾装饰栏
  const padX = 56;
  ctx.fillStyle = '#5d4631';
  ctx.beginPath();
  ctx.moveTo(padX, 62); ctx.lineTo(padX + 14, 62); ctx.lineTo(padX + 14, 78);
  ctx.lineTo(padX + 7, 72); ctx.lineTo(padX, 78); ctx.closePath(); ctx.fill();

  ctx.font = `700 15px ${kaiFont}`;
  ctx.fillStyle = '#7a6045';
  ctx.fillText('洪邁與他的志異時代 ︱ 筆記故事籤', padX + 24, 75);

  const colStr = r.b === 'rz' ? `${r.c} · ${r.j}` : `夷堅志 · ${r.c}${r.ec && r.ec !== r.c ? '（初記歸' + r.ec + '）' : ''} · ${r.j}`;
  ctx.font = `500 14px ${serifFont}`;
  ctx.fillStyle = '#8b6f52';
  const cw = ctx.measureText(colStr).width;
  ctx.fillText(colStr, W - padX - cw, 75);

  ctx.strokeStyle = '#cbb795';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padX, 90); ctx.lineTo(W - padX, 90); ctx.stroke();

  // 3. 个人朱砂花押签章匣 + 标题与类型徽章
  let curY = 112;
  const sealW = 54, sealH = 84;
  roundRect(ctx, padX, curY, sealW, sealH, 6);
  ctx.fillStyle = '#fdf8ec'; ctx.fill();
  ctx.strokeStyle = 'rgba(176, 58, 36, 0.85)'; ctx.lineWidth = 2; ctx.stroke();
  roundRect(ctx, padX + 4, curY + 4, sealW - 8, sealH - 8, 4);
  ctx.strokeStyle = 'rgba(196, 160, 116, 0.6)'; ctx.lineWidth = 1; ctx.stroke();
  if (logoImg && logoImg.naturalWidth > 0) {
    const targetH = sealH - 14;
    const targetW = logoImg.naturalWidth * (targetH / logoImg.naturalHeight);
    ctx.drawImage(logoImg, padX + (sealW - targetW) / 2, curY + 7, targetW, targetH);
  }

  // 类型与超自然标签
  const tx = padX + sealW + 18;
  let bx = tx;
  const motifs = (r.m && r.m.length) ? r.m : ['宋人筆記'];
  ctx.font = `700 13px ${serifFont}`;
  for (const m of motifs.slice(0, 2)) {
    const mc = MOTIF_COLORS[m] || '#a63a24';
    const mw = ctx.measureText(m).width + 18;
    roundRect(ctx, bx, curY + 2, mw, 23, 11);
    ctx.fillStyle = mc + '18'; ctx.fill();
    ctx.strokeStyle = mc; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = mc;
    ctx.fillText(m, bx + 9, curY + 18);
    bx += mw + 8;
  }
  const tierTxt = timeTierLabel(r);
  const tw = ctx.measureText(tierTxt).width + 18;
  roundRect(ctx, bx, curY + 2, tw, 23, 11);
  ctx.fillStyle = 'rgba(56, 85, 125, 0.08)'; ctx.fill();
  ctx.strokeStyle = '#38557d'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#38557d';
  ctx.fillText(tierTxt, bx + 9, curY + 18);

  // 故事大标题
  ctx.font = `700 40px ${kaiFont}`;
  ctx.fillStyle = '#251a12';
  const titleLines = wrapLines(ctx, r.t, W - padX - tx, 2);
  titleLines.forEach((ln, idx) => {
    ctx.fillText(ln, tx, curY + 66 + idx * 46);
  });
  curY += Math.max(sealH + 16, 42 + titleLines.length * 46 + 10);

  // 提要
  if (r.s) {
    ctx.font = `18px ${kaiFont}`;
    ctx.fillStyle = '#5c4735';
    const sumLines = wrapLines(ctx, r.s, W - padX * 2, 3);
    sumLines.forEach((ln, i) => {
      ctx.fillText(ln, padX, curY + 18 + i * 27);
    });
    curY += sumLines.length * 27 + 16;
  }

  // 4. 时 · 地 · 传闻结构化考据栏
  const pl = (r.pl != null && r.pl >= 0) ? DB.placeById[r.pl] : null;
  const placeDesc = pl
    ? `${pl.name}${pl.ow ? '（幽冥／仙鄉虛境）' : (pl.modern ? ' · 今' + pl.modern : '')}`
    : '原文未明言主地點';
  const hubPlace = (DB.writing && DB.writing.collectHub && DB.writing.collectHub[r.ec || r.c]) || '';
  let infDesc = '原文未標講述人（洪邁直書所聞' + (hubPlace ? ` · 成書於${hubPlace}` : '') + '）';
  if (r.inf) {
    const chain = [...new Set((r.inf.ch || []).filter(Boolean))];
    const chainStr = (chain.length ? chain.join(' → ') : (r.inf.t || '佚名')) + ' → 洪邁';
    infDesc = chainStr + (r.inf.md ? `（${r.inf.md}）` : '') + (hubPlace ? ` · 成書於${hubPlace}` : '');
  }

  const metaBoxH = 114;
  roundRect(ctx, padX, curY, W - padX * 2, metaBoxH, 8);
  ctx.fillStyle = '#fcf8ee'; ctx.fill();
  ctx.strokeStyle = '#cbb795'; ctx.lineWidth = 1.2; ctx.stroke();

  const metaRows = [
    ['事件年代', timeText(r, true)],
    ['歷史空間', placeDesc],
    ['傳聞來歷', infDesc],
  ];
  metaRows.forEach(([k, v], idx) => {
    const ry = curY + 30 + idx * 33;
    ctx.font = `700 14px ${serifFont}`;
    ctx.fillStyle = '#8b7358';
    ctx.fillText(k, padX + 18, ry);
    ctx.font = `500 15.5px ${serifFont}`;
    ctx.fillStyle = '#2d2118';
    const vLines = wrapLines(ctx, v, W - padX * 2 - 114, 1);
    ctx.fillText(vLines[0] || '', padX + 98, ry);
  });
  curY += metaBoxH + 16;

  // 5. 事件 · 采录 · 成书生命线绘制
  const lifeBoxH = 92;
  roundRect(ctx, padX, curY, W - padX * 2, lifeBoxH, 8);
  ctx.fillStyle = 'rgba(252, 248, 238, 0.78)'; ctx.fill();
  ctx.strokeStyle = '#d5c4a4'; ctx.lineWidth = 1; ctx.stroke();

  ctx.font = `700 12.5px ${serifFont}`;
  ctx.fillStyle = '#8a7358';
  ctx.fillText('【事件 · 采錄 · 成書生命線】', padX + 14, curY + 21);

  const bk = bookYearOf(r);
  const axisL = padX + 34, axisR = W - padX - 34, axisY = curY + 62;
  const minEv = r.tm ? r.tm[0] : 1080;
  const y0 = Math.min(1060, minEv - 8), y1 = 1204;
  const mapX = (y) => axisL + (Math.min(y1, Math.max(y0, y)) - y0) / (y1 - y0) * (axisR - axisL);
  const cCol = collectColor(r.ec || r.c);

  ctx.strokeStyle = '#c8b592'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(axisL, axisY); ctx.lineTo(axisR, axisY); ctx.stroke();
  const tStep = (y1 - y0) > 160 ? 25 : 20;
  ctx.font = `500 11px ${serifFont}`; ctx.fillStyle = '#927f67';
  for (let yy = Math.ceil(y0 / tStep) * tStep; yy <= 1200; yy += tStep) {
    const xx = mapX(yy);
    ctx.beginPath(); ctx.moveTo(xx, axisY - 3); ctx.lineTo(xx, axisY + 4); ctx.stroke();
    ctx.fillText(String(yy), xx - 13, axisY + 18);
  }

  let evMid = null;
  if (r.tm) {
    const [a, b] = r.tm;
    evMid = (a + b) / 2;
    if (a === b) {
      const ex = mapX(a);
      ctx.beginPath(); ctx.arc(ex, axisY, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = r.ti ? '#fcf8ee' : cCol; ctx.fill();
      ctx.strokeStyle = cCol; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.font = `700 12px ${serifFont}`; ctx.fillStyle = '#5f4932';
      ctx.fillText(`事件 ${a}`, Math.max(axisL, Math.min(axisR - 72, ex - 24)), axisY - 12);
    } else {
      const xa = mapX(a), xb = Math.max(xa + 8, mapX(b));
      roundRect(ctx, xa, axisY - 4.5, xb - xa, 9, 4);
      ctx.fillStyle = cCol + '44'; ctx.fill();
      ctx.strokeStyle = cCol; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = `700 12px ${serifFont}`; ctx.fillStyle = '#5f4932';
      ctx.fillText(`${a}–${b}`, Math.max(axisL, Math.min(axisR - 80, (xa + xb) / 2 - 28)), axisY - 12);
    }
  } else {
    ctx.font = `12px ${serifFont}`; ctx.fillStyle = '#9a8870';
    ctx.fillText('事件年代留白未定', axisL + 4, axisY - 11);
  }
  if (bk) {
    const bxPos = mapX(bk.y);
    ctx.strokeStyle = '#2b6b67'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bxPos, axisY - 10); ctx.lineTo(bxPos, axisY + 9); ctx.stroke();
    ctx.font = `700 12px ${serifFont}`; ctx.fillStyle = '#2b6b67';
    const bLbl = `${r.ec || r.c} ${bk.y}`;
    ctx.fillText(bLbl, Math.min(axisR - ctx.measureText(bLbl).width, bxPos - 18), axisY - 13);
    if (evMid != null && bk.y >= r.tm[0]) {
      const ex = mapX(evMid);
      ctx.save();
      ctx.strokeStyle = cCol; ctx.lineWidth = 1.4; ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(ex, axisY);
      ctx.quadraticCurveTo((ex + bxPos) / 2, axisY - 28, bxPos, axisY);
      ctx.stroke();
      ctx.restore();
    }
  }
  curY += lifeBoxH + 18;

  // 6. 宋刻乌丝栏原文摘录区
  const footerY = H - 186;
  const origBoxH = Math.max(190, footerY - curY - 18);
  roundRect(ctx, padX, curY, W - padX * 2, origBoxH, 8);
  ctx.fillStyle = '#fffdf7'; ctx.fill();
  ctx.strokeStyle = '#bda780'; ctx.lineWidth = 1.4; ctx.stroke();
  roundRect(ctx, padX + 4, curY + 4, W - padX * 2 - 8, origBoxH - 8, 5);
  ctx.strokeStyle = 'rgba(189, 167, 128, 0.4)'; ctx.lineWidth = 1; ctx.stroke();

  // 淡淡竖向乌丝界栏底纹
  ctx.strokeStyle = 'rgba(189, 167, 128, 0.16)';
  ctx.lineWidth = 1;
  for (let vx = padX + 48; vx < W - padX - 24; vx += 44) {
    ctx.beginPath(); ctx.moveTo(vx, curY + 42); ctx.lineTo(vx, curY + origBoxH - 14); ctx.stroke();
  }

  ctx.font = `700 13px ${serifFont}`;
  ctx.fillStyle = '#a63a24';
  ctx.fillText('【原文摘錄】', padX + 18, curY + 28);
  ctx.font = `500 12.5px ${serifFont}`;
  ctx.fillStyle = '#927f67';
  ctx.fillText(`全篇共 ${r.n} 字`, W - padX - 18 - ctx.measureText(`全篇共 ${r.n} 字`).width, curY + 28);

  const excerpt = pickExcerpt(r);
  ctx.font = `500 19.5px ${serifFont}`;
  ctx.fillStyle = '#241c15';
  const lineH = 34;
  const maxOrigLines = Math.max(3, Math.floor((origBoxH - 62) / lineH));
  const origLines = wrapLines(ctx, excerpt, W - padX * 2 - 44, maxOrigLines);
  origLines.forEach((ln, idx) => {
    ctx.fillText(ln, padX + 22, curY + 64 + idx * lineH);
  });

  // 7. 底栏：分享说明 + 纯前端二维码
  ctx.strokeStyle = '#cbb795';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padX, footerY); ctx.lineTo(W - padX, footerY); ctx.stroke();

  const qr = encodeQR(shareUrl);
  const qrBoxSize = 118;
  const qrX = W - padX - qrBoxSize, qrY = footerY + 14;
  roundRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 6);
  ctx.fillStyle = '#fffdf8'; ctx.fill();
  ctx.strokeStyle = '#bda780'; ctx.lineWidth = 1.2; ctx.stroke();

  const quiet = 8;
  const cell = (qrBoxSize - quiet * 2) / qr.size;
  ctx.fillStyle = '#241c15';
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (qr.modules[row][col]) {
        const px = qrX + quiet + col * cell;
        const py = qrY + quiet + row * cell;
        ctx.fillRect(px, py, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  const footMaxW = qrX - padX - 22;
  ctx.font = `700 20px ${kaiFont}`;
  ctx.fillStyle = '#2b1e15';
  ctx.fillText('洪邁與他的志異時代', padX, footerY + 42);
  ctx.font = `500 14px ${serifFont}`;
  ctx.fillStyle = '#6c5844';
  ctx.fillText('掃碼在宋代歷史輿圖與三層年表中定位本篇，', padX, footerY + 70);
  ctx.fillText('查閱全文證據高亮、傳聞網絡與人物 CBDB 仕履。', padX, footerY + 94);

  ctx.font = `12px "Segoe UI","PingFang SC",sans-serif`;
  ctx.fillStyle = '#8e7b64';
  const urlLines = wrapLines(ctx, shareUrl, footMaxW, 1);
  ctx.fillText(urlLines[0] || shareUrl, padX, footerY + 122);

  return canvas;
}

// ================================================================ 3. 故事签预览与一键导出弹窗
export async function openStoryPosterModal(storyId) {
  const r = DB.byId.get(storyId);
  if (!r) return;
  await ensureStoryText(r);

  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  const defaultBase = SITE_CONFIG.publicBaseUrl || '';

  showModal(`
    <button class="mclose" title="關閉">×</button>
    <h3>古籍豎版「故事籤」分享海報 · 《${esc(r.t)}》</h3>
    <div class="poster-layout">
      <div>
        <img id="posterImg" class="poster-preview" alt="故事籤預覽">
      </div>
      <div style="display:flex;flex-direction:column;gap:12px">
        <div style="font-size:13.5px;color:var(--ink-2);line-height:1.8">
          已為《<b>${esc(r.t)}</b>》（${esc(r.c)} · ${esc(r.j)}）排版生成超清豎版分享圖（1900×2850 PNG），內嵌個人朱砂花押鈐印、三層年代與歷史空間考據、記憶距離生命線、原文摘錄及直達二維碼。
        </div>
        ${(isLocal && !defaultBase) ? `
        <div class="fb-summary">
          <label style="font-weight:700;display:block;margin-bottom:4px">公開網域前綴（選填 · 當前為本機預覽）</label>
          <input id="posterBaseInput" type="url" placeholder="例如 https://hongmai-world.pages.dev" style="width:100%;border:1px solid var(--line-2);background:#fffcf5;border-radius:4px;padding:6px 9px;font-size:13px">
          <div style="font-size:11.5px;color:var(--muted);margin-top:4px">填入部署至 Cloudflare Pages 後的公開網址，海報右下角二維碼將即時重繪為外網可掃碼連結。</div>
        </div>` : ''}
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
          <button class="btn accent" id="posterDownload">⬇ 下載高清 PNG 海報</button>
          <button class="btn ghost" id="posterCopyImg">複製圖片至剪貼簿</button>
          <button class="btn ghost" id="posterCopyUrl">複製本篇直達網址</button>
        </div>
        <div id="posterMsg" style="font-size:12.5px;color:var(--teal);min-height:18px"></div>
      </div>
    </div>
  `);

  const modal = document.getElementById('modal');
  modal.querySelector('.mclose').onclick = () => { modal.classList.add('hidden'); modal.innerHTML = ''; };

  const imgEl = modal.querySelector('#posterImg');
  const msgEl = modal.querySelector('#posterMsg');
  const baseInput = modal.querySelector('#posterBaseInput');
  let latestCanvas = null;
  let currentShareUrl = buildShareUrl(r.id, defaultBase);

  async function refreshPoster(customBase) {
    currentShareUrl = buildShareUrl(r.id, customBase);
    latestCanvas = await drawStoryPosterCanvas(r, currentShareUrl);
    imgEl.src = latestCanvas.toDataURL('image/png');
  }

  await refreshPoster(defaultBase);

  let timer = null;
  if (baseInput) {
    baseInput.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refreshPoster(baseInput.value.trim()), 260);
    };
  }

  modal.querySelector('#posterDownload').onclick = () => {
    if (!latestCanvas) return;
    const a = document.createElement('a');
    const safeTitle = (r.t || r.id).replace(/[\\/:*?"<>|\s]+/g, '_');
    a.download = `洪邁故事籤_${r.c}_${safeTitle}.png`;
    a.href = latestCanvas.toDataURL('image/png');
    a.click();
    msgEl.textContent = '✓ 已開始下載高清 PNG 故事籤。';
  };

  modal.querySelector('#posterCopyImg').onclick = async () => {
    if (!latestCanvas || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
      msgEl.textContent = '當前瀏覽器不支援直接寫入圖片剪貼簿，請點擊左側「下載高清 PNG 海報」或右鍵另存圖片。';
      return;
    }
    latestCanvas.toBlob(async (blob) => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        msgEl.textContent = '✓ 海報圖片已複製至剪貼簿，可直接貼上至微信、社群或簡報中！';
      } catch (err) {
        msgEl.textContent = '瀏覽器限制剪貼簿寫入，請點擊「下載高清 PNG 海報」。';
      }
    }, 'image/png');
  };

  modal.querySelector('#posterCopyUrl').onclick = async () => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(currentShareUrl);
      msgEl.textContent = `✓ 已複製直達連結：${currentShareUrl}`;
    }
  };
}
