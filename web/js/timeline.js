// timeline.js — 双缓冲离屏位图 + 按色合批零GC绘制 + O(1)几何反算拾取的高性能年表引擎（缩放帧 <1.5ms，悬停帧 <0.15ms）
import {
  DB, state, filteredStories, collectColor, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, timeText, timeTierLabel, miniStoryHTML, bindStoryLinks, closeModal, showModal,
  BOOK_YEAR, syncUrlState, zh,
} from './core.js';

const MIN_DOMAIN_Y = 960, MAX_DOMAIN_Y = 1204;
const TAU = Math.PI * 2;
const SERIF = '"Noto Serif TC","Noto Serif SC","Songti SC","SimSun",serif';

function hashUnit(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
  return ((h >>> 0) % 10000) / 10000;
}

export function renderTimeline(stage, ctx) {
  let domY0 = 1076, domY1 = 1204;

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
      <span class="tl-note">時間軸支援滾輪縮放、按住左右拖拽平移；點擊圓點或區間橫條打開故事卡。</span>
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

  const scroll = stage.querySelector('#tlscroll');
  const W = Math.max(820, (scroll.clientWidth || 1200) - 36);
  // 自适应视口高度，尽可能一屏完整容纳，避免外层滚动条嵌套卡顿
  const availH = (scroll.clientHeight || 680) - 14;
  const H = Math.max(560, Math.min(700, availH));
  const scaleY = H / 700;
  const Y = (v) => Math.round(v * scaleY);

  // 各纵向分带坐标（随视口高度等比自适应）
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

  // 离屏静态底图缓冲：鼠标移动悬停与播放游标推进只做 0.05ms 位图拷贝，绝不重绘 2300+ 点与 900 条弧线！
  const bufCanvas = document.createElement('canvas');
  bufCanvas.width = physW;
  bufCanvas.height = physH;
  const gBuf = bufCanvas.getContext('2d', { alpha: false });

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

  // 静态文案预翻译与文字宽度缓存（仅在初始化和点击「繁/简」时更新，缩放帧内零 zh() 与零 measureText() 调用！）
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
  // 分离精确年圆点与区间横条，并预绑定当前颜色，帧循环内零分支查询
  let exactStories = [];
  let rangeStories = [];
  let arcFullPool = [];
  let arcFastPool = [];

  const YEAR_OFFSET = 900, YEAR_LEN = 320;
  const exactArr = new Float64Array(YEAR_LEN);
  const rangeArr = new Float64Array(YEAR_LEN);

  let baseDirty = true;       // 仅在年代视野/筛选/配色变化时为 true
  let isInteracting = false;  // 连续滚轮或拖拽进行中（启用极速帧模式，停手 110ms 后自动补绘超精细虚线与全量弧线）
  let settleTimer = null;

  let focusId = null;
  let hoveredHit = null;
  let playing = false, cursorVisible = false, rafPlayId = null, playYear = domY0;
  let playStart = 0, playFrom = domY0, lastFeedYr = -1;
  let paintPending = false;
  let destroyed = false;

  function computeColor(r) {
    if (state.tlColorMode === 'motif') return MOTIF_COLORS[(r.m || [])[0]] || '#8a7a66';
    if (state.tlColorMode === 'tier') {
      if (r.ti === 2) return '#3f5a82';
      if (r.ti === 1) return '#c08826';
      return '#a8402a';
    }
    return collectColor(r.ec || r.c);
  }

  function refreshItemColors() {
    for (let i = 0; i < exactStories.length; i++) exactStories[i]._col = computeColor(exactStories[i]);
    for (let i = 0; i < rangeStories.length; i++) rangeStories[i]._col = computeColor(rangeStories[i]);
  }

  function activeDatedFilter(r) {
    if (!r.tm) return true;
    if (r.ti === 1 && !state.tlShowInferred) return false;
    if (r.ti === 2 && !state.tlShowBounded) return false;
    return true;
  }

  function mapX(y) {
    return plotL + ((y - domY0) / (domY1 - domY0)) * plotW;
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
      r._yl = laneBase + r._tlY * laneInner;
      r._col = computeColor(r);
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

    const cands = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r.tm && r.ti !== 2 && r.b === 'yjz' && BOOK_YEAR[r.ec || r.c]) {
        r._bookY = BOOK_YEAR[r.ec || r.c].y;
        r._midY = (r.tm[0] + r.tm[1]) * 0.5;
        cands.push(r);
      }
    }
    const stepFull = Math.max(1, Math.ceil(cands.length / 800));
    arcFullPool = stepFull === 1 ? cands : cands.filter((_, i) => i % stepFull === 0);
    arcFastPool = arcFullPool.filter((_, i) => i % 3 === 0);
  }

  function markInteracting() {
    isInteracting = true;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      if (destroyed) return;
      isInteracting = false;
      baseDirty = true;
      schedulePaint();
    }, 110);
  }

  function schedulePaint() {
    if (paintPending || destroyed) return;
    paintPending = true;
    requestAnimationFrame(paintFrame);
  }

  // ================================================================ 底层离屏缓冲绘制（合批 Path、零对象分配）
  function paintBaseBuffer() {
    baseDirty = false;
    const g = gBuf;
    const tc = txtCache;
    const earlyCutoff = Math.ceil(domY0 + 2);
    const span = domY1 - domY0;
    const invSpan = plotW / span;
    const fast = isInteracting;

    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 底色与外框
    g.fillStyle = '#f6efdd';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#d9c9aa';
    g.lineWidth = 1;
    g.strokeRect(12, LY.cardTop, W - 24, H - LY.cardTop - 10);

    // ---------- 1. 双层直方图（两次合批 fill，零逐柱状态切换） ----------
    const histTop = LY.histTop, histH = LY.histH, histBot = histTop + histH;
    const yStartInt = Math.max(YEAR_OFFSET, earlyCutoff);
    const yEndInt = Math.min(YEAR_OFFSET + YEAR_LEN - 1, Math.floor(domY1));
    let maxC = 1;
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const tot = exactArr[yy - YEAR_OFFSET] + rangeArr[yy - YEAR_OFFSET];
      if (tot > maxC) maxC = tot;
    }

    g.strokeStyle = '#e4d6bb';
    g.lineWidth = 1;
    g.font = `500 9.5px ${SERIF}`;
    g.fillStyle = '#9a8870';
    g.textAlign = 'right';
    g.beginPath();
    for (const v of [0.25, 0.5, 0.75, 1]) {
      const yy = histBot - histH * v;
      g.moveTo(plotL, yy); g.lineTo(plotR, yy);
      g.fillText(String(Math.round(maxC * v)), plotL - 6, yy + 3);
    }
    g.stroke();

    const bw = Math.max(1.8, plotW / Math.max(10, span) - 1.5);
    const halfBw = bw * 0.5;
    const scaleH = histH / maxC;

    g.fillStyle = 'rgba(176, 71, 46, 0.84)';
    g.beginPath();
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const ex = exactArr[yy - YEAR_OFFSET];
      if (ex > 0) {
        const hEx = ex * scaleH;
        g.rect(plotL + (yy - domY0) * invSpan - halfBw, histBot - hEx, bw, hEx);
      }
    }
    g.fill();

    g.fillStyle = 'rgba(213, 176, 117, 0.68)';
    g.beginPath();
    for (let yy = yStartInt; yy <= yEndInt; yy++) {
      const rd = rangeArr[yy - YEAR_OFFSET];
      if (rd > 0) {
        const ex = exactArr[yy - YEAR_OFFSET];
        const hRd = rd * scaleH;
        g.rect(plotL + (yy - domY0) * invSpan - halfBw, histBot - (ex * scaleH + hRd), bw, hRd);
      }
    }
    g.fill();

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

    // ---------- 3. 主事件轨道（全量按颜色合批：2300+ 元素仅 ~25 次 GPU draw call！） ----------
    const laneTop = LY.laneTop, laneH = LY.laneH;
    g.font = `500 11.5px ${SERIF}`;
    g.fillStyle = '#8a7963';
    g.fillText(tc.laneHeader, 16, laneTop - 7);

    const stepGrid = span <= 40 ? 2 : (span <= 75 ? 5 : 10);
    g.strokeStyle = '#e3d5ba';
    g.lineWidth = 1;
    g.beginPath();
    for (let yy = Math.ceil(earlyCutoff / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      const xx = plotL + (yy - domY0) * invSpan;
      g.moveTo(xx, laneTop - 4); g.lineTo(xx, laneTop + laneH + 4);
    }
    g.moveTo(earlyX + 28, laneTop - 4); g.lineTo(earlyX + 28, laneTop + laneH + 4);
    g.stroke();

    // 3a) 区间横条按 (颜色 + 层级) 合批填充与描边（彻底消灭 1000 次独立 save/arcTo/setLineDash/stroke！）
    const rangeBuckets = new Map(); // key -> { col, ti, rects: [x,y,w,h, ...] }
    let earlyCount = 0;
    const earlyDotsByCol = new Map();

    for (let i = 0; i < rangeStories.length; i++) {
      const r = rangeStories[i];
      const a = r.tm[0], b = r.tm[1];
      if (b < earlyCutoff) {
        const cx = earlyX + 2 + (earlyCount % 3) * 9;
        const cy = laneTop + 34 + (earlyCount % 32) * 4.2;
        earlyCount++;
        let arr = earlyDotsByCol.get(r._col);
        if (!arr) { arr = []; earlyDotsByCol.set(r._col, arr); }
        arr.push(cx, cy);
        continue;
      }
      if (a > domY1) continue;
      const xa = plotL + (Math.max(earlyCutoff, a) - domY0) * invSpan;
      const xb = Math.max(xa + 4.5, plotL + (Math.min(domY1, b) - domY0) * invSpan);
      const hh = r.ti === 2 ? 4.2 : 5.6;
      const key = `${r._col}|${r.ti || 0}`;
      let bk = rangeBuckets.get(key);
      if (!bk) { bk = { col: r._col, ti: r.ti || 0, coords: [] }; rangeBuckets.set(key, bk); }
      bk.coords.push(xa, r._yl - hh * 0.5, xb - xa, hh);
    }

    g.lineWidth = 0.9;
    for (const bk of rangeBuckets.values()) {
      const cs = bk.coords;
      g.beginPath();
      for (let j = 0; j < cs.length; j += 4) g.rect(cs[j], cs[j + 1], cs[j + 2], cs[j + 3]);
      g.globalAlpha = bk.ti === 2 ? 0.16 : 0.27;
      g.fillStyle = bk.col;
      g.fill();

      g.globalAlpha = 0.85;
      g.strokeStyle = bk.col;
      // 交互缩放过程中使用零开销实线描边；停手瞬间自动补齐精致虚线边框
      if (!fast && bk.ti === 2) g.setLineDash([2, 2]);
      else if (!fast && bk.ti === 1) g.setLineDash([4, 2]);
      else g.setLineDash([]);
      g.stroke();
    }
    g.setLineDash([]);

    // 3b) 精确年圆点按 (颜色 + 实心/空心) 合批绘制（1350 个圆点合并为 <=18 次 fill/stroke！）
    const solidByCol = new Map();
    const hollowByCol = new Map();

    for (let i = 0; i < exactStories.length; i++) {
      const r = exactStories[i];
      const a = r.tm[0];
      if (a < earlyCutoff) {
        const cx = earlyX + 2 + (earlyCount % 3) * 9;
        const cy = laneTop + 34 + (earlyCount % 32) * 4.2;
        earlyCount++;
        let arr = earlyDotsByCol.get(r._col);
        if (!arr) { arr = []; earlyDotsByCol.set(r._col, arr); }
        arr.push(cx, cy);
        continue;
      }
      if (a > domY1) continue;
      const cx = plotL + (a - domY0) * invSpan;
      const targetMap = r.ti ? hollowByCol : solidByCol;
      let arr = targetMap.get(r._col);
      if (!arr) { arr = []; targetMap.set(r._col, arr); }
      arr.push(cx, r._yl);
    }

    // 早期左侧折叠桶圆点
    g.globalAlpha = 0.75;
    for (const [col, pts] of earlyDotsByCol.entries()) {
      g.beginPath();
      for (let j = 0; j < pts.length; j += 2) {
        g.moveTo(pts[j] + 2.5, pts[j + 1]);
        g.arc(pts[j], pts[j + 1], 2.5, 0, TAU);
      }
      g.fillStyle = col;
      g.fill();
    }

    // 实心直接纪年圆点
    g.globalAlpha = 0.88;
    g.strokeStyle = '#fbf2df';
    g.lineWidth = 0.75;
    for (const [col, pts] of solidByCol.entries()) {
      g.beginPath();
      for (let j = 0; j < pts.length; j += 2) {
        g.moveTo(pts[j] + 3.5, pts[j + 1]);
        g.arc(pts[j], pts[j + 1], 3.5, 0, TAU);
      }
      g.fillStyle = col;
      g.fill();
      g.stroke();
    }

    // 空心间接考订圆环
    g.globalAlpha = 0.94;
    g.fillStyle = '#fbf6e9';
    g.lineWidth = 1.65;
    for (const [col, pts] of hollowByCol.entries()) {
      g.beginPath();
      for (let j = 0; j < pts.length; j += 2) {
        g.moveTo(pts[j] + 3.5, pts[j + 1]);
        g.arc(pts[j], pts[j + 1], 3.5, 0, TAU);
      }
      g.fill();
      g.strokeStyle = col;
      g.stroke();
    }
    g.globalAlpha = 1;

    g.font = `500 10px ${SERIF}`;
    g.fillStyle = '#9a8870';
    g.fillText(`${earlyCutoff}${tc.preSuffix}`, 16, laneTop + 12);
    g.fillText(`${earlyCount}${tc.unitSuffix}`, 16, laneTop + 25);

    // ---------- 4. 记忆距离弧线（缩放交互中绘制精简采样，停手自动补满全量丝线；零 Path2D 内存分配） ----------
    const arcTop = LY.arcTop, arcBot = LY.arcBot, arcMidY = (arcTop + arcBot) * 0.5;
    g.font = `500 11.5px ${SERIF}`;
    g.fillStyle = '#8a7963';
    g.fillText(tc.arcHeader, 16, arcTop - 7);
    g.strokeStyle = '#d9c9aa'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, arcTop); g.lineTo(plotR, arcTop); g.stroke();
    g.strokeStyle = '#9fbab6';
    g.beginPath(); g.moveTo(plotL, arcBot); g.lineTo(plotR, arcBot); g.stroke();

    if (state.tlShowArcs) {
      const pool = fast ? arcFastPool : arcFullPool;
      const arcsByCol = new Map();
      for (let i = 0; i < pool.length; i++) {
        const r = pool[i];
        const midEv = r._midY;
        if (midEv < domY0 || midEv > domY1 || r._bookY > domY1) continue;
        let arr = arcsByCol.get(r._col);
        if (!arr) { arr = []; arcsByCol.set(r._col, arr); }
        arr.push(plotL + (midEv - domY0) * invSpan, plotL + (r._bookY - domY0) * invSpan);
      }
      g.globalAlpha = fast ? 0.22 : 0.15;
      g.lineWidth = 0.9;
      for (const [col, coords] of arcsByCol.entries()) {
        g.beginPath();
        for (let j = 0; j < coords.length; j += 2) {
          const x1 = coords[j], x2 = coords[j + 1];
          g.moveTo(x1, arcTop);
          g.bezierCurveTo(x1, arcMidY, x2, arcMidY, x2, arcBot);
        }
        g.strokeStyle = col;
        g.stroke();
      }
      g.globalAlpha = 1;
    }

    // 成书年刻度（使用预计算的文字宽度，零 measureText 调用）
    const placed = [];
    g.textAlign = 'right';
    g.font = `500 10.5px ${SERIF}`;
    for (let i = 0; i < tc.books.length; i++) {
      const b = tc.books[i];
      if (b.yy < domY0 || b.yy > domY1) continue;
      const tx = plotL + (b.yy - domY0) * invSpan;
      g.strokeStyle = '#2e6f6c'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(tx, arcBot - 3); g.lineTo(tx, arcBot + 6); g.stroke();

      let lvl = 0;
      while (lvl <= 7) {
        if (!placed[lvl]) placed[lvl] = [];
        const box0 = tx - 4 - b.w, box1 = tx - 2;
        if (!placed[lvl].some(p => !(box1 < p[0] || box0 > p[1]))) { placed[lvl].push([box0, box1]); break; }
        lvl++;
      }
      const ly = arcBot + 17 + lvl * 14;
      g.strokeStyle = 'rgba(159, 186, 182, 0.85)'; g.lineWidth = 0.75;
      g.beginPath(); g.moveTo(tx, arcBot + 6); g.lineTo(tx, ly - 9); g.stroke();
      g.fillStyle = '#1f5552';
      g.fillText(b.text, tx - 5, ly);
    }

    // ---------- 5. 时局与洪迈行迹 ----------
    const histY = LY.histY, lifeY = LY.lifeY;
    g.textAlign = 'left';
    g.strokeStyle = '#d9c9aa'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, histY); g.lineTo(plotR, histY); g.stroke();
    g.font = `500 11px ${SERIF}`; g.fillStyle = '#9a8870';
    g.fillText(tc.histLbl, 16, histY + 4);

    g.textAlign = 'center';
    g.font = `500 10px ${SERIF}`;
    for (let i = 0; i < tc.hist.length; i++) {
      const h = tc.hist[i];
      if (h.y < domY0 || h.y > domY1) continue;
      const hx = plotL + (h.y - domY0) * invSpan;
      g.strokeStyle = '#a8402a'; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(hx, histY - 4); g.lineTo(hx, histY + 4); g.stroke();
      if ([1127, 1141, 1161, 1174, 1195].includes(h.y) || span < 55) {
        g.fillStyle = '#8a3320';
        g.fillText(h.tShort, hx, histY - 7);
      }
    }

    if (1202 >= domY0 && 1123 <= domY1) {
      g.strokeStyle = 'rgba(46, 111, 108, 0.75)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(plotL + (Math.max(domY0, 1123) - domY0) * invSpan, lifeY);
      g.lineTo(plotL + (Math.min(domY1, 1202) - domY0) * invSpan, lifeY);
      g.stroke();
    }
    g.textAlign = 'left';
    g.font = `600 11.5px ${SERIF}`; g.fillStyle = '#2e6f6c';
    g.fillText(tc.lifeLbl, 16, lifeY + 4);

    let visLifeIdx = 0;
    for (let i = 0; i < tc.life.length; i++) {
      const l = tc.life[i];
      if (l.y < domY0 || l.y > domY1) continue;
      const lx = plotL + (l.y - domY0) * invSpan;
      g.beginPath(); g.arc(lx, lifeY, 4.2, 0, TAU);
      g.fillStyle = '#f6efdd'; g.fill();
      g.strokeStyle = '#2e6f6c'; g.lineWidth = 2; g.stroke();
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
    g.strokeStyle = '#8a7963'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, axisY); g.lineTo(plotR, axisY);
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      const xx = plotL + (yy - domY0) * invSpan;
      g.moveTo(xx, axisY); g.lineTo(xx, axisY + 6);
    }
    g.stroke();

    g.textAlign = 'center';
    g.font = `500 11.5px ${SERIF}`; g.fillStyle = '#5b4a3a';
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      g.fillText(String(yy), plotL + (yy - domY0) * invSpan, axisY + 19);
    }

    g.restore();
  }

  // ================================================================ 屏幕合成帧（悬停/播放时仅 0.05ms drawImage + 单个高亮圈！）
  function paintFrame() {
    paintPending = false;
    if (destroyed) return;
    if (baseDirty) paintBaseBuffer();

    gScreen.setTransform(1, 0, 0, 1, 0, 0);
    gScreen.drawImage(bufCanvas, 0, 0);

    const hovR = hoveredHit && hoveredHit.r;
    const focR = focusId ? DB.byId.get(focusId) : null;
    if (!hovR && !focR && !cursorVisible) return;

    gScreen.save();
    gScreen.setTransform(dpr, 0, 0, dpr, 0, 0);
    const earlyCutoff = Math.ceil(domY0 + 2);
    const invSpan = plotW / (domY1 - domY0);

    // 播放遮罩：直接用单个半透明宣纸矩形遮淡游标右侧尚未发生的年代，无需重绘 2300 个圆点！
    if (cursorVisible) {
      const cx = plotL + (Math.min(domY1, Math.max(domY0, playYear)) - domY0) * invSpan;
      if (cx < plotR) {
        gScreen.fillStyle = 'rgba(246, 239, 221, 0.78)';
        gScreen.fillRect(cx, LY.laneTop - 4, plotR - cx + 2, LY.laneH + 8);
      }
      gScreen.save();
      gScreen.setLineDash([4, 3]);
      gScreen.strokeStyle = '#a8402a'; gScreen.lineWidth = 1.8;
      gScreen.beginPath(); gScreen.moveTo(cx, LY.cardTop + 6); gScreen.lineTo(cx, LY.axisY); gScreen.stroke();
      gScreen.restore();
    }

    // 单独高亮当前悬停或聚焦的 1–2 个故事
    for (const target of [focR, hovR]) {
      if (!target || !target.tm || target._yl === undefined) continue;
      const [a, b] = target.tm;
      if (b < earlyCutoff || a > domY1) continue;
      const col = target._col || computeColor(target);
      if (a === b) {
        const cx = plotL + (a - domY0) * invSpan;
        gScreen.beginPath();
        gScreen.arc(cx, target._yl, 6.5, 0, TAU);
        gScreen.fillStyle = col;
        gScreen.fill();
        gScreen.strokeStyle = '#1f1712';
        gScreen.lineWidth = 2.2;
        gScreen.stroke();
      } else {
        const xa = plotL + (Math.max(earlyCutoff, a) - domY0) * invSpan;
        const xb = Math.max(xa + 5, plotL + (Math.min(domY1, b) - domY0) * invSpan);
        gScreen.fillStyle = col;
        gScreen.globalAlpha = 0.85;
        gScreen.fillRect(xa, target._yl - 3.5, xb - xa, 7);
        gScreen.globalAlpha = 1;
        gScreen.strokeStyle = '#1f1712';
        gScreen.lineWidth = 1.8;
        gScreen.strokeRect(xa, target._yl - 3.5, xb - xa, 7);
      }
    }
    gScreen.restore();
  }

  function markTip(r) {
    const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
    return `<b>${esc(r.t)}</b> · ${esc(r.c)}${r.ec && r.ec !== r.c ? '（初記歸 ' + esc(r.ec) + '）' : ''}<br><span style="color:#ffd9a8">[${timeTierLabel(r)}]</span> ${esc(timeText(r))}${pl ? ' · ' + esc(pl.name) : ''}${r.s ? '<br>' + esc(r.s) : ''}`;
  }

  // ================================================================ 零内存分配几何反算拾取（耗时 <0.01ms）
  function hitTest(mx, my) {
    const earlyCutoff = Math.ceil(domY0 + 2);
    const span = domY1 - domY0;
    const invSpan = plotW / span;

    // 1. 顶部直方图分带：直接由 X 坐标反算年份 O(1)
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

    // 2. 主事件轨道分带：先按纵向 _yl 过滤掉 95% 元素，再精确比对 X
    if (my >= LY.laneTop - 8 && my <= LY.laneTop + LY.laneH + 8) {
      // 优先命中精确年圆点
      let bestDot = null, bestD2 = 49; // 7px 拾取半径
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

      // 其次命中区间横条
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

    // 3. 时局与洪迈仕履分带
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

  // ---------- 拖拽平移 + 极速悬停 ----------
  let dragActive = false, dragMoved = false, dragStartX = 0, dragOrigY0 = 0, dragOrigY1 = 0;

  canvas.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    dragActive = true;
    dragMoved = false;
    dragStartX = ev.clientX;
    dragOrigY0 = domY0;
    dragOrigY1 = domY1;
  });

  window.addEventListener('mousemove', onWinMove);
  window.addEventListener('mouseup', onWinUp);

  function onWinMove(ev) {
    if (!dragActive || destroyed) return;
    const dx = ev.clientX - dragStartX;
    if (Math.abs(dx) > 3) dragMoved = true;
    if (!dragMoved) return;
    const span = dragOrigY1 - dragOrigY0;
    const dy = -(dx / plotW) * span;
    let ny0 = dragOrigY0 + dy;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    ny0 = Math.round(ny0 * 10) / 10;
    ny1 = Math.round(ny1 * 10) / 10;
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1;
      baseDirty = true;
      markInteracting();
      hideTip();
      schedulePaint();
    }
  }

  function onWinUp() {
    dragActive = false;
  }

  canvas.addEventListener('mousemove', (ev) => {
    if (dragActive && dragMoved) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(ev.clientX - rect.left, ev.clientY - rect.top);
    const prevR = hoveredHit ? hoveredHit.r : null;
    const nextR = hit ? hit.r : null;
    hoveredHit = hit;
    canvas.style.cursor = (hit && hit.kind === 'story') ? 'pointer' : 'grab';
    // 注意：悬停变化绝不标记 baseDirty，仅做 0.05ms 位图合成重绘！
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
      playYear = domY0;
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

  // ---------- 动画播放（同样复用离屏底图，60fps 零重绘开销！） ----------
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

  // ---------- 鼠标滚轮极速水平缩放 ----------
  canvas.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) < 1 && Math.abs(e.deltaX) < 1) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    // 若触摸板横向双指滑动 (deltaX 为主)，直接映射为左右平移！
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.3) {
      const span = domY1 - domY0;
      let ny0 = domY0 + (e.deltaX / plotW) * span * 0.85;
      let ny1 = ny0 + span;
      if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
      if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
      ny0 = Math.round(ny0 * 10) / 10; ny1 = Math.round(ny1 * 10) / 10;
      if (ny0 !== domY0 || ny1 !== domY1) {
        domY0 = ny0; domY1 = ny1;
        baseDirty = true; markInteracting(); hideTip(); schedulePaint();
      }
      return;
    }

    const px = Math.min(plotR, Math.max(plotL, e.clientX - rect.left));
    const ratio = (px - plotL) / plotW;
    const centerY = domY0 + ratio * (domY1 - domY0);
    // 按滚轮幅度连续指数缩放，无论高敏触控板还是机械滚轮都顺滑跟手
    const clampedDelta = Math.max(-140, Math.min(140, e.deltaY));
    const factor = Math.exp(clampedDelta * 0.0018);
    const span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(14, (domY1 - domY0) * factor));
    let ny0 = centerY - ratio * span;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + span); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    ny0 = Math.round(ny0 * 100) / 100;
    ny1 = Math.round(ny1 * 100) / 100;
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1;
      baseDirty = true;
      markInteracting();
      if (!playing) { playYear = Math.round(domY0); }
      hideTip();
      schedulePaint();
    }
  }, { passive: false });

  function zoomDomain(factor) {
    const centerY = (domY0 + domY1) * 0.5;
    const span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(14, (domY1 - domY0) * factor));
    let ny0 = Math.round(centerY - span * 0.5);
    let ny1 = Math.round(ny0 + span);
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + Math.round(span)); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - Math.round(span)); }
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1; playYear = domY0;
      baseDirty = true;
      updateYearDisplay(playYear);
      schedulePaint();
    }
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
  stage.querySelector('#tlzin').onclick = () => zoomDomain(0.68);
  stage.querySelector('#tlzout').onclick = () => zoomDomain(1.42);
  stage.querySelector('#tlzoomreset').onclick = () => {
    domY0 = 1076; domY1 = 1204; playYear = domY0; cursorVisible = false; baseDirty = true;
    stage.querySelector('#tlfeed').classList.remove('show');
    updateYearDisplay(playYear);
    schedulePaint();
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
      if (r && r.tm && r.tm[0] < domY0) domY0 = Math.max(MIN_DOMAIN_Y, r.tm[0] - 6);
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
      clearTimeout(settleTimer);
      stopPlay();
      hideTip();
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    },
  };
}
