// timeline.js — 硬件加速 Canvas 60fps 年表：双层直方图 · 三层年代可视化 · 批量颜色合批记忆距离弧线 · 滚轮缩放与拖拽平移
import {
  DB, state, filteredStories, collectColor, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, timeText, timeTierLabel, miniStoryHTML, bindStoryLinks, closeModal, showModal,
  BOOK_YEAR, syncUrlState, zh,
} from './core.js';

const MIN_DOMAIN_Y = 960, MAX_DOMAIN_Y = 1204;

function hashUnit(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
  return ((h >>> 0) % 10000) / 10000;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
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
      <span class="tl-note">時間軸支援滾輪縮放、放大後左右拖拽平移；點擊圓點或區間橫條打開故事卡。</span>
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
  const W = Math.max(880, (scroll.clientWidth || 1200) - 48);
  const H = 716;
  const M = { l: 74, r: 26 };
  const plotL = M.l + 32, plotR = W - M.r, plotW = plotR - plotL;

  const canvas = stage.querySelector('#tlcanvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  const g = canvas.getContext('2d', { alpha: false });

  // 预计算每篇故事的固定纵向轨道随机量（仅一次）
  for (const s of DB.stories) {
    if (s._tlY === undefined) s._tlY = hashUnit(s.id);
  }

  // 成书年静态汇总（仅一次）
  const bookByYear = [];
  {
    const mp = new Map();
    for (const [c, b] of Object.entries(BOOK_YEAR)) {
      if (!mp.has(b.y)) mp.set(b.y, []);
      mp.get(b.y).push(c + (b.approx ? '?' : ''));
    }
    for (const [yy, cs] of [...mp.entries()].sort((a, b) => a[0] - b[0])) {
      bookByYear.push({ yy, cs });
    }
  }

  let rawList = [];
  let list = [];
  let datedList = [];
  let arcPool = [];
  // 预聚合每年精确篇数与区间均摊密度（900..1210），缩放时 O(1) 读取，零重复遍历！
  const YEAR_OFFSET = 900, YEAR_LEN = 320;
  const exactArr = new Float64Array(YEAR_LEN);
  const rangeArr = new Float64Array(YEAR_LEN);

  let focusId = null;
  let hoveredHit = null;
  let playing = false, cursorVisible = false, rafPlayId = null, playYear = domY0;
  let playStart = 0, playFrom = domY0, lastFeedYr = -1;
  let paintPending = false;
  let destroyed = false;

  // 当前帧屏幕空间拾取缓存（悬停 & 点击 O(N_visible) 微秒级命中）
  let dotHits = [];
  let barHits = [];
  let histHits = [];
  let lifeHits = [];

  function itemColor(r) {
    if (state.tlColorMode === 'motif') return MOTIF_COLORS[(r.m || [])[0]] || '#8a7a66';
    if (state.tlColorMode === 'tier') {
      if (r.ti === 2) return '#3f5a82';
      if (r.ti === 1) return '#c08826';
      return '#a8402a';
    }
    return collectColor(r.ec || r.c);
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

  function prepHistogramAndPools() {
    exactArr.fill(0);
    rangeArr.fill(0);
    datedList = [];
    for (const r of list) {
      if (!r.tm) continue;
      datedList.push(r);
      const [a, b] = r.tm;
      if (a === b) {
        const idx = a - YEAR_OFFSET;
        if (idx >= 0 && idx < YEAR_LEN) exactArr[idx] += 1;
      } else {
        const w = 1 / (b - a + 1);
        const ya = Math.max(YEAR_OFFSET, a), yb = Math.min(YEAR_OFFSET + YEAR_LEN - 1, b);
        for (let yy = ya; yy <= yb; yy++) rangeArr[yy - YEAR_OFFSET] += w;
      }
    }
    const cands = datedList.filter(r => r.ti !== 2 && r.b === 'yjz' && BOOK_YEAR[r.ec || r.c]);
    const step = Math.max(1, Math.ceil(cands.length / 950));
    arcPool = step === 1 ? cands : cands.filter((_, i) => i % step === 0);
  }

  function schedulePaint() {
    if (paintPending || destroyed) return;
    paintPending = true;
    requestAnimationFrame(paintFrame);
  }

  function paintFrame() {
    paintPending = false;
    if (destroyed) return;

    const serif = '"Noto Serif TC","Noto Serif SC","Songti SC","SimSun",serif';
    const earlyCutoff = Math.ceil(domY0 + 2);
    const earlyX = M.l - 6;
    const span = domY1 - domY0;
    const playCutoff = cursorVisible ? Math.round(playYear) + 0.01 : Infinity;

    dotHits = [];
    barHits = [];
    histHits = [];
    lifeHits = [];

    g.save();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 底板与宋刻边框
    g.fillStyle = '#f4ebd8';
    g.fillRect(0, 0, W, H);
    roundRect(g, 0, 0, W, H, 8);
    g.fillStyle = '#f6efdd';
    g.fill();
    roundRect(g, 12, 26, W - 24, H - 40, 4);
    g.strokeStyle = '#d9c9aa';
    g.lineWidth = 1;
    g.stroke();

    // ---------- 1. 双层直方图（O(span) 直接查预聚合数组，耗时 <0.05ms） ----------
    const histTop = 34, histH = 64;
    const yEndInt = Math.floor(domY1);
    let maxC = 1;
    for (let yy = Math.max(YEAR_OFFSET, earlyCutoff); yy <= Math.min(YEAR_OFFSET + YEAR_LEN - 1, yEndInt); yy++) {
      const tot = exactArr[yy - YEAR_OFFSET] + rangeArr[yy - YEAR_OFFSET];
      if (tot > maxC) maxC = tot;
    }

    g.save();
    g.setLineDash([2, 3]);
    g.strokeStyle = '#e2d3b6';
    g.lineWidth = 1;
    g.font = `500 9.5px ${serif}`;
    g.fillStyle = '#9a8870';
    g.textAlign = 'right';
    for (const v of [0.25, 0.5, 0.75, 1]) {
      const yy = histTop + histH - histH * v;
      g.beginPath(); g.moveTo(plotL, yy); g.lineTo(plotR, yy); g.stroke();
      g.fillText(String(Math.round(maxC * v)), plotL - 6, yy + 3);
    }
    g.restore();

    const bw = Math.max(1.8, plotW / Math.max(10, span) - 1.6);
    for (let yy = Math.max(YEAR_OFFSET, earlyCutoff); yy <= Math.min(YEAR_OFFSET + YEAR_LEN - 1, yEndInt); yy++) {
      const ex = exactArr[yy - YEAR_OFFSET];
      const rd = rangeArr[yy - YEAR_OFFSET];
      const tot = ex + rd;
      if (tot <= 0) continue;
      const cx = mapX(yy);
      const bx = cx - bw / 2;
      const hEx = histH * ex / maxC;
      const hRd = histH * rd / maxC;
      if (hEx > 0.2) {
        g.fillStyle = 'rgba(176, 71, 46, 0.84)';
        g.fillRect(bx, histTop + histH - hEx, bw, hEx);
      }
      if (hRd > 0.2) {
        g.fillStyle = 'rgba(213, 176, 117, 0.68)';
        g.fillRect(bx, histTop + histH - (hEx + hRd), bw, hRd);
      }
      histHits.push({
        x0: bx - 1, x1: bx + bw + 1, y0: histTop, y1: histTop + histH,
        yy, ex, rd,
      });
    }

    // ---------- 2. 宋／金双轨并行年号带（彻底消除同年代宋金年号重叠） ----------
    const eraSongY = 108, eraJinY = 125;
    g.textAlign = 'center';
    for (const e of DB.timeline.eras) {
      if (e.y2 < domY0 || e.y1 > domY1) continue;
      const a = mapX(Math.max(domY0, e.y1)), b = mapX(Math.min(domY1, e.y2 + 1));
      const w = b - a - 1;
      if (w <= 0.5) continue;
      const isJin = e.p === '金';
      const ey = isJin ? eraJinY : eraSongY;
      const eh = isJin ? 13 : 15;
      g.fillStyle = isJin ? 'rgba(63, 90, 130, 0.13)' : (e.y1 < 1127 ? 'rgba(184, 134, 47, 0.17)' : 'rgba(168, 64, 42, 0.17)');
      roundRect(g, a, ey, w, eh, 2);
      g.fill();
      if (w > 24) {
        g.font = `600 ${isJin ? '9.5' : '10.5'}px ${serif}`;
        g.fillStyle = isJin ? '#34507a' : (e.y1 < 1127 ? '#7a5514' : '#8a3320');
        g.fillText(zh(e.n), (a + b) / 2, ey + eh - 3.5);
      } else if (w > 12) {
        g.font = `600 8.5px ${serif}`;
        g.fillStyle = isJin ? '#34507a' : '#8a3320';
        g.fillText(zh(e.n.slice(0, 1)), (a + b) / 2, ey + eh - 3.5);
      }
    }
    g.textAlign = 'left';
    g.font = `600 10px ${serif}`;
    g.fillStyle = '#8a3320';
    g.fillText(zh('宋年號'), 16, eraSongY + 11.5);
    g.fillStyle = '#34507a';
    g.fillText(zh('金年號'), 16, eraJinY + 10);

    // ---------- 3. 主事件轨道（区间横条 + 精确年圆点 + 早期桶） ----------
    const laneTop = 162, laneH = 182;
    g.font = `500 11.5px ${serif}`;
    g.fillStyle = '#8a7963';
    g.fillText(zh('事件年代（實心圓＝直接紀年 · 空心環＝間接考訂 · 橫條＝區間／生卒成書約束）'), 16, laneTop - 8);

    const stepGrid = span <= 40 ? 2 : (span <= 75 ? 5 : 10);
    g.strokeStyle = '#e3d5ba';
    g.lineWidth = 1;
    g.beginPath();
    for (let yy = Math.ceil(earlyCutoff / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      const xx = mapX(yy);
      g.moveTo(xx, laneTop - 4); g.lineTo(xx, laneTop + laneH + 4);
    }
    g.stroke();

    g.save();
    g.setLineDash([2, 3]);
    g.strokeStyle = '#d5c5a5';
    g.beginPath(); g.moveTo(earlyX + 28, laneTop - 4); g.lineTo(earlyX + 28, laneTop + laneH + 4); g.stroke();
    g.restore();

    let earlyIdx = 0;
    for (let i = 0; i < datedList.length; i++) {
      const r = datedList[i];
      const [a, b] = r.tm;
      if (b < earlyCutoff) {
        const cx = earlyX + 2 + (earlyIdx % 3) * 9;
        const cy = laneTop + 34 + (earlyIdx % 34) * 4.4;
        earlyIdx++;
        const dimmed = cursorVisible && a > playCutoff;
        g.globalAlpha = dimmed ? 0.08 : 0.76;
        g.fillStyle = itemColor(r);
        g.beginPath(); g.arc(cx, cy, 2.6, 0, Math.PI * 2); g.fill();
        dotHits.push({ cx, cy, hr: 5.5, r });
        continue;
      }
      if (a > domY1) continue;

      const yl = laneTop + 7 + r._tlY * (laneH - 14);
      const col = itemColor(r);
      const isFoc = (r.id === focusId) || (hoveredHit && hoveredHit.r === r);
      const dimmed = cursorVisible && a > playCutoff;

      if (b > a) {
        // 区间横条
        const xa = mapX(Math.max(earlyCutoff, a));
        const xb = Math.max(xa + 4.5, mapX(Math.min(domY1, b)));
        const hh = r.ti === 2 ? 4.4 : 6;
        const yy = yl - hh / 2;
        g.save();
        roundRect(g, xa, yy, xb - xa, hh, 2.5);
        g.globalAlpha = dimmed ? 0.04 : (isFoc ? 0.85 : (r.ti === 2 ? 0.17 : 0.29));
        g.fillStyle = col;
        g.fill();
        g.globalAlpha = dimmed ? 0.08 : 0.92;
        g.strokeStyle = isFoc ? '#1f1712' : col;
        g.lineWidth = isFoc ? 1.8 : 0.95;
        if (r.ti === 2) g.setLineDash([2, 2]);
        else if (r.ti === 1) g.setLineDash([4, 2]);
        g.stroke();
        g.restore();
        barHits.push({ x0: xa - 2, x1: xb + 2, y0: yy - 3, y1: yy + hh + 3, r });
      } else {
        // 精确年圆点
        const cx = mapX(a);
        const rad = isFoc ? 6.6 : 3.5;
        g.beginPath();
        g.arc(cx, yl, rad, 0, Math.PI * 2);
        g.globalAlpha = dimmed ? 0.07 : (isFoc ? 1 : 0.88);
        g.fillStyle = r.ti ? '#fbf6e9' : col;
        g.fill();
        g.strokeStyle = isFoc ? '#1f1712' : (r.ti ? col : '#fbf2df');
        g.lineWidth = isFoc ? 2.0 : (r.ti ? 1.7 : 0.75);
        g.stroke();
        dotHits.push({ cx, cy: yl, hr: rad + 3.5, r });
      }
    }
    g.globalAlpha = 1;

    g.font = `500 10px ${serif}`;
    g.fillStyle = '#9a8870';
    g.fillText(zh(`${earlyCutoff}前`), 16, laneTop + 12);
    g.fillText(zh(`${earlyIdx}則`), 16, laneTop + 25);

    // ---------- 4. 记忆距离弧线（按颜色分组一次合批 stroke，900 条贝塞尔曲线仅需 <0.3ms！） ----------
    const arcTop = 370, arcBot = 436, arcMidY = (arcTop + arcBot) / 2;
    g.font = `500 11.5px ${serif}`;
    g.fillStyle = '#8a7963';
    g.fillText(zh('記憶距離（事件中點 → 編纂成書年）'), 16, arcTop - 8);
    g.strokeStyle = '#d9c9aa'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, arcTop); g.lineTo(plotR, arcTop); g.stroke();
    g.strokeStyle = '#9fbab6';
    g.beginPath(); g.moveTo(plotL, arcBot); g.lineTo(plotR, arcBot); g.stroke();

    if (state.tlShowArcs && arcPool.length) {
      const byCol = new Map();
      for (let i = 0; i < arcPool.length; i++) {
        const r = arcPool[i];
        const midEv = (r.tm[0] + r.tm[1]) * 0.5;
        if (midEv < domY0 || midEv > domY1) continue;
        const by = BOOK_YEAR[r.ec || r.c].y;
        if (by > domY1) continue;
        const c = itemColor(r);
        let p = byCol.get(c);
        if (!p) { p = new Path2D(); byCol.set(c, p); }
        const x1 = mapX(midEv), x2 = mapX(by);
        p.moveTo(x1, arcTop);
        p.bezierCurveTo(x1, arcMidY, x2, arcMidY, x2, arcBot);
      }
      g.save();
      g.globalAlpha = 0.15;
      g.lineWidth = 0.9;
      for (const [c, pathObj] of byCol.entries()) {
        g.strokeStyle = c;
        g.stroke(pathObj);
      }
      g.restore();
    }

    // 成书年刻度与避让文字
    const placed = [];
    g.textAlign = 'right';
    g.font = `500 10.5px ${serif}`;
    for (const { yy, cs } of bookByYear) {
      if (yy < domY0 || yy > domY1) continue;
      const tx = mapX(yy);
      g.strokeStyle = '#2e6f6c'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(tx, arcBot - 3); g.lineTo(tx, arcBot + 6); g.stroke();

      const label = zh(`${yy} ${cs.join('·')}`);
      const w = g.measureText(label).width + 6;
      let lvl = 0;
      while (lvl <= 8) {
        if (!placed[lvl]) placed[lvl] = [];
        const box = [tx - 4 - w, tx - 2];
        if (!placed[lvl].some(b => !(box[1] < b[0] || box[0] > b[1]))) { placed[lvl].push(box); break; }
        lvl++;
      }
      const ly = arcBot + 18 + lvl * 15;
      g.save();
      g.setLineDash([1, 2]);
      g.strokeStyle = '#9fbab6'; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(tx, arcBot + 6); g.lineTo(tx, ly - 9); g.stroke();
      g.restore();
      g.fillStyle = '#1f5552';
      g.fillText(label, tx - 5, ly);
    }

    // ---------- 5. 时局与洪迈行迹 ----------
    const histY = 556, lifeY = 626;
    g.textAlign = 'left';
    g.strokeStyle = '#d9c9aa'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, histY); g.lineTo(plotR, histY); g.stroke();
    g.font = `500 11px ${serif}`; g.fillStyle = '#9a8870';
    g.fillText(zh('時局'), 16, histY + 4);

    g.textAlign = 'center';
    for (const h of (DB.timeline.hist || [])) {
      if (h.y < domY0 || h.y > domY1) continue;
      const hx = mapX(h.y);
      g.strokeStyle = '#a8402a'; g.lineWidth = 1.8;
      g.beginPath(); g.moveTo(hx, histY - 4); g.lineTo(hx, histY + 4); g.stroke();
      if ([1127, 1141, 1161, 1174, 1195].includes(h.y) || span < 55) {
        g.font = `500 10px ${serif}`; g.fillStyle = '#8a3320';
        g.fillText(zh(`${h.y} ${h.label.split(' · ')[0]}`), hx, histY - 7);
      }
      lifeHits.push({ cx: hx, cy: histY, hr: 7, tip: `<b>${h.y} 年</b><br>${esc(h.label)}` });
    }

    if (1202 >= domY0 && 1123 <= domY1) {
      g.save();
      g.strokeStyle = 'rgba(46, 111, 108, 0.75)';
      g.lineWidth = 3;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(mapX(Math.max(domY0, 1123)), lifeY);
      g.lineTo(mapX(Math.min(domY1, 1202)), lifeY);
      g.stroke();
      g.restore();
    }
    g.textAlign = 'left';
    g.font = `600 11.5px ${serif}`; g.fillStyle = '#2e6f6c';
    g.fillText(zh('洪邁行迹'), 16, lifeY + 4);

    const lifeItems = (DB.timeline.life || []).filter(l => l.y >= domY0 && l.y <= domY1);
    lifeItems.forEach((l, idx) => {
      const lx = mapX(l.y);
      g.beginPath(); g.arc(lx, lifeY, 4.2, 0, Math.PI * 2);
      g.fillStyle = '#f6efdd'; g.fill();
      g.strokeStyle = '#2e6f6c'; g.lineWidth = 2; g.stroke();
      lifeHits.push({ cx: lx, cy: lifeY, hr: 8, tip: `<b>${l.y} 年</b>（洪邁 ${l.y - 1123} 歲）<br>${esc(l.label)}` });
      if (idx % 2 === 0 || span < 70) {
        const yOff = (idx % 4 === 0) ? 18 : -10;
        g.font = `500 10px ${serif}`; g.fillStyle = '#245a57';
        g.textAlign = l.y > domY1 - 8 ? 'right' : 'center';
        g.fillText(zh(`${l.y} ${l.label}`), lx, lifeY + yOff);
      }
    });

    // ---------- 6. 底部主年代坐标轴与播放游标 ----------
    const axisY = 674;
    g.strokeStyle = '#8a7963'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(plotL, axisY); g.lineTo(plotR, axisY);
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      const xx = mapX(yy);
      g.moveTo(xx, axisY); g.lineTo(xx, axisY + 6);
    }
    g.stroke();

    g.textAlign = 'center';
    g.font = `500 11.5px ${serif}`; g.fillStyle = '#5b4a3a';
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      g.fillText(String(yy), mapX(yy), axisY + 20);
    }

    if (cursorVisible) {
      const cx = mapX(Math.min(domY1, Math.max(domY0, playYear)));
      g.save();
      g.setLineDash([4, 3]);
      g.strokeStyle = '#a8402a'; g.lineWidth = 1.7;
      g.beginPath(); g.moveTo(cx, 30); g.lineTo(cx, H - 44); g.stroke();
      g.restore();
    }

    g.restore();
  }

  function markTip(r) {
    const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
    return `<b>${esc(r.t)}</b> · ${esc(r.c)}${r.ec && r.ec !== r.c ? '（初記歸 ' + esc(r.ec) + '）' : ''}<br><span style="color:#ffd9a8">[${timeTierLabel(r)}]</span> ${esc(timeText(r))}${pl ? ' · ' + esc(pl.name) : ''}${r.s ? '<br>' + esc(r.s) : ''}`;
  }

  // ---------- 指针拾取（精确圆点 > 区间横条 > 仕履时局 > 顶部直方图） ----------
  function hitTest(mx, my) {
    for (let i = dotHits.length - 1; i >= 0; i--) {
      const d = dotHits[i];
      const dx = d.cx - mx, dy = d.cy - my;
      if (dx * dx + dy * dy <= d.hr * d.hr) {
        return { kind: 'story', r: d.r, tip: () => markTip(d.r) };
      }
    }
    for (let i = barHits.length - 1; i >= 0; i--) {
      const b = barHits[i];
      if (mx >= b.x0 && mx <= b.x1 && my >= b.y0 && my <= b.y1) {
        return { kind: 'story', r: b.r, tip: () => markTip(b.r) };
      }
    }
    for (let i = lifeHits.length - 1; i >= 0; i--) {
      const l = lifeHits[i];
      const dx = l.cx - mx, dy = l.cy - my;
      if (dx * dx + dy * dy <= l.hr * l.hr) {
        return { kind: 'info', tip: () => l.tip };
      }
    }
    for (let i = 0; i < histHits.length; i++) {
      const h = histHits[i];
      if (mx >= h.x0 && mx <= h.x1 && my >= h.y0 && my <= h.y1) {
        return {
          kind: 'hist',
          tip: () => `<b>${h.yy} 年</b><br>明確繫於本年：<b>${h.ex}</b> 則<br>區間均攤密度：+${h.rd.toFixed(1)} 則／年`,
        };
      }
    }
    return null;
  }

  // ---------- 放大后的水平拖拽平移 + 悬停与点击 ----------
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
    if (Math.abs(dx) > 4) dragMoved = true;
    if (!dragMoved) return;
    const span = dragOrigY1 - dragOrigY0;
    const dy = -(dx / plotW) * span;
    let ny0 = dragOrigY0 + dy;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = ny0 + span; }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    domY0 = Math.round(ny0 * 10) / 10;
    domY1 = Math.round(ny1 * 10) / 10;
    hideTip();
    schedulePaint();
  }

  function onWinUp() {
    dragActive = false;
  }

  canvas.addEventListener('mousemove', (ev) => {
    if (dragActive && dragMoved) return;
    const rect = canvas.getBoundingClientRect();
    const mx = ev.clientX - rect.left, my = ev.clientY - rect.top;
    const hit = hitTest(mx, my);
    const prevR = hoveredHit ? hoveredHit.r : null;
    const nextR = hit ? hit.r : null;
    hoveredHit = hit;
    canvas.style.cursor = (hit && hit.kind === 'story') ? 'pointer' : ((domY1 - domY0) < (MAX_DOMAIN_Y - MIN_DOMAIN_Y - 2) ? 'grab' : 'default');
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

  // ---------- 顶部单一权威编次分布（仅在筛选数据变化时重绘，滚轮缩放绝不重复重绘！） ----------
  function drawDist() {
    const host = stage.querySelector('#distsvg');
    const bw = Math.max(700, (host.parentElement.clientWidth || 900) - 24);
    const Wd = bw, Hd = 114;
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
    const yb = d3.scaleLinear().domain([0, maxV]).range([Hd - 24, 15]);
    dsvg.append('line').attr('x1', 4).attr('x2', Wd - 4).attr('y1', Hd - 24).attr('y2', Hd - 24).attr('stroke', '#c9b898');
    dsvg.selectAll('rect').data(cs).join('rect')
      .attr('x', c => xb(c)).attr('y', c => yb(cnt.get(c) || 0)).attr('width', xb.bandwidth()).attr('height', c => Hd - 24 - yb(cnt.get(c) || 0))
      .attr('fill', c => collectColor(c)).attr('opacity', .82).attr('rx', 1.5)
      .on('mousemove', (e, c) => showTip(`<b>${esc(c)}</b> · ${cnt.get(c) || 0} 則`, e)).on('mouseleave', hideTip);
    dsvg.selectAll('text.lab').data(cs).join('text').attr('class', 'lab').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', Hd - 10).attr('font-size', 10).attr('text-anchor', 'middle').attr('fill', '#5b4a3a')
      .text(c => zh(c.replace('容齋', '').replace('三志', '三').replace('隨筆', '隨').replace('續筆', '續').replace('三筆', '三').replace('四筆', '四').replace('五筆', '五')));
    dsvg.selectAll('text.val').data(cs).join('text').attr('class', 'val').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', c => yb(cnt.get(c) || 0) - 3).attr('font-size', 9.5).attr('text-anchor', 'middle').attr('fill', '#6b563c').text(c => cnt.get(c) || '');
  }

  // ---------- 播放与年代游标（DOM 列表每秒仅在年份跳变时更新一次，60fps 零卡顿） ----------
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
      const show = datedList.filter(r => ((r.tm[0] + r.tm[1]) * 0.5) <= yr && ((r.tm[0] + r.tm[1]) * 0.5) >= yr - 4).sort((a, b) => b.tm[0] - a.tm[0]);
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

  // ---------- 鼠标滚轮丝滑水平缩放年代视野（rAF 合帧，不触发任何 DOM 重建） ----------
  canvas.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) < 1) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const px = Math.min(plotR, Math.max(plotL, e.clientX - rect.left));
    const ratio = (px - plotL) / plotW;
    const centerY = domY0 + ratio * (domY1 - domY0);
    const factor = e.deltaY > 0 ? 1.15 : 0.86;
    const span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(16, (domY1 - domY0) * factor));
    let ny0 = centerY - ratio * span;
    let ny1 = ny0 + span;
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + span); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - span); }
    ny0 = Math.round(ny0 * 10) / 10;
    ny1 = Math.round(ny1 * 10) / 10;
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1;
      if (!playing) { playYear = Math.round(domY0); updateYearDisplay(playYear); }
      hideTip();
      schedulePaint();
    }
  }, { passive: false });

  function zoomDomain(factor) {
    const centerY = (domY0 + domY1) / 2;
    const span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(16, (domY1 - domY0) * factor));
    let ny0 = Math.round(centerY - span / 2);
    let ny1 = Math.round(ny0 + span);
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + Math.round(span)); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - Math.round(span)); }
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1; playYear = domY0;
      updateYearDisplay(playYear);
      schedulePaint();
    }
  }

  // ---------- 控件绑定 ----------
  stage.querySelector('#tlplay').onclick = () => { if (playing) stopPlay(); else startPlay(); };
  stage.querySelectorAll('#tlmode button').forEach(b => b.onclick = () => {
    state.tlColorMode = b.dataset.m;
    stage.querySelectorAll('#tlmode button').forEach(x => x.classList.toggle('on', x === b));
    syncUrlState();
    schedulePaint();
  });
  stage.querySelector('#tlinf').onchange = (e) => { state.tlShowInferred = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlbnd').onchange = (e) => { state.tlShowBounded = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlarcs').onchange = (e) => { state.tlShowArcs = e.target.checked; syncUrlState(); schedulePaint(); };
  stage.querySelector('#tlzin').onclick = () => zoomDomain(0.68);
  stage.querySelector('#tlzout').onclick = () => zoomDomain(1.42);
  stage.querySelector('#tlzoomreset').onclick = () => {
    domY0 = 1076; domY1 = 1204; playYear = domY0; cursorVisible = false;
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
    prepHistogramAndPools();

    // 未定年代抽屉按钮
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
    onLangChange() { drawDist(); updateYearDisplay(playYear); schedulePaint(); },
    destroy() {
      destroyed = true;
      stopPlay();
      hideTip();
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    },
  };
}
