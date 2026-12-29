// timeline.js — 年表：精确年+区间均摊双层直方图 · 三层年代可视化 · 记忆距离弧线 · 单一权威编次分布 · 滚轮缩放
import {
  DB, state, filteredStories, collectColor, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, timeText, timeTierLabel, miniStoryHTML, bindStoryLinks, closeModal, showModal,
  BOOK_YEAR, syncUrlState,
} from './core.js';

const MIN_DOMAIN_Y = 960, MAX_DOMAIN_Y = 1204;

function hashRand(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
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
      <span class="tl-note">時間軸支援滾輪或「＋／－」縮放局部年代；點擊圓點或區間橫條打開故事卡。</span>
    </div>
    <div class="tl-dist">
      <div class="tl-dist-head">
        <b style="color:var(--ink);font-size:13px;letter-spacing:.08em">編次分布</b>
        <span style="font-size:12px;color:var(--muted)">（重出與異文簇依文本內證歸入初記之編，每簇只計一次）</span>
      </div>
      <svg id="distsvg"></svg>
    </div>
    <div id="tlscroll"><svg id="tlsvg"></svg></div>
    <div class="tl-feed" id="tlfeed"></div>
    <div class="tl-unknown" id="tlunknown" title="點擊查看年代不詳的故事"></div>
  </div>`;

  const scroll = stage.querySelector('#tlscroll');
  const W = Math.max(880, (scroll.clientWidth || 1200) - 56);
  const H = 788;
  const M = { l: 74, r: 26 };
  const svgEl = stage.querySelector('#tlsvg');
  const svg = d3.select(svgEl).attr('width', W).attr('height', H);

  let rawList = [];
  let list = [];
  let focusId = null;
  let playing = false, rafId = null, playYear = domY0;
  let marks = null, cursor = null, playStart = 0, playFrom = domY0;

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

  function draw() {
    svg.selectAll('*').remove();
    const x = d3.scaleLinear().domain([domY0, domY1]).range([M.l + 32, W - M.r]);
    const earlyCutoff = Math.ceil(domY0 + 2);
    const earlyX = M.l - 6;

    svg.append('rect').attr('x', 0).attr('y', 0).attr('width', W).attr('height', H).attr('fill', '#f6efdd').attr('rx', 8);
    svg.append('rect').attr('x', 12).attr('y', 26).attr('width', W - 24).attr('height', H - 40).attr('fill', 'none').attr('stroke', '#d9c9aa').attr('rx', 4);

    // ---------- 诚实双层直方图：精确到年（深色实柱） + 区间按跨度均摊概率密度（浅色叠柱，彻底消除改元首年假峰值！） ----------
    const histTop = 40, histH = 68;
    const exactCounts = new Map();
    const rangeDensity = new Map();
    for (const r of list) {
      if (!r.tm) continue;
      const [a, b] = r.tm;
      if (b < earlyCutoff || a > domY1) continue;
      if (a === b) {
        exactCounts.set(a, (exactCounts.get(a) || 0) + 1);
      } else {
        const w = 1 / (b - a + 1);
        const ya = Math.max(earlyCutoff, a), yb = Math.min(Math.floor(domY1), b);
        for (let yy = ya; yy <= yb; yy++) {
          rangeDensity.set(yy, (rangeDensity.get(yy) || 0) + w);
        }
      }
    }
    const yearsInView = [];
    for (let yy = earlyCutoff; yy <= Math.floor(domY1); yy++) {
      const ex = exactCounts.get(yy) || 0;
      const rd = rangeDensity.get(yy) || 0;
      if (ex > 0 || rd > 0) yearsInView.push({ y: yy, ex, rd, tot: ex + rd });
    }
    const maxC = Math.max(1, ...yearsInView.map(d => d.tot));
    for (const v of [0.25, 0.5, 0.75, 1]) {
      const yy = histTop + histH - histH * v;
      svg.append('line').attr('x1', x(domY0)).attr('x2', x(domY1)).attr('y1', yy).attr('y2', yy).attr('stroke', '#e2d3b6').attr('stroke-dasharray', '2 3');
      svg.append('text').attr('x', x(domY0) - 6).attr('y', yy + 3).attr('font-size', 9.5).attr('fill', '#9a8870').attr('text-anchor', 'end').text(Math.round(maxC * v));
    }
    const bw = Math.max(1.8, (x(domY1) - x(domY0)) / Math.max(10, domY1 - domY0) - 1.6);
    const hg = svg.append('g');
    // 底层：精确到年
    hg.selectAll('rect.hex').data(yearsInView).join('rect').attr('class', 'hex')
      .attr('x', d => x(d.y) - bw / 2).attr('y', d => histTop + histH - histH * d.ex / maxC)
      .attr('width', bw).attr('height', d => histH * d.ex / maxC)
      .attr('fill', '#b0472e').attr('opacity', 0.82).attr('rx', 1)
      .on('mousemove', (e, d) => showTip(`<b>${d.y} 年</b><br>明確繫於本年：<b>${d.ex}</b> 則<br>區間均攤密度：+${d.rd.toFixed(1)} 則／年`, e)).on('mouseleave', hideTip);
    // 顶层：区间均摊密度
    hg.selectAll('rect.hrd').data(yearsInView).join('rect').attr('class', 'hrd')
      .attr('x', d => x(d.y) - bw / 2).attr('y', d => histTop + histH - histH * d.tot / maxC)
      .attr('width', bw).attr('height', d => histH * d.rd / maxC)
      .attr('fill', '#d5b075').attr('opacity', 0.65).attr('rx', 1)
      .on('mousemove', (e, d) => showTip(`<b>${d.y} 年</b><br>明確繫於本年：<b>${d.ex}</b> 則<br>區間均攤密度：+${d.rd.toFixed(1)} 則／年`, e)).on('mouseleave', hideTip);
    svg.append('text').attr('x', x(domY0)).attr('y', histTop - 8).attr('font-size', 11).attr('fill', '#8a7963')
      .text('每年故事密度（朱紅實柱＝精確到年；淺金疊柱＝區間按跨度均攤，避免改元首年假峰值）');

    // ---------- 年号带 ----------
    const eraY = 120;
    const eras = DB.timeline.eras.filter(e => e.y2 >= domY0 && e.y1 <= domY1);
    for (const e of eras) {
      const a = x(Math.max(domY0, e.y1)), b = x(Math.min(domY1, e.y2 + 1));
      const col = e.p === '金' ? '#3f5a82' : (e.y1 < 1127 ? '#b8862f' : '#a8402a');
      svg.append('rect').attr('x', a).attr('y', eraY).attr('width', Math.max(0, b - a - 1)).attr('height', 16).attr('rx', 2).attr('fill', col).attr('opacity', e.p === '金' ? .13 : .17);
      if (b - a > 24) svg.append('text').attr('x', (a + b) / 2).attr('y', eraY + 12).attr('font-size', 10.5).attr('text-anchor', 'middle').attr('fill', e.p === '金' ? '#34507a' : (e.y1 < 1127 ? '#7a5514' : '#8a3320')).text(e.n);
      else if (b - a > 12) svg.append('text').attr('x', (a + b) / 2).attr('y', eraY + 11).attr('font-size', 8).attr('text-anchor', 'middle').attr('fill', '#8a3320').text(e.n.slice(0, 1));
    }
    svg.append('text').attr('x', 16).attr('y', eraY + 12).attr('font-size', 10.5).attr('fill', '#9a8870').text('年號');

    // ---------- 主轨道：区间横条与精确年圆点分离渲染 ----------
    const laneTop = 168, laneH = 196;
    svg.append('text').attr('x', 16).attr('y', laneTop - 8).attr('font-size', 11.5).attr('fill', '#8a7963').text('事件年代（實心圓＝直接紀年 · 空心環＝間接考訂 · 橫條＝區間／生卒成書約束）');
    const stepGrid = (domY1 - domY0) <= 50 ? 5 : 10;
    for (let yy = Math.ceil(earlyCutoff / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      svg.append('line').attr('x1', x(yy)).attr('x2', x(yy)).attr('y1', laneTop - 4).attr('y2', laneTop + laneH + 4).attr('stroke', '#e3d5ba');
    }
    svg.append('line').attr('x1', earlyX + 28).attr('x2', earlyX + 28).attr('y1', laneTop - 4).attr('y2', laneTop + laneH + 4).attr('stroke', '#d5c5a5').attr('stroke-dasharray', '2 3');
    const earlyList = list.filter(r => r.tm && r.tm[1] < earlyCutoff);
    svg.append('text').attr('x', 16).attr('y', laneTop + 12).attr('font-size', 10).attr('fill', '#9a8870').text(`${earlyCutoff}前`);
    svg.append('text').attr('x', 16).attr('y', laneTop + 25).attr('font-size', 10).attr('fill', '#9a8870').text(`${earlyList.length}則`);

    marks = svg.append('g').attr('id', 'tlmarks');
    function yLane(id) { const r = hashRand(id); return laneTop + 7 + r() * (laneH - 14); }

    // 1) 区间故事：只画横条，不再在左端多画一颗假单点！
    const rangeItems = list.filter(r => r.tm && r.tm[1] >= earlyCutoff && r.tm[0] <= domY1 && r.tm[1] > r.tm[0]);
    marks.append('g').selectAll('rect').data(rangeItems, r => r.id).join('rect')
      .attr('x', r => x(Math.max(earlyCutoff, r.tm[0])))
      .attr('y', r => yLane(r.id) - (r.ti === 2 ? 2.2 : 3))
      .attr('width', r => Math.max(4, x(Math.min(domY1, r.tm[1])) - x(Math.max(earlyCutoff, r.tm[0]))))
      .attr('height', r => r.ti === 2 ? 4.4 : 6).attr('rx', 2.5)
      .attr('fill', r => itemColor(r))
      .attr('fill-opacity', r => r.id === focusId ? 0.85 : (r.ti === 2 ? 0.16 : 0.28))
      .attr('stroke', r => itemColor(r))
      .attr('stroke-width', r => r.id === focusId ? 1.8 : 0.9)
      .attr('stroke-dasharray', r => r.ti === 2 ? '2 2' : (r.ti === 1 ? '4 2' : null))
      .style('cursor', 'pointer')
      .on('mousemove', (e, r) => showTip(markTip(r), e)).on('mouseleave', hideTip)
      .on('click', (e, r) => { if (!playing) openStory(r.id); });

    // 2) 精确到年的故事：实心圆（ti=0）与空心双圈（ti=1）
    const exactItems = list.filter(r => r.tm && r.tm[0] === r.tm[1] && r.tm[0] >= earlyCutoff && r.tm[0] <= domY1);
    marks.append('g').selectAll('circle').data(exactItems, r => r.id).join('circle')
      .attr('class', 'tldot').attr('cx', r => x(r.tm[0])).attr('cy', r => yLane(r.id))
      .attr('r', r => r.id === focusId ? 7 : 3.5)
      .attr('fill', r => r.ti ? '#fbf6e9' : itemColor(r))
      .attr('fill-opacity', r => r.id === focusId ? 1 : 0.88)
      .attr('stroke', r => r.id === focusId ? '#1f1712' : (r.ti ? itemColor(r) : '#fbf2df'))
      .attr('stroke-width', r => r.id === focusId ? 2 : (r.ti ? 1.7 : 0.7))
      .style('cursor', 'pointer')
      .on('mousemove', (e, r) => showTip(markTip(r), e)).on('mouseleave', hideTip)
      .on('click', (e, r) => { if (!playing) openStory(r.id); });

    // 3) 视野左界外的早期故事桶
    const rnd2 = hashRand('early');
    marks.append('g').selectAll('circle').data(earlyList).join('circle')
      .attr('cx', () => earlyX + 2 + ((rnd2() * 3 | 0) % 3) * 9).attr('cy', (d, i) => laneTop + 34 + (i % 34) * 4.4)
      .attr('r', 2.6).attr('fill', r => itemColor(r)).attr('opacity', .75).style('cursor', 'pointer')
      .on('mousemove', (e, r) => showTip(markTip(r), e)).on('mouseleave', hideTip)
      .on('click', (e, r) => { if (!playing) openStory(r.id); });

    // ---------- 记忆距离弧线（以事件区间中点 → 初记成书年连接） ----------
    const arcTop = 396, arcBot = 470;
    const arcBox = svg.append('g').attr('id', 'tlarcs');
    svg.append('text').attr('x', 16).attr('y', arcTop - 8).attr('font-size', 11.5).attr('fill', '#8a7963').text('記憶距離（事件中點 → 編纂成書年）');
    svg.append('line').attr('x1', x(domY0)).attr('x2', x(domY1)).attr('y1', arcTop).attr('y2', arcTop).attr('stroke', '#d9c9aa');
    svg.append('line').attr('x1', x(domY0)).attr('x2', x(domY1)).attr('y1', arcBot).attr('y2', arcBot).attr('stroke', '#9fbab6');
    if (state.tlShowArcs) {
      const arcItems = list.filter(r => r.tm && r.ti !== 2 && r.b === 'yjz' && BOOK_YEAR[r.ec || r.c] && ((r.tm[0] + r.tm[1]) / 2) >= domY0 && ((r.tm[0] + r.tm[1]) / 2) <= domY1 && BOOK_YEAR[r.ec || r.c].y <= domY1);
      const step = Math.max(1, Math.ceil(arcItems.length / 900));
      const drawArcs = arcItems.filter((_, i) => i % step === 0);
      arcBox.selectAll('path').data(drawArcs).join('path')
        .attr('d', r => {
          const midEv = (r.tm[0] + r.tm[1]) / 2;
          const x1 = x(midEv), x2 = x(BOOK_YEAR[r.ec || r.c].y), my = (arcTop + arcBot) / 2;
          return `M${x1},${arcTop} C${x1},${my} ${x2},${my} ${x2},${arcBot}`;
        })
        .attr('fill', 'none').attr('stroke', r => itemColor(r)).attr('stroke-opacity', .14).attr('stroke-width', .9);
    }

    // 成书年刻度
    const byYear = new Map();
    for (const [c, b] of Object.entries(BOOK_YEAR)) {
      if (!byYear.has(b.y)) byYear.set(b.y, []);
      byYear.get(b.y).push(c + (b.approx ? '?' : ''));
    }
    const placed = [];
    for (const [yy, cs] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
      if (yy < domY0 || yy > domY1) continue;
      const tx = x(yy);
      svg.append('line').attr('x1', tx).attr('x2', tx).attr('y1', arcBot - 3).attr('y2', arcBot + 6).attr('stroke', '#2e6f6c').attr('stroke-width', 1.6);
      const label = `${yy} ${cs.join('·')}`;
      const w = label.length * 6.6 + 4;
      let lvl = 0;
      while (lvl <= 8) {
        if (!placed[lvl]) placed[lvl] = [];
        const box = [tx - 4 - w, tx - 2];
        if (!placed[lvl].some(b => !(box[1] < b[0] || box[0] > b[1]))) { placed[lvl].push(box); break; }
        lvl++;
      }
      const ly = arcBot + 18 + lvl * 15;
      svg.append('line').attr('x1', tx).attr('x2', tx).attr('y1', arcBot + 6).attr('y2', ly - 9).attr('stroke', '#9fbab6').attr('stroke-width', .7).attr('stroke-dasharray', '1 2');
      svg.append('text').attr('x', tx - 5).attr('y', ly).attr('font-size', 10.5).attr('fill', '#1f5552').attr('text-anchor', 'end').text(label);
    }

    // ---------- 洪迈一生仕履与时局 ----------
    const lifeY = 686, histY = 604;
    if (1202 >= domY0 && 1123 <= domY1) {
      svg.append('line').attr('x1', x(Math.max(domY0, 1123))).attr('x2', x(Math.min(domY1, 1202))).attr('y1', lifeY).attr('y2', lifeY).attr('stroke', '#2e6f6c').attr('stroke-width', 3).attr('stroke-linecap', 'round').attr('opacity', .75);
    }
    svg.append('text').attr('x', 16).attr('y', lifeY + 4).attr('font-size', 11.5).attr('fill', '#2e6f6c').text('洪邁行迹');
    const lifeItems = (DB.timeline.life || []).filter(l => l.y >= domY0 && l.y <= domY1);
    lifeItems.forEach((l, idx) => {
      svg.append('circle').attr('cx', x(l.y)).attr('cy', lifeY).attr('r', 4.2).attr('fill', '#f6efdd').attr('stroke', '#2e6f6c').attr('stroke-width', 2)
        .on('mousemove', e => showTip(`<b>${l.y} 年</b>（洪邁 ${l.y - 1123} 歲）<br>${esc(l.label)}`, e)).on('mouseleave', hideTip);
      if (idx % 2 === 0 || (domY1 - domY0) < 70) {
        const yOff = (idx % 4 === 0) ? 18 : -10;
        svg.append('text').attr('x', x(l.y)).attr('y', lifeY + yOff).attr('font-size', 10).attr('fill', '#245a57').attr('text-anchor', l.y > domY1 - 8 ? 'end' : 'middle').text(`${l.y} ${l.label}`);
      }
    });

    svg.append('line').attr('x1', x(domY0)).attr('x2', x(domY1)).attr('y1', histY).attr('y2', histY).attr('stroke', '#d9c9aa');
    svg.append('text').attr('x', 16).attr('y', histY + 4).attr('font-size', 11).attr('fill', '#9a8870').text('時局');
    for (const h of (DB.timeline.hist || [])) {
      if (h.y < domY0 || h.y > domY1) continue;
      svg.append('line').attr('x1', x(h.y)).attr('x2', x(h.y)).attr('y1', histY - 4).attr('y2', histY + 4).attr('stroke', '#a8402a').attr('stroke-width', 1.8);
      if ([1127, 1141, 1161, 1174, 1195].includes(h.y)) {
        svg.append('text').attr('x', x(h.y)).attr('y', histY - 7).attr('font-size', 10).attr('fill', '#8a3320').attr('text-anchor', 'middle').text(`${h.y} ${h.label.split(' · ')[0]}`);
      }
    }

    // ---------- 主坐标轴 ----------
    const axisY = 744;
    svg.append('line').attr('x1', x(domY0)).attr('x2', x(domY1)).attr('y1', axisY).attr('y2', axisY).attr('stroke', '#8a7963');
    for (let yy = Math.ceil(domY0 / stepGrid) * stepGrid; yy <= domY1; yy += stepGrid) {
      svg.append('line').attr('x1', x(yy)).attr('x2', x(yy)).attr('y1', axisY).attr('y2', axisY + 6).attr('stroke', '#8a7963');
      svg.append('text').attr('x', x(yy)).attr('y', axisY + 20).attr('font-size', 11.5).attr('text-anchor', 'middle').attr('fill', '#5b4a3a').text(yy);
    }

    cursor = svg.append('line').attr('id', 'tlcursor').attr('y1', 30).attr('y2', H - 44).attr('stroke', '#a8402a').attr('stroke-width', 1.6).attr('stroke-dasharray', '4 3').attr('opacity', 0).attr('pointer-events', 'none');

    // 未定年代抽屉按钮
    const unk = rawList.filter(r => !r.tm);
    const u = stage.querySelector('#tlunknown');
    u.innerHTML = `年代不詳 <b>${unk.length}</b> 則（點擊瀏覽）`;
    u.onclick = () => {
      const items = unk.slice(0, 300).map(r => miniStoryHTML(r)).join('');
      showModal(`<h3>年代不詳 · ${unk.length} 則</h3><div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">下列故事既無原文紀年，亦無足夠的人物生卒／政區上下限可資鎖定，保持留白不強塞入時間軸。${unk.length > 300 ? '（僅列前 300 則）' : ''}</div><div style="columns:2;column-gap:24px">${items}</div>`);
      document.querySelectorAll('#modal [data-open]').forEach(el => el.onclick = (e) => { e.preventDefault(); closeModal(); openStory(el.dataset.open); });
    };

    drawDist();
    updateYearDisplay(playYear);
  }

  function markTip(r) {
    const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
    return `<b>${esc(r.t)}</b> · ${esc(r.c)}${r.ec && r.ec !== r.c ? '（初記歸 ' + esc(r.ec) + '）' : ''}<br><span style="color:#ffd9a8">[${timeTierLabel(r)}]</span> ${esc(timeText(r))}${pl ? ' · ' + esc(pl.name) : ''}${r.s ? '<br>' + esc(r.s) : ''}`;
  }

  // ---------- 单一权威编次分布（去掉冗余切换按钮） ----------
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
      .on('mousemove', (e, c) => showTip(`<b>${c}</b> · ${cnt.get(c) || 0} 則`, e)).on('mouseleave', hideTip);
    dsvg.selectAll('text.lab').data(cs).join('text').attr('class', 'lab').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', Hd - 10).attr('font-size', 10).attr('text-anchor', 'middle').attr('fill', '#5b4a3a')
      .text(c => c.replace('容齋', '').replace('三志', '三').replace('隨筆', '隨').replace('續筆', '續').replace('三筆', '三').replace('四筆', '四').replace('五筆', '五'));
    dsvg.selectAll('text.val').data(cs).join('text').attr('class', 'val').attr('x', c => xb(c) + xb.bandwidth() / 2).attr('y', c => yb(cnt.get(c) || 0) - 3).attr('font-size', 9.5).attr('text-anchor', 'middle').attr('fill', '#6b563c').text(c => cnt.get(c) || '');
  }

  // ---------- 播放与年代游标 ----------
  function updateYearDisplay(y) {
    const yr = Math.round(y);
    const el = stage.querySelector('#tlyear');
    const era = DB.timeline.eras.find(e => yr >= e.y1 && yr <= e.y2 && e.p !== '金') || DB.timeline.eras.find(e => yr >= e.y1 && yr <= e.y2);
    const age = yr >= 1123 && yr <= 1202 ? `洪邁 ${yr - 1123} 歲` : '';
    const stg = ((DB.writing && DB.writing.stages) || []).find(s => yr >= s.y1 && yr <= s.y2);
    el.innerHTML = `${yr}<small style="font-size:12.5px;color:var(--muted);margin-left:6px">${era ? era.n : ''}${age ? ' · ' + age : ''}${stg ? ' · 居' + esc(stg.place) : ''}</small>`;
  }

  function applyPlayYear(y) {
    const x = d3.scaleLinear().domain([domY0, domY1]).range([M.l + 32, W - M.r]);
    playYear = y;
    const yr = Math.round(y);
    updateYearDisplay(y);
    cursor.attr('opacity', 1).attr('x1', x(Math.min(domY1, Math.max(domY0, y)))).attr('x2', x(Math.min(domY1, Math.max(domY0, y))));
    marks.selectAll('circle').attr('opacity', r => (r.tm && r.tm[0] <= yr + 0.01) ? (r.id === focusId ? 1 : .88) : .07);
    marks.selectAll('rect').attr('opacity', r => (r.tm && r.tm[0] <= yr + 0.01) ? .32 : .04);
    const feed = stage.querySelector('#tlfeed');
    if (y >= domY0 + 0.5) {
      const show = list.filter(r => r.tm && ((r.tm[0] + r.tm[1]) / 2) <= yr && ((r.tm[0] + r.tm[1]) / 2) >= yr - 4).sort((a, b) => b.tm[0] - a.tm[0]);
      feed.classList.add('show');
      feed.innerHTML = `<h4>${yr} 年前後所見故事</h4>` +
        (show.length ? show.slice(0, 24).map(r => `<div class="feed-item" data-open="${esc(r.id)}"><div class="ft">${esc(r.t)} <small style="font-weight:400;color:var(--muted)">${esc(r.c)}</small></div><div class="fm">${esc(timeText(r))}${r.s ? ' · ' + esc(r.s) : ''}</div></div>`).join('') : '<div style="color:var(--muted)">此年附近暫無故事</div>');
      bindStoryLinks(feed);
    }
  }

  function startPlay() {
    playing = true; playStart = performance.now();
    playFrom = (playYear >= domY1 - 0.5 || playYear < domY0) ? domY0 : playYear;
    const btn = stage.querySelector('#tlplay'); btn.classList.add('playing'); btn.textContent = '⏸ 暫停';
    const speed = Math.max(2.5, (domY1 - domY0) / 24);
    const step = (now) => {
      if (!playing) return;
      const y = playFrom + ((now - playStart) / 1000) * speed;
      if (y >= domY1) { applyPlayYear(domY1); stopPlay(true); return; }
      applyPlayYear(y);
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  }

  function stopPlay(done = false) {
    playing = false; cancelAnimationFrame(rafId);
    const btn = stage.querySelector('#tlplay'); btn.classList.remove('playing'); btn.textContent = done ? '↺ 重播' : '▶ 播放';
  }

  // ---------- 鼠标滚轮水平缩放年代视野 ----------
  svgEl.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) < 2) return;
    e.preventDefault();
    const rect = svgEl.getBoundingClientRect();
    const px = Math.min(W - M.r, Math.max(M.l + 32, e.clientX - rect.left));
    const ratio = (px - (M.l + 32)) / ((W - M.r) - (M.l + 32));
    const centerY = domY0 + ratio * (domY1 - domY0);
    const factor = e.deltaY > 0 ? 1.18 : 0.84;
    let span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(20, (domY1 - domY0) * factor));
    let ny0 = Math.round(centerY - ratio * span);
    let ny1 = Math.round(ny0 + span);
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + Math.round(span)); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - Math.round(span)); }
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1; playYear = domY0;
      draw();
    }
  }, { passive: false });

  function zoomDomain(factor) {
    const centerY = (domY0 + domY1) / 2;
    let span = Math.min(MAX_DOMAIN_Y - MIN_DOMAIN_Y, Math.max(20, (domY1 - domY0) * factor));
    let ny0 = Math.round(centerY - span / 2);
    let ny1 = Math.round(ny0 + span);
    if (ny0 < MIN_DOMAIN_Y) { ny0 = MIN_DOMAIN_Y; ny1 = Math.min(MAX_DOMAIN_Y, ny0 + Math.round(span)); }
    if (ny1 > MAX_DOMAIN_Y) { ny1 = MAX_DOMAIN_Y; ny0 = Math.max(MIN_DOMAIN_Y, ny1 - Math.round(span)); }
    if (ny0 !== domY0 || ny1 !== domY1) {
      domY0 = ny0; domY1 = ny1; playYear = domY0;
      draw();
    }
  }

  // ---------- 控件绑定（全部有效并实时同步 URL） ----------
  stage.querySelector('#tlplay').onclick = () => { if (playing) stopPlay(); else startPlay(); };
  stage.querySelectorAll('#tlmode button').forEach(b => b.onclick = () => {
    state.tlColorMode = b.dataset.m;
    stage.querySelectorAll('#tlmode button').forEach(x => x.classList.toggle('on', x === b));
    syncUrlState();
    draw();
  });
  stage.querySelector('#tlinf').onchange = (e) => { state.tlShowInferred = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlbnd').onchange = (e) => { state.tlShowBounded = e.target.checked; syncUrlState(); recompute(); };
  stage.querySelector('#tlarcs').onchange = (e) => { state.tlShowArcs = e.target.checked; syncUrlState(); draw(); };
  stage.querySelector('#tlzin').onclick = () => zoomDomain(0.68);
  stage.querySelector('#tlzout').onclick = () => zoomDomain(1.42);
  stage.querySelector('#tlzoomreset').onclick = () => { domY0 = 1076; domY1 = 1204; playYear = domY0; draw(); };
  svg.on('click', (e) => {
    if (e.target === svg.node() && !playing) {
      cursor.attr('opacity', 0);
      stage.querySelector('#tlfeed').classList.remove('show');
      playYear = domY0;
    }
  });

  function recompute() {
    rawList = filteredStories({ onlyMapped: true, dedupCluster: true });
    list = rawList.filter(activeDatedFilter);
    ctx.setCount(list.length);
    stopPlay();
    draw();
    if (state.focusStory) {
      const fs = state.focusStory; state.focusStory = null; focusId = fs;
      const r = DB.byId.get(fs);
      if (r && r.tm && r.tm[0] < domY0) domY0 = Math.max(MIN_DOMAIN_Y, r.tm[0] - 6);
      draw();
      if (r) setTimeout(() => openStory(fs), 80);
    }
  }

  recompute();
  return { update: recompute, destroy() { stopPlay(); hideTip(); } };
}
