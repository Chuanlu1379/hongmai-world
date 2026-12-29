// timeline.js (v3.1) — 零矢量描边(Zero-Stroke)单张合并精灵图集 + 预烘焙弧线纹理 + 颜色分组零状态切换 + 全浏览器平滑惯性缩放引擎
import {
  DB, state, filteredStories, collectColor, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, timeText, timeTierLabel, miniStoryHTML, bindStoryLinks, closeModal, showModal,
  BOOK_YEAR, syncUrlState, zh,
} from './core.js?v=3.1';

const MIN_DOMAIN_Y = 960, MAX_DOMAIN_Y = 1204, TOTAL_SPAN = MAX_DOMAIN_Y - MIN_DOMAIN_Y;
const TAU = Math.PI * 2;
const SERIF = '"Noto Serif TC","Noto Serif SC","Songti SC","SimSun",serif';

function hashUnit(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
  return ((h >>> 0) % 10000) / 10000;
}

// 单张合并精灵图集 (Single Sprite Atlas)：将全部颜色的实心圆、空心环、早期点、仕履点打包进同一张小纹理，彻底消除多 Canvas 切换导致的 GPU 纹理绑定开销！
const SPRITE_BOX = 12; // CSS px
let atlasCanvas = null;
let atlasDpr = 0;
const atlasMap = new Map(); // `${col}|${kind}` -> sx (physical px in atlasCanvas)

function buildSpriteAtlas(colors, dpr) {
  const kinds = ['solid', 'hollow', 'early'];
  const entries = [];
  for (const col of colors) {
    for (const k of kinds) entries.push([`${col}|${k}`, col, k]);
  }
  entries.push(['#2e6f6c|life', '#2e6f6c', 'life']);

  const cell = Math.round(SPRITE_BOX * dpr);
  atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = cell * entries.length;
  atlasCanvas.height = cell;
  atlasDpr = dpr;
  atlasMap.clear();

  const c = atlasCanvas.getContext('2d');
  const mid = SPRITE_BOX * 0.5;
  entries.forEach(([key, col, kind], idx) => {
    const ox = idx * cell;
    atlasMap.set(key, ox);
    c.save();
    c.translate(ox, 0);
    c.scale(dpr, dpr);
    c.beginPath();
    if (kind === 'solid') {
      c.arc(mid, mid, 3.6, 0, TAU);
      c.fillStyle = col; c.fill();
      c.strokeStyle = '#fbf2df'; c.lineWidth = 0.85; c.stroke();
    } else if (kind === 'hollow') {
      c.arc(mid, mid, 3.6, 0, TAU);
      c.fillStyle = '#fbf6e9'; c.fill();
      c.strokeStyle = col; c.lineWidth = 1.65; c.stroke();
    } else if (kind === 'early') {
      c.arc(mid, mid, 2.6, 0, TAU);
      c.fillStyle = col; c.fill();
    } else if (kind === 'life') {
      c.arc(mid, mid, 4.2, 0, TAU);
      c.fillStyle = '#f6efdd'; c.fill();
      c.strokeStyle = '#2e6f6c'; c.lineWidth = 2.0; c.stroke();
    }
    c.restore();
  });
}

export function renderTimeline(stage, ctx) {
  let domY0 = 1076, domY1 = 1204;
  let targetY0 = domY0, targetY1 = domY1;

  stage.innerHTML = `<div id="tlwrap">
    <div class="tl-controls">
      <button class="play-btn" id="tlplay">▶ 播放</button>
      <div class="tl-year" id="tlyear">—</div>
      <div class="seg" id="tlmode">
        <button data-m="group" class="${state.tlColorMode === 'group' ? 'on' : ''}">按編次著色</button>
        <button data-m="motif" class="${state.tlColorMode === 'motif' ? 'on' : ''}">按類型著色</button>
        <button data-m="tier" class="${state.tlColorMode === 'tier' ? 'on' : ''}">按紀年層級</button>
      </div>
      <label style="font-size:12.5px;cursor:pointer"><input type="checkbox" id="tlinf" ${state.tlShowInferred ? 'checked' : ''}> 含間接考訂</label>
      <label style="font-size:12.5px;cursor:pointer"><input type="checkbox" id="tlbnd" ${state.tlShowBounded ? 'checked' : ''}> 含生卒／成書約束區間</label>
      <label style="font-size:12.5px;cursor:pointer"><input type="checkbox" id="tlarcs" ${state.tlShowArcs ? 'checked' : ''}> 記憶距離弧線</label>
      <div class="seg" title="縮放年代視野（觸屏／桌面皆可）">
        <button id="tlzin" type="button">＋ 放大年代</button>
        <button id="tlzout" type="button">－ 放寬</button>
      </div>
      <button class="linkbtn" id="tlzoomreset" title="恢復 1076–1204 預設視野">重置視野</button>
      <span class="tl-note">滾輪縮放、按住左右拖拽平移；點擊圓點或區間橫條打開故事卡。</span>
    </div>
    <div class="tl-dist">
      <div class="tl-dist-head">
        <b style="color:var(--ink);font-size:13px;letter-spacing:.08em">編次分布</b>
        <span style="font-size:12px;color:var(--muted)">（重出與異文簇依文本內證歸入初記之編，每簇只計一次）</span>
      </div>
      <svg id="distsvg"></svg>
    </div>
    <div id="tlscroll"><canvas id="tlcanvas"></canvas></div>
    <div class="tl-feed" id="tlfeed"></div>
    <div class="tl-unknown" id="tlunknown" title="點擊查看年代不詳的故事"></div>
  </div>`;

  const wrap = stage.querySelector('#tlwrap');
  const scroll = stage.querySelector('#tlscroll');
  const W = Math.max(760, (scroll.clientWidth || 1200) - 32);
  const availH = (scroll.clientHeight || 640) - 12;
  const H = Math.max(460, Math.min(700, availH));
  const scaleY = H / 700;
  const Y = (v) => Math.round(v * scaleY);

  const LY = {
    cardTop: 18,
    histTop: Y(30),
    histH: Math.max(44, Y(62)),
    eraSongY: Y(104),
    eraJinY: Y(121),
    laneTop: Y(156),
    laneH: Math.max(130, Y(182)),
    arcTop: Y(364),
    arcBot: Y(430),
    histY: Y(548),
    lifeY: Y(616),
    axisY: Y(662),
  };

  const M = { l: 72, r: 24 };
  const plotL = M.l + 30, plotR = W - M.r, plotW = plotR - plotL;
  const earlyX = M.l - 6;

  const canvas = stage.querySelector('#tlcanvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const physW = Math.round(W * dpr), physH = Math.round(H * dpr);
  canvas.width = physW;
  canvas.height = physH;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const gScreen = canvas.getContext('2d', { alpha: false });

  // 离屏主底图缓冲（鼠标悬停与播放游标仅做 0.05ms 位图合成）
  const bufCanvas = document.createElement('canvas');
  bufCanvas.width = physW;
  bufCanvas.height = physH;
  const gBuf = bufCanvas.getContext('2d', { alpha: false });

  // 预烘焙全跨度 [960..1204] 记忆距离贝塞尔弧线透明纹理：
  // 三次贝塞尔曲线在水平仿射缩放 x' = a*x + b 下具有精确几何不变性，因此缩放平移时只需一次 GPU drawImage 切片拷贝（0.02ms，零曲线重算！）
  const ARC_TEX_W = 4096;
  const arcCssH = Math.max(24, LY.arcBot - LY.arcTop);
  const arcTexH = Math.round(arcCssH * dpr);
  const arcTexCanvas = document.createElement('canvas');
  arcTexCanvas.width = ARC_TEX_W;
  arcTexCanvas.height = arcTexH;
  const gArcTex = arcTexCanvas.getContext('2d');

  for (const s of DB.stories) {
    if (s._tlY === undefined) s._tlY = hashUnit(s.id);
  }

  const rawBooks = [];
  {
    const mp = new Map();
    for (const [c, b] of Object.entries(BOOK_YEAR)) {
      if (!mp.has(b.y)) mp.set(b.y, []);
      mp.get(b.y).push(c + (b.approx ? '?' : ''));
    }
    for (const [yy, cs] of [...mp.entries()].sort((a, b) => a[0] - b[0])) {
      rawBooks.push({ yy, rawText: `${yy} ${cs.join('·')}` });
    }
  }

  let txtCache = null;
  function rebuildTextCache() {
    gBuf.font = `500 10.5px ${SERIF}`;
    txtCache = {
      songEraLbl: zh('宋年號'),
      jinEraLbl: zh('金年號'),
      laneHeader: zh('事件年代（實心圓＝直接紀年 · 空心環＝間接考訂 · 橫條＝區間／生卒成書約束）'),
      arcHeader: zh('記憶距離（事件中點 → 編纂成書年）'),
      histLbl: zh('時局'),
      lifeLbl: zh('洪邁行迹'),
      eras: DB.timeline.eras.map(e => ({ ...e, tFull: zh(e.n), tShort: zh(e.n.slice(0, 1)) })),
      books: rawBooks.map(b => {
        const t = zh(b.rawText);
        return { yy: b.yy, text: t, w: gBuf.measureText(t).width + 6 };
      }),
      hist: (DB.timeline.hist || []).map(h => ({ ...h, tShort: zh(`${h.y} ${h.label.split(' · ')[0]}`) })),
      life: (DB.timeline.life || []).map(l => ({ ...l, tFull: zh(`${l.y} ${l.label}`) })),
      preSuffix: zh('前'),
      unitSuffix: zh('則'),
    };
  }
  rebuildTextCache();

  let rawList = [];
  let list = [];
  let exactStories = [];
  let rangeStories = [];
  let arcPool = [];

  const YEAR_OFFSET = 900, YEAR_LEN = 320;
  const exactArr = new Float64Array(YEAR_LEN);
  const rangeArr = new Float64Array(YEAR_LEN);

  let baseDirty = true;
  let bufValid = false;
  let isMoving = false;
  let idleSnapTimer = 0;
  let zoomRafId = 0;
  let focusId = null;
  let hoveredHit = null;
  let playing = false, cursorVisible = false, rafPlayId = null, playYear = domY0;
  let playStart = 0, playFrom = domY0, lastFeedYr = -1;
  let paintPending = false;
  let destroyed = false;

  // 构建全颜色合并精灵图集（仅一次）
  const allPossibleColors = new Set([
    ...Object.values(MOTIF_COLORS),
    '#a8402a', '#b3542c', '#9c3d25', '#b85a3a', '#b8862f', '#3f5a82', '#75487a', '#857e70', '#2e6f6c', '#c08826', '#8a7a66',
  ]);
  for (const s of DB.stories) allPossibleColors.add(collectColor(s.ec || s.c));
  if (!atlasCanvas || atlasDpr !== dpr) buildSpriteAtlas(allPossibleColors, dpr);
  const sprCell = Math.round(SPRITE_BOX * dpr);
  const lifeSx = atlasMap.get('#2e6f6c|life') || 0;

  function computeColor(r) {
    if (state.tlColorMode === 'motif') return MOTIF_COLORS[(r.m || [])[0]] || '#8a7a66';
    if (state.tlColorMode === 'tier') {
      if (r.ti === 2) return '#3f5a82';
      if (r.ti === 1) return '#c08826';
      return '#a8402a';
    }
    return collectColor(r.ec || r.c);
  }

  function bindStorySprites(r) {
    const col = computeColor(r);
    r._col = col;
    if (r.tm && r.tm[0] === r.tm[1]) {
      r._sx = atlasMap.get(`${col}|${r.ti ? 'hollow' : 'solid'}`) ?? 0;
    }
    r._sxEarly = atlasMap.get(`${col}|early`) ?? 0;
  }

  function bakeArcTexture() {
    gArcTex.clearRect(0, 0, ARC_TEX_W, arcTexH);
    if (!arcPool.length) return;
    gArcTex.save();
    gArcTex.globalAlpha = 0.16;
    gArcTex.lineWidth = 1.35;
    const midY = arcTexH * 0.5;
    // 逐条独立 beginPath->stroke（仅在数据/配色切换时运行一次，避免 Direct2D 大复合路径 O(N^2) 剖分！）
    for (let i = 0; i < arcPool.length; i++) {
      const r = arcPool[i];
      const x1 = ((r._midY - MIN_DOMAIN_Y) / TOTAL_SPAN) * ARC_TEX_W;
      const x2 = ((r._bookY - MIN_DOMAIN_Y) / TOTAL_SPAN) * ARC_TEX_W;
      if (x1 < 0 && x2 < 0) continue;
      gArcTex.strokeStyle = r._col;
      gArcTex.beginPath();
      gArcTex.moveTo(x1, 0);
      gArcTex.bezierCurveTo(x1, midY, x2, midY, x2, arcTexH);
      gArcTex.stroke();
    }
    gArcTex.restore();
  }

  function sortRangePool() {
    rangeStories.sort((a, b) => (a._col < b._col ? -1 : a._col > b._col ? 1 : (a.ti || 0) - (b.ti || 0)));
  }

  function refreshItemColors() {
    for (let i = 0; i < exactStories.length; i++) bindStorySprites(exactStories[i]);
    exactStories.sort((a, b) => a._sx - b._sx);
    for (let i = 0; i < rangeStories.length; i++) bindStorySprites(rangeStories[i]);
    sortRangePool();
    bakeArcTexture();
  }

  function activeDatedFilter(r) {
    if (!r.tm) return true;
    if (r.ti === 1 && !state.tlShowInferred) return false;
    if (r.ti === 2 && !state.tlShowBounded) return false;
    return true;
  }

  function prepPools() {
    exactArr.fill(0);
    rangeArr.fill(0);
    exactStories = [];
    rangeStories = [];

    const laneInner = LY.laneH - 14;
    const laneBase = LY.laneTop + 7;

    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!r.tm) continue;
      r._yl = Math.round(laneBase + r._tlY * laneInner);
      bindStorySprites(r);
      const [a, b] = r.tm;
      if (a === b) {
        exactStories.push(r);
        const idx = a - YEAR_OFFSET;
        if (idx >= 0 && idx < YEAR_LEN) exactArr[idx] += 1;
      } else {
        rangeStories.push(r);
        const w = 1 / (b - a + 1);
        const ya = Math.max(YEAR_OFFSET, a), yb = Math.min(YEAR_OFFSET + YEAR_LEN - 1, b);
        for (let yy = ya; yy <= yb; yy++) rangeArr[yy - YEAR_OFFSET] += w;
      }
    }

    exactStories.sort((a, b) => a._sx - b._sx);
    sortRangePool();
    const cands = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r.tm && r.ti !== 2 && r.b === 'yjz' && BOOK_YEAR[r.ec || r.c]) {
        r._bookY = BOOK_YEAR[r.ec || r.c].y;
        r._midY = Math.max(MIN_DOMAIN_Y, (r.tm[0] + r.tm[1]) * 0.5);
        cands.push(r);
      }
    }
    const step = Math.max(1, Math.ceil(cands.length / 850));
    arcPool = step === 1 ? cands : cands.filter((_, i) => i % step === 0);
    bakeArcTexture();
  }

  function schedulePaint() {
    if (paintPending || destroyed) return;
    paintPending = true;
    requestAnimationFrame(paintFrame);
  }

  // 帧率无关(60Hz/120Hz/144Hz 自适应)平滑惯性缩放驱动器：彻底消除机械滚轮阶跃感与跨浏览器行滚动差异
  let lastZoomTs = 0;
  let zoomSharpness = 20;
  function startSmoothZoomLoop(sharpness = 20) {
    zoomSharpness = sharpness;
    if (zoomRafId || destroyed) return;
    lastZoomTs = 0;
    const tick = (now) => {
      zoomRafId = 0;
      if (destroyed) return;
      const dt = lastZoomTs ? Math.min(0.05, Math.max(0.002, (now - lastZoomTs) / 1000)) : (1 / 120);
      lastZoomTs = now;
      const d0 = targetY0 - domY0, d1 = targetY1 - domY1;
      if (Math.abs(d0) < 0.02 && Math.abs(d1) < 0.02) {
        isMoving = false;
        domY0 = targetY0; domY1 = targetY1;
        baseDirty = true;
        if (!playing) { playYear = Math.round(domY0); updateYearDisplay(playYear); }
        paintFrame();
        return;
      }
      isMoving = true;
      const alpha = 1 - Math.exp(-zoomSharpness * dt);
      domY0 += d0 * alpha;
      domY1 += d1 * alpha;
      baseDirty = true;
      paintFrame();
      zoomRafId = requestAnimationFrame(tick);
    };
    zoomRafId = requestAnimationFrame(tick);
  }

  function fillHollowRect(g, x, y, w, h) {
    g.fillRect(x, y, w, 1);
    g.fillRect(x, y + h - 1, w, 1);
    g.fillRect(x, y, 1, h);
    g.fillRect(x + w - 1, y, 1, h);
  }

  // ================================================================ 零 stroke() 底图绘制（直接绘制到目标上下文 g，运动帧省去 15MB 离屏双拷！）
  function paintBaseTo(g) {
    const tc = txtCache;
    const earlyCutoff = Math.ceil(domY0 + 2);
    const span = domY1 - domY0;
    const invSpan = plotW / span;
    const halfSpr = SPRITE_BOX * 0.5;

    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 底板与外框（纯 fillRect，零 stroke）
    g.fillStyle = '#f6efdd';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#d9c9aa';
    fillHollowRect(g, 12, LY.cardTop, W - 24, H - LY.cardTop - 10);

    // ---------- 1. 双层直方图 ----------
    const histTop = LY.histTop, histH = LY.histH, histBot = histTop + histH;
    const yStartInt = Math.max(YEAR_OFFSET, earlyCutoff);
    const yEndInt = Math.min(YEAR_OFFSET + YEAR_LEN - 1, Math.floor(domY1));
    let maxC = 1;
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const tot = exactArr[yy - YEAR_OFFSET] + rangeArr[yy - YEAR_OFFSET];
      if (tot > maxC) maxC = tot;
    }

    g.font = `500 9.5px ${SERIF}`;
    g.textAlign = 'right';
    for (const v of [0.25, 0.5, 0.75, 1]) {
      const yy = Math.round(histBot - histH * v);
      g.fillStyle = '#e4d6bb';
      g.fillRect(plotL, yy, plotW, 1);
      g.fillStyle = '#9a8870';
      g.fillText(String(Math.round(maxC * v)), plotL - 6, yy + 3);
    }

    const bw = Math.max(1.8, plotW / Math.max(10, span) - 1.5);
    const halfBw = bw * 0.5;
    const scaleH = histH / maxC;

    g.fillStyle = 'rgba(176, 71, 46, 0.84)';
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const ex = exactArr[yy - YEAR_OFFSET];
      if (ex > 0) {
        const hEx = ex * scaleH;
        g.fillRect(plotL + (yy - domY0) * invSpan - halfBw, histBot - hEx, bw, hEx);
      }
    }
    g.fillStyle = 'rgba(213, 176, 117, 0.68)';
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const rd = rangeArr[yy - YEAR_OFFSET];
      if (rd > 0) {
        const ex = exactArr[yy - YEAR_OFFSET];
        const hRd = rd * scaleH;
        g.fillRect(plotL + (yy - domY0) * invSpan - halfBw, histBot - (ex * scaleH + hRd), bw, hRd);
      }
    }

    // ---------- 2. 宋／金双轨年号带 ----------
    const eraSongY = LY.eraSongY, eraJinY = LY.eraJinY;
    g.textAlign = 'center';
    for (let i = 0; i < tc.eras.length; i++) {
      const e = tc.eras[i];
      if (e.y2 < domY0 || e.y1 > domY1) continue;
      const a = plotL + (Math.max(domY0, e.y1) - domY0) * invSpan;
      const b = plotL + (Math.min(domY1, e.y2 + 1) - domY0) * invSpan;
      const w = b - a - 1;
      if (w <= 0.5) continue;
      const isJin = e.p === '金';
      const ey = isJin ? eraJinY : eraSongY;
      const eh = isJin ? 13 : 15;
      g.fillStyle = isJin ? 'rgba(63, 90, 130, 0.13)' : (e.y1 < 1127 ? 'rgba(184, 134, 47, 0.17)' : 'rgba(168, 64, 42, 0.17)');
      g.fillRect(a, ey, w, eh);
      if (w > 24) {
        g.font = `600 ${isJin ? '9.5' : '10.5'}px ${SERIF}`;
        g.fillStyle = isJin ? '#34507a' : (e.y1 < 1127 ? '#7a5514' : '#8a3320');
        g.fillText(e.tFull, (a + b) * 0.5, ey + eh - 3.5);
      } else if (w > 12) {
        g.font = `600 8.5px ${SERIF}`;
        g.fillStyle = isJin ? '#34507a' : '#8a3320';
        g.fillText(e.tShort, (a + b) * 0.5, ey + eh - 3.5);
      }
    }
    g.textAlign = 'left';
    g.font = `600 10px ${SERIF}`;
    g.fillStyle = '#8a3320'; g.fillText(tc.songEraLbl, 16, eraSongY + 11.5);
    g.fillStyle = '#34507a'; g.fillText(tc.jinEraLbl, 16, eraJinY + 10);

    // ---------- 3. 主事件轨道（纯 fillRect 横条 + 纯 drawImage 圆点精灵！） ----------
    const laneTop = LY.laneTop, laneH = LY.laneH;
    g.font = `500 11.5px ${SERIF}`;
    g.fillStyle = '#8a7963';
    g.fillText(tc.laneHeader, 16, laneTop - 7);

    const stepGrid = span <= 40 ? 2 : (span <= 75 ? 5 : 10);
    g.fillStyle = '#e3d5ba';
    for (let yy = Math.ceil(earlyCutoff / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      g.fillRect(Math.round(plotL + (yy - domY0) * invSpan), laneTop - 4, 1, laneH + 8);
    }
    g.fillStyle = '#d5c5a5';
    g.fillRect(earlyX + 28, laneTop - 4, 1, laneH + 8);

    let earlyCount = 0;

    // 3a) 区间横条（按 颜色+层级 预排序分组：1000 条横条仅 ~12 次 fillStyle/globalAlpha 切换，纯 fillRect 硬件轴对齐矩形，0 stroke / 0 path！）
    const nRange = rangeStories.length;
    let rgIdx = 0;
    while (rgIdx < nRange) {
      const head = rangeStories[rgIdx];
      const grpCol = head._col;
      const grpTi = head.ti || 0;
      const hh = grpTi === 2 ? 4 : 6;
      let endIdx = rgIdx;
      while (endIdx < nRange && rangeStories[endIdx]._col === grpCol && (rangeStories[endIdx].ti || 0) === grpTi) {
        endIdx++;
      }

      // 第一遍：早于视野左界的收入折叠桶，视野内的合批填充底色
      g.fillStyle = grpCol;
      g.globalAlpha = grpTi === 2 ? 0.16 : 0.27;
      for (let i = rgIdx; i < endIdx; i++) {
        const r = rangeStories[i];
        const a = r.tm[0], b = r.tm[1];
        if (b < earlyCutoff) {
          const cx = earlyX + 2 + (earlyCount % 3) * 9;
          const cy = laneTop + 34 + (earlyCount % 32) * 4.2;
          earlyCount++;
          g.globalAlpha = 1;
          g.drawImage(atlasCanvas, r._sxEarly, 0, sprCell, sprCell, cx - halfSpr, cy - halfSpr, SPRITE_BOX, SPRITE_BOX);
          g.globalAlpha = grpTi === 2 ? 0.16 : 0.27;
          r._visW = 0;
          continue;
        }
        if (a > domY1) { r._visW = 0; continue; }
        const xa = Math.round(plotL + (Math.max(earlyCutoff, a) - domY0) * invSpan);
        const xb = Math.max(xa + 5, Math.round(plotL + (Math.min(domY1, b) - domY0) * invSpan));
        const w = xb - xa;
        const yy = Math.round(r._yl - hh * 0.5);
        r._visX = xa; r._visY = yy; r._visW = w;
        g.fillRect(xa, yy, w, hh);
      }

      // 第二遍：同一颜色组一次性描出 1px 锐利边框（零颜色状态切换）
      g.globalAlpha = 0.78;
      for (let i = rgIdx; i < endIdx; i++) {
        const r = rangeStories[i];
        const w = r._visW;
        if (!w) continue;
        const xa = r._visX, yy = r._visY;
        g.fillRect(xa, yy, w, 1);
        g.fillRect(xa, yy + hh - 1, w, 1);
        g.fillRect(xa, yy, 1, hh);
        g.fillRect(xa + w - 1, yy, 1, hh);
      }
      rgIdx = endIdx;
    }
    g.globalAlpha = 1;

    // 3b) 精确年圆点（单张合并图集 atlasCanvas 贴图，0 纹理切换 / 0 arc / 0 stroke！）
    for (let i = 0; i < exactStories.length; i++) {
      const r = exactStories[i];
      const a = r.tm[0];
      if (a < earlyCutoff) {
        const cx = earlyX + 2 + (earlyCount % 3) * 9;
        const cy = laneTop + 34 + (earlyCount % 32) * 4.2;
        earlyCount++;
        g.drawImage(atlasCanvas, r._sxEarly, 0, sprCell, sprCell, cx - halfSpr, cy - halfSpr, SPRITE_BOX, SPRITE_BOX);
        continue;
      }
      if (a > domY1) continue;
      const cx = plotL + (a - domY0) * invSpan;
      g.drawImage(atlasCanvas, r._sx, 0, sprCell, sprCell, cx - halfSpr, r._yl - halfSpr, SPRITE_BOX, SPRITE_BOX);
    }

    g.font = `500 10px ${SERIF}`;
    g.fillStyle = '#9a8870';
    g.fillText(`${earlyCutoff}${tc.preSuffix}`, 16, laneTop + 12);
    g.fillText(`${earlyCount}${tc.unitSuffix}`, 16, laneTop + 25);

    // ---------- 4. 记忆距离弧线（单次 GPU 纹理切片贴图，800 条贝塞尔曲线耗时 0.02ms！） ----------
    const arcTop = LY.arcTop, arcBot = LY.arcBot;
    g.font = `500 11.5px ${SERIF}`;
    g.fillStyle = '#8a7963';
    g.fillText(tc.arcHeader, 16, arcTop - 7);
    g.fillStyle = '#d9c9aa';
    g.fillRect(plotL, arcTop, plotW, 1);
    g.fillStyle = '#9fbab6';
    g.fillRect(plotL, arcBot, plotW, 1);

    if (state.tlShowArcs && arcPool.length) {
      const sx = Math.max(0, ((domY0 - MIN_DOMAIN_Y) / TOTAL_SPAN) * ARC_TEX_W);
      const sw = Math.max(1, Math.min(ARC_TEX_W - sx, (span / TOTAL_SPAN) * ARC_TEX_W));
      g.drawImage(arcTexCanvas, sx, 0, sw, arcTexH, plotL, arcTop, plotW, arcBot - arcTop);
    }

    // 成书年刻度
    const placed = [];
    g.textAlign = 'right';
    g.font = `500 10.5px ${SERIF}`;
    for (let i = 0; i < tc.books.length; i++) {
      const b = tc.books[i];
      if (b.yy < domY0 || b.yy > domY1) continue;
      const tx = Math.round(plotL + (b.yy - domY0) * invSpan);
      g.fillStyle = '#2e6f6c';
      g.fillRect(tx, arcBot - 3, 2, 9);

      let lvl = 0;
      while (lvl <= 7) {
        if (!placed[lvl]) placed[lvl] = [];
        const box0 = tx - 4 - b.w, box1 = tx - 2;
        if (!placed[lvl].some(p => !(box1 < p[0] || box0 > p[1]))) { placed[lvl].push([box0, box1]); break; }
        lvl++;
      }
      const ly = arcBot + 17 + lvl * 14;
      g.fillStyle = 'rgba(159, 186, 182, 0.85)';
      g.fillRect(tx, arcBot + 6, 1, ly - 9 - (arcBot + 6));
      g.fillStyle = '#1f5552';
      g.fillText(b.text, tx - 5, ly);
    }

    // ---------- 5. 时局与洪迈行迹 ----------
    const histY = LY.histY, lifeY = LY.lifeY;
    g.textAlign = 'left';
    g.fillStyle = '#d9c9aa';
    g.fillRect(plotL, histY, plotW, 1);
    g.font = `500 11px ${SERIF}`; g.fillStyle = '#9a8870';
    g.fillText(tc.histLbl, 16, histY + 4);

    g.textAlign = 'center';
    g.font = `500 10px ${SERIF}`;
    for (let i = 0; i < tc.hist.length; i++) {
      const h = tc.hist[i];
      if (h.y < domY0 || h.y > domY1) continue;
      const hx = Math.round(plotL + (h.y - domY0) * invSpan);
      g.fillStyle = '#a8402a';
      g.fillRect(hx - 1, histY - 4, 2, 8);
      if ([1127, 1141, 1161, 1174, 1195].includes(h.y) || span < 55) {
        g.fillStyle = '#8a3320';
        g.fillText(h.tShort, hx, histY - 7);
      }
    }

    if (1202 >= domY0 && 1123 <= domY1) {
      const lx0 = plotL + (Math.max(domY0, 1123) - domY0) * invSpan;
      const lx1 = plotL + (Math.min(domY1, 1202) - domY0) * invSpan;
      g.fillStyle = 'rgba(46, 111, 108, 0.75)';
      g.fillRect(lx0, lifeY - 1.5, Math.max(1, lx1 - lx0), 3);
    }
    g.textAlign = 'left';
    g.font = `600 11.5px ${SERIF}`; g.fillStyle = '#2e6f6c';
    g.fillText(tc.lifeLbl, 16, lifeY + 4);

    let visLifeIdx = 0;
    for (let i = 0; i < tc.life.length; i++) {
      const l = tc.life[i];
      if (l.y < domY0 || l.y > domY1) continue;
      const lx = plotL + (l.y - domY0) * invSpan;
      g.drawImage(atlasCanvas, lifeSx, 0, sprCell, sprCell, lx - halfSpr, lifeY - halfSpr, SPRITE_BOX, SPRITE_BOX);
      if (visLifeIdx % 2 === 0 || span < 70) {
        const yOff = (visLifeIdx % 4 === 0) ? 17 : -10;
        g.font = `500 10px ${SERIF}`; g.fillStyle = '#245a57';
        g.textAlign = l.y > domY1 - 8 ? 'right' : 'center';
        g.fillText(l.tFull, lx, lifeY + yOff);
      }
      visLifeIdx++;
    }

    // ---------- 6. 底部主坐标轴 ----------
    const axisY = LY.axisY;
    g.fillStyle = '#8a7963';
    g.fillRect(plotL, axisY, plotW, 1);
    g.textAlign = 'center';
    g.font = `500 11.5px ${SERIF}`;
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      const xx = Math.round(plotL + (yy - domY0) * invSpan);
      g.fillStyle = '#8a7963';
      g.fillRect(xx, axisY, 1, 6);
      g.fillStyle = '#5b4a3a';
      g.fillText(String(yy), xx, axisY + 19);
    }

    g.restore();
  }

  // ================================================================ 屏幕帧合成：缩放拖拽时直绘屏幕（零双倍缓冲拷贝），静止时缓存供 0.05ms 悬停复用
  function paintFrame() {
    paintPending = false;
    if (destroyed) return;

    if (baseDirty) {
      baseDirty = false;
      paintBaseTo(gScreen);
      if (!isMoving) {
        gBuf.setTransform(1, 0, 0, 1, 0, 0);
        gBuf.drawImage(canvas, 0, 0);
        bufValid = true;
      } else {
        bufValid = false;
        clearTimeout(idleSnapTimer);
        idleSnapTimer = setTimeout(() => {
          if (destroyed || baseDirty || bufValid) return;
          paintBaseTo(gBuf);
          bufValid = true;
        }, 120);
      }
    } else if (bufValid) {
      gScreen.setTransform(1, 0, 0, 1, 0, 0);
      gScreen.drawImage(bufCanvas, 0, 0);
    } else {
      paintBaseTo(gScreen);
      gBuf.setTransform(1, 0, 0, 1, 0, 0);
      gBuf.drawImage(canvas, 0, 0);
      bufValid = true;
    }

    const hovR = hoveredHit && hoveredHit.r;
    const focR = focusId ? DB.byId.get(focusId) : null;
    if (!hovR && !focR && !cursorVisible) return;

    gScreen.save();
    gScreen.setTransform(dpr, 0, 0, dpr, 0, 0);
    const earlyCutoff = Math.ceil(domY0 + 2);
    const invSpan = plotW / (domY1 - domY0);

    if (cursorVisible) {
      const cx = Math.round(plotL + (Math.min(domY1, Math.max(domY0, playYear)) - domY0) * invSpan);
      if (cx < plotR) {
        gScreen.fillStyle = 'rgba(246, 239, 221, 0.78)';
        gScreen.fillRect(cx, LY.laneTop - 4, plotR - cx + 2, LY.laneH + 8);
      }
      gScreen.fillStyle = '#a8402a';
      gScreen.fillRect(cx, LY.cardTop + 6, 2, LY.axisY - LY.cardTop - 6);
    }

    for (const target of [focR, hovR]) {
      if (!target || !target.tm || target._yl === undefined) continue;
      const [a, b] = target.tm;
      if (b < earlyCutoff || a > domY1) continue;
      const col = target._col || computeColor(target);
      if (a === b) {
        const cx = plotL + (a - domY0) * invSpan;
        gScreen.beginPath();
        gScreen.arc(cx, target._yl, 6.2, 0, TAU);
        gScreen.fillStyle = col;
        gScreen.fill();
        gScreen.strokeStyle = '#1f1712';
        gScreen.lineWidth = 2.0;
        gScreen.stroke();
      } else {
        const xa = Math.round(plotL + (Math.max(earlyCutoff, a) - domY0) * invSpan);
        const xb = Math.max(xa + 5, Math.round(plotL + (Math.min(domY1, b) - domY0) * invSpan));
        gScreen.fillStyle = col;
        gScreen.globalAlpha = 0.85;
        gScreen.fillRect(xa, target._yl - 3, xb - xa, 6);
        gScreen.globalAlpha = 1;
        gScreen.fillStyle = '#1f1712';
        fillHollowRect(gScreen, xa - 1, target._yl - 4, xb - xa + 2, 8);
      }
    }
    gScreen.restore();
  }

  function markTip(r) {
    const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
    return `<b>${esc(r.t)}</b> · ${esc(r.c)}${r.ec && r.ec !== r.c ? '（初記歸 ' + esc(r.ec) + '）' : ''}<br><span style="color:#ffd9a8">[${timeTierLabel(r)}]</span> ${esc(timeText(r))}${pl ? ' · ' + esc(pl.name) : ''}${r.s ? '<br>' + esc(r.s) : ''}`;
  }

  // ================================================================ 零分配几何反算拾取
  function hitTest(mx, my) {
    const earlyCutoff = Math.ceil(domY0 + 2);
    const span = domY1 - domY0;
    const invSpan = plotW / span;

    if (my >= LY.histTop && my <= LY.histTop + LY.histH && mx >= plotL - 4 && mx <= plotR + 4) {
      const yy = Math.round(domY0 + ((mx - plotL) / plotW) * span);
      if (yy >= earlyCutoff && yy <= Math.floor(domY1)) {
        const idx = yy - YEAR_OFFSET;
        const ex = exactArr[idx] || 0, rd = rangeArr[idx] || 0;
        if (ex > 0 || rd > 0) {
          return {
            kind: 'hist',
            tip: () => `<b>${yy} 年</b><br>明確繫於本年：<b>${ex}</b> 則<br>區間均攤密度：+${rd.toFixed(1)} 則／年`,
          };
        }
      }
      return null;
    }

    if (my >= LY.laneTop - 8 && my <= LY.laneTop + LY.laneH + 8) {
      let bestDot = null, bestD2 = 49;
      for (let i = exactStories.length - 1; i >= 0; i--) {
        const r = exactStories[i];
        const dy = r._yl - my;
        if (dy > 7 || dy < -7) continue;
        const a = r.tm[0];
        if (a < earlyCutoff || a > domY1) continue;
        const dx = (plotL + (a - domY0) * invSpan) - mx;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) { bestD2 = d2; bestDot = r; }
      }
      if (bestDot) return { kind: 'story', r: bestDot, tip: () => markTip(bestDot) };

      if (mx >= plotL - 3 && mx <= plotR + 3) {
        for (let i = rangeStories.length - 1; i >= 0; i--) {
          const r = rangeStories[i];
          const dy = r._yl - my;
          if (dy > 5.5 || dy < -5.5) continue;
          const [a, b] = r.tm;
          if (b < earlyCutoff || a > domY1) continue;
          const xa = plotL + (Math.max(earlyCutoff, a) - domY0) * invSpan;
          const xb = Math.max(xa + 5, plotL + (Math.min(domY1, b) - domY0) * invSpan);
          if (mx >= xa - 2 && mx <= xb + 2) {
            return { kind: 'story', r, tip: () => markTip(r) };
          }
        }
      }
      return null;
    }

    if (Math.abs(my - LY.lifeY) <= 10) {
      for (const l of (DB.timeline.life || [])) {
        if (l.y < domY0 || l.y > domY1) continue;
        if (Math.abs((plotL + (l.y - domY0) * invSpan) - mx) <= 8) {
          return { kind: 'info', tip: () => `<b>${l.y} 年</b>（洪邁 ${l.y - 1123} 歲）<br>${esc(l.label)}` };
        }
      }
    }
    if (Math.abs(my - LY.histY) <= 9) {
      for (const h of (DB.timeline.hist || [])) {
        if (h.y < domY0 || h.y > domY1) continue;
        if (Math.abs((plotL + (h.y - domY0) * invSpan) - mx) <= 7) {
          return { kind: 'info', tip: () => `<b>${h.y} 年</b><br>${esc(h.label)}` };
        }
      }
    }
    return null;
  }

  // ---------- 鼠标与触屏拖拽平移 ----------
  let dragActive = false, dragMoved = false, dragStartX = 0, dragOrigY0 = 0, dragOrigY1 = 0;

  canvas.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    if (zoomRafId) { cancelAnimationFrame(zoomRafId); zoomRafId = 0; }
    dragActive = true;
    dragMoved = false;
    dragStartX = ev.clientX;
    dragOrigY0 = domY0;
    dragOrigY1 = domY1;
    targetY0 = domY0;
    targetY1 = domY1;
  });

  window.addEventListener('mousemove', onWinMove);
  window.addEventListener('mouseup', onWinUp);

  function onWinMove(ev) {
    if (!dragActive || destroyed) return;
    const dx = ev.clientX - dragStartX;
    if (Math.abs(dx) > 3) dragMoved = true;
    if (!dragMoved) return;
    const span = dragOrigY1 - dragOrigY0;
    let ny0 = dragOrigY0 - (dx / plotW) * span;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    domY0 = ny0; domY1 = ny1;
    targetY0 = ny0; targetY1 = ny1;
    isMoving = true;
    baseDirty = true;
    hideTip();
    schedulePaint();
  }

  function onWinUp() {
    if (dragActive) {
      dragActive = false;
      isMoving = false;
    }
  }

  // 触屏单指横向拖拽支持
  let touchStartX = 0, touchOrigY0 = 0, touchOrigY1 = 0;
  canvas.addEventListener('touchstart', (ev) => {
    if (ev.touches.length === 1) {
      touchStartX = ev.touches[0].clientX;
      touchOrigY0 = domY0;
      touchOrigY1 = domY1;
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (ev) => {
    if (ev.touches.length === 1 && (domY1 - domY0) < TOTAL_SPAN - 2) {
      const dx = ev.touches[0].clientX - touchStartX;
      if (Math.abs(dx) > 6) {
        const span = touchOrigY1 - touchOrigY0;
        let ny0 = touchOrigY0 - (dx / plotW) * span;
        let ny1 = ny0 + span;
        if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
        if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
        domY0 = ny0; domY1 = ny1; targetY0 = ny0; targetY1 = ny1;
        baseDirty = true;
        schedulePaint();
      }
    }
  }, { passive: true });

  let lastCursor = '';
  canvas.addEventListener('mousemove', (ev) => {
    if (dragActive && dragMoved) return;
    const hit = hitTest(ev.offsetX, ev.offsetY);
    const prevR = hoveredHit ? hoveredHit.r : null;
    const nextR = hit ? hit.r : null;
    hoveredHit = hit;
    const wantCur = (hit && hit.kind === 'story') ? 'pointer' : 'grab';
    if (wantCur !== lastCursor) { lastCursor = wantCur; canvas.style.cursor = wantCur; }
    if (prevR !== nextR) schedulePaint();
    if (hit && hit.tip) showTip(hit.tip(), ev);
    else hideTip();
  });

  canvas.addEventListener('mouseleave', () => {
    if (hoveredHit) { hoveredHit = null; schedulePaint(); }
    hideTip();
  });

  canvas.addEventListener('click', (ev) => {
    if (dragMoved) { dragMoved = false; return; }
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
    if (hit && hit.kind === 'story' && !playing) {
      openStory(hit.r.id);
      return;
    }
    if (!hit && !playing && cursorVisible) {
      cursorVisible = false;
      stage.querySelector('#tlfeed').classList.remove('show');
      playYear = Math.round(domY0);
      schedulePaint();
    }
  });

  // ---------- 顶部编次分布 ----------
  function drawDist() {
    const host = stage.querySelector('#distsvg');
    const bw = Math.max(700, (host.parentElement.clientWidth || 900) - 24);
    const Wd = bw, Hd = 104;
    const dsvg = d3.select(host).attr('width', Wd).attr('height', Hd);
    dsvg.selectAll('*').remove();
    const cnt = new Map();
    for (const r of list) {
      const k = r.ec || r.c;
      cnt.set(k, (cnt.get(k) || 0) + 1);
    }
    const cs = DB.meta.collects.map(c => c.c);
    const maxV = Math.max(1, ...cs.map(c => cnt.get(c) || 0));
    const xb = d3.scaleBand().domain(cs).range([4, Wd - 4]).paddingInner(0.18).paddingOuter(0.1);
    const yb = d3.scaleLinear().domain([0, maxV]).range([Hd - 22, 14]);
    dsvg.append('line').attr('x1', 4).attr('x2', Wd - 4).attr('y1', Hd - 22).attr('y2', Hd - 22).attr('stroke', '#c9b898');
    dsvg.selectAll('rect').data(cs).join('rect')
      .attr('x', c => xb(c)).attr('y', c => yb(cnt.get(c) || 0)).attr('width', xb.bandwidth()).attr('height', c => Hd - 22 - yb(cnt.get(c) || 0))
      .attr('fill', c => collectColor(c)).attr('opacity', .82).attr('rx', 1.5)
      .on('mousemove', (e, c) => showTip(`<b>${esc(c)}</b> · ${cnt.get(c) || 0} 則`, e)).on('mouseleave', hideTip);
    dsvg.selectAll('text.lab').data(cs).join('text').attr('class', 'lab').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', Hd - 8).attr('font-size', 10).attr('text-anchor', 'middle').attr('fill', '#5b4a3a')
      .text(c => zh(c.replace('容齋', '').replace('三志', '三').replace('隨筆', '隨').replace('續筆', '續').replace('三筆', '三').replace('四筆', '四').replace('五筆', '五')));
    dsvg.selectAll('text.val').data(cs).join('text').attr('class', 'val').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', c => yb(cnt.get(c) || 0) - 3).attr('font-size', 9.5).attr('text-anchor', 'middle').attr('fill', '#6b563c').text(c => cnt.get(c) || '');
  }

  // ---------- 播放 ----------
  function updateYearDisplay(y) {
    const yr = Math.round(y);
    const el = stage.querySelector('#tlyear');
    const era = DB.timeline.eras.find(e => yr >= e.y1 && yr <= e.y2 && e.p !== '金') || DB.timeline.eras.find(e => yr >= e.y1 && yr <= e.y2);
    const age = yr >= 1123 && yr <= 1202 ? `洪邁 ${yr - 1123} 歲` : '';
    const stg = ((DB.writing && DB.writing.stages) || []).find(s => yr >= s.y1 && yr <= s.y2);
    el.innerHTML = `${yr}<small style="font-size:12.5px;color:var(--muted);margin-left:6px">${era ? esc(era.n) : ''}${age ? ' · ' + esc(age) : ''}${stg ? ' · 居' + esc(stg.place) : ''}</small>`;
  }

  function applyPlayYear(y) {
    playYear = y;
    cursorVisible = true;
    schedulePaint();
    const yr = Math.round(y);
    if (yr === lastFeedYr) return;
    lastFeedYr = yr;
    updateYearDisplay(y);
    const feed = stage.querySelector('#tlfeed');
    if (y >= domY0 + 0.5) {
      const show = [];
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (!r.tm) continue;
        const mid = (r.tm[0] + r.tm[1]) * 0.5;
        if (mid <= yr && mid >= yr - 4) show.push(r);
      }
      show.sort((a, b) => b.tm[0] - a.tm[0]);
      feed.classList.add('show');
      feed.innerHTML = `<h4>${yr} 年前後所見故事</h4>` +
        (show.length ? show.slice(0, 24).map(r => `<div class="feed-item" data-open="${esc(r.id)}"><div class="ft">${esc(r.t)} <small style="font-weight:400;color:var(--muted)">${esc(r.c)}</small></div><div class="fm">${esc(timeText(r))}${r.s ? ' · ' + esc(r.s) : ''}</div></div>`).join('') : '<div style="color:var(--muted)">此年附近暫無故事</div>');
      bindStoryLinks(feed);
    }
  }

  function startPlay() {
    playing = true; playStart = performance.now(); lastFeedYr = -1;
    playFrom = (playYear >= domY1 - 0.5 || playYear < domY0) ? domY0 : playYear;
    const btn = stage.querySelector('#tlplay'); btn.classList.add('playing'); btn.textContent = zh('⏸ 暫停');
    const speed = Math.max(2.5, (domY1 - domY0) / 24);
    const step = (now) => {
      if (!playing || destroyed) return;
      const y = playFrom + ((now - playStart) / 1000) * speed;
      if (y >= domY1) { applyPlayYear(domY1); stopPlay(true); return; }
      applyPlayYear(y);
      rafPlayId = requestAnimationFrame(step);
    };
    rafPlayId = requestAnimationFrame(step);
  }

  function stopPlay(done = false) {
    playing = false; cancelAnimationFrame(rafPlayId);
    const btn = stage.querySelector('#tlplay');
    if (btn) {
      btn.classList.remove('playing');
      btn.textContent = zh(done ? '↺ 重播' : '▶ 播放');
    }
  }

  // ---------- 全浏览器兼容滚轮平滑缩放（覆盖整个年表视图，标准化 Firefox deltaMode=1、页滚动与触控板捏合） ----------
  wrap.addEventListener('wheel', (e) => {
    if (e.target && e.target.closest && e.target.closest('#tlfeed')) return;
    let dy = e.deltaY, dx = e.deltaX;
    if (e.deltaMode === 1) { dy *= 36; dx *= 36; }       // Firefox DOM_DELTA_LINE
    else if (e.deltaMode === 2) { dy *= 360; dx *= 360; } // DOM_DELTA_PAGE
    if (e.ctrlKey) dy *= 3.5;                             // 触控板双指捏合缩放

    if (Math.abs(dy) < 0.5 && Math.abs(dx) < 0.5) return;
    e.preventDefault();

    const rect = canvas.getBoundingClientRect();
    const isTouchpadMicro = e.deltaMode === 0 && !e.ctrlKey && Math.abs(dy) < 28 && Math.abs(dx) < 28;
    const sharpness = isTouchpadMicro ? 38 : 20;

    // 触控板双指横向滑动 -> 平移年代窗口
    if (!e.ctrlKey && Math.abs(dx) > Math.abs(dy) * 1.25) {
      const span = targetY1 - targetY0;
      let ny0 = targetY0 + (dx / plotW) * span * 0.9;
      let ny1 = ny0 + span;
      if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
      if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
      targetY0 = ny0; targetY1 = ny1;
      hideTip();
      startSmoothZoomLoop(sharpness);
      return;
    }

    const px = Math.min(plotR, Math.max(plotL, e.clientX - rect.left));
    const ratio = (px - plotL) / plotW;
    const base0 = targetY0, base1 = targetY1;
    const centerY = base0 + ratio * (base1 - base0);
    const clampedDelta = Math.max(-180, Math.min(180, dy));
    const factor = Math.exp(clampedDelta * 0.0022);
    const span = Math.min(TOTAL_SPAN, Math.max(12, (base1 - base0) * factor));
    let ny0 = centerY - ratio * span;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + span); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    targetY0 = ny0;
    targetY1 = ny1;
    hideTip();
    startSmoothZoomLoop(sharpness);
  }, { passive: false });

  function zoomDomain(factor) {
    const centerY = (targetY0 + targetY1) * 0.5;
    const span = Math.min(TOTAL_SPAN, Math.max(12, (targetY1 - targetY0) * factor));
    let ny0 = centerY - span * 0.5;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + span); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    targetY0 = ny0; targetY1 = ny1;
    startSmoothZoomLoop(18);
  }

  // ---------- 控件绑定 ----------
  stage.querySelector('#tlplay').onclick = () => { if (playing) stopPlay(); else startPlay(); };
  stage.querySelectorAll('#tlmode button').forEach(b => b.onclick = () => {
    state.tlColorMode = b.dataset.m;
    stage.querySelectorAll('#tlmode button').forEach(x => x.classList.toggle('on', x === b));
    refreshItemColors();
    baseDirty = true;
    syncUrlState();
    schedulePaint();
  });
  stage.querySelector('#tlinf').onchange = (e) => { state.tlShowInferred = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlbnd').onchange = (e) => { state.tlShowBounded = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlarcs').onchange = (e) => { state.tlShowArcs = e.target.checked; baseDirty = true; syncUrlState(); schedulePaint(); };
  stage.querySelector('#tlzin').onclick = () => zoomDomain(0.65);
  stage.querySelector('#tlzout').onclick = () => zoomDomain(1.48);
  stage.querySelector('#tlzoomreset').onclick = () => {
    targetY0 = 1076; targetY1 = 1204; cursorVisible = false;
    stage.querySelector('#tlfeed').classList.remove('show');
    startSmoothZoomLoop(18);
  };

  function recompute() {
    rawList = filteredStories({ onlyMapped: true, dedupCluster: true });
    list = rawList.filter(activeDatedFilter);
    ctx.setCount(list.length);
    stopPlay();
    cursorVisible = false;
    prepPools();
    baseDirty = true;

    const unk = rawList.filter(r => !r.tm);
    const u = stage.querySelector('#tlunknown');
    u.innerHTML = `年代不詳 <b>${unk.length}</b> 則（點擊瀏覽）`;
    u.onclick = () => {
      const items = unk.slice(0, 300).map(r => miniStoryHTML(r)).join('');
      showModal(`<h3>年代不詳 · ${unk.length} 則</h3><div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">下列故事既無原文紀年，亦無足夠的人物生卒／政區上下限可資鎖定，保持留白不強塞入時間軸。${unk.length > 300 ? '（僅列前 300 則）' : ''}</div><div style="columns:2;column-gap:24px">${items}</div>`);
      document.querySelectorAll('#modal [data-open]').forEach(el => el.onclick = (e) => { e.preventDefault(); closeModal(); openStory(el.dataset.open); });
    };

    if (state.focusStory) {
      const fs = state.focusStory; state.focusStory = null; focusId = fs;
      const r = DB.byId.get(fs);
      if (r && r.tm && r.tm[0] < domY0) {
        domY0 = Math.max(MIN_DOMAIN_Y, r.tm[0] - 6);
        targetY0 = domY0;
      }
      if (r) setTimeout(() => openStory(fs), 80);
    }

    drawDist();
    updateYearDisplay(playYear);
    schedulePaint();
  }

  recompute();
  return {
    update: recompute,
    onLangChange() { rebuildTextCache(); baseDirty = true; drawDist(); updateYearDisplay(playYear); schedulePaint(); },
    destroy() {
      destroyed = true;
      clearTimeout(idleSnapTimer);
      if (zoomRafId) cancelAnimationFrame(zoomRafId);
      stopPlay();
      hideTip();
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    },
  };
}
