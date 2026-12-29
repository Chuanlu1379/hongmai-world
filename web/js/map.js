// map.js — 硬件加速 Canvas Path2D + 视口裁剪 + 同城黄金角螺旋排布舆图（60fps 丝滑缩放，零 DOM 抖动）
import {
  DB, state, filteredStories, collectColor, groupOf, COLOR, GROUP_LABEL, MOTIF_COLORS, openStory,
  showTip, moveTip, hideTip, esc, timeText, miniStoryHTML, bindStoryLinks, tourById, ensureNorthSongGeo,
  syncUrlState, zh,
} from './core.js?v=3.1';

const BBOX = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[95.5, 17.2], [95.5, 43.2], [127.5, 43.2], [127.5, 17.2], [95.5, 17.2]]] } };
const THRESH = 2.35;
const GOLDEN_ANGLE = 2.399963229728653;

function hashRand(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

function pickLabels(items) {
  items.sort((a, b) => b.weight - a.weight);
  const acc = []; const out = [];
  for (const it of items) {
    const w = it.text.length * it.fs * 1.02 + 6, h = it.fs + 3;
    const box = [it.sx - w / 2, it.sy - h + 2, it.sx + w / 2, it.sy + 3];
    if (acc.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
    acc.push(box); out.push(it);
  }
  return out;
}

export function renderMap(stage, ctx) {
  stage.innerHTML = `<div id="mapwrap">
    <canvas id="mapcanvas"></canvas>
    <svg id="mapoverlay" aria-hidden="true"></svg>
    <div class="map-tools">
      <div class="seg" id="mapmode">
        <button data-mode="event" class="${state.mapMode === 'event' ? 'on' : ''}">事件地圖</button>
        <button data-mode="tell" class="${state.mapMode === 'tell' ? 'on' : ''}">講述採風網</button>
        <button data-mode="hm" class="${state.mapMode === 'hm' ? 'on' : ''}">洪邁宦遊行迹</button>
      </div>
      <select class="sel" id="mapcolor" title="著色方式" style="display:${state.mapMode === 'event' ? '' : 'none'}">
        <option value="group">按編次著色</option>
        <option value="motif">按類型著色（8類）</option>
      </select>
      <select class="sel" id="mapborder" title="歷史政區底圖">
        <option value="auto" ${state.mapBorder === 'auto' ? 'selected' : ''}>底圖：隨年代自動</option>
        <option value="south" ${state.mapBorder === 'south' ? 'selected' : ''}>南宋 · 金 · 西夏</option>
        <option value="north" ${state.mapBorder === 'north' ? 'selected' : ''}>北宋 · 遼 · 西夏</option>
      </select>
      <select class="sel" id="mapplace" title="飛往地點"><option value="">飛往地點…</option></select>
      <div class="seg" title="縮放輿圖">
        <button id="mapzin" type="button" aria-label="放大輿圖">＋</button>
        <button id="mapzout" type="button" aria-label="縮小輿圖">－</button>
      </div>
      <button class="tool-btn" id="mapreset">重置視圖</button>
    </div>
    <div class="map-side" id="mapside" hidden></div>
    <div class="map-legend" id="maplegend"></div>
  </div>`;

  const wrap = stage.querySelector('#mapwrap');
  const canvas = stage.querySelector('#mapcanvas');
  const gCtx = canvas.getContext('2d', { alpha: false });
  const overlaySvg = d3.select(stage.querySelector('#mapoverlay'));

  const W = wrap.clientWidth || 1200, H = wrap.clientHeight || 700;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);

  overlaySvg.selectAll('*').remove();
  const defs = overlaySvg.append('defs');
  defs.append('marker').attr('id', 'routeArrow').attr('viewBox', '0 0 10 10').attr('refX', 8).attr('refY', 5)
    .attr('markerWidth', 5.5).attr('markerHeight', 5.5).attr('orient', 'auto-start-reverse')
    .append('path').attr('d', 'M 0 1.5 L 10 5 L 0 8.5 z').attr('fill', '#a63a24');
  const gArcs = overlaySvg.append('g').attr('id', 'gArcs');
  const gRoutes = overlaySvg.append('g').attr('id', 'gRoutes');
  const gHubRings = overlaySvg.append('g').attr('id', 'gHubRings');

  const proj = d3.geoMercator().fitExtent([[14, 14], [W - 14, H - 14]], BBOX);
  const svgPathGen = d3.geoPath(proj);

  // ------------------------------------------------------------ 预编译硬件加速 Path2D 几何缓存（缩放平移时零重投影）
  const toP2D = (geo) => new Path2D(svgPathGen(geo) || '');
  const featuresToP2D = (feats) => {
    const p = new Path2D();
    for (const f of (feats || [])) {
      const s = svgPathGen(f.geometry);
      if (s) p.addPath(new Path2D(s));
    }
    return p;
  };

  const gratLines = [];
  for (let lon = 95; lon <= 130; lon += 5) {
    const pts = []; for (let lat = 15; lat <= 46; lat += 1) pts.push(proj([lon, lat]));
    gratLines.push(d3.line()(pts));
  }
  for (let lat = 20; lat <= 40; lat += 5) {
    const pts = []; for (let lon = 90; lon <= 132; lon += 1) pts.push(proj([lon, lat]));
    gratLines.push(d3.line()(pts));
  }

  const p2d = {
    land: toP2D(DB.geo.land),
    lakes: toP2D(DB.geo.lakes),
    rivers: toP2D(DB.geo.rivers),
    song: featuresToP2D(DB.geo.song.features),
    jin: featuresToP2D(DB.geo.jin.features),
    xixia: featuresToP2D(DB.geo.xixia.features || []),
    grat: new Path2D(gratLines.filter(Boolean).join(' ')),
    northSong: null,
    northLiao: null,
  };

  const seaGrad = gCtx.createRadialGradient(W * 0.55, H * 0.45, 20, W * 0.55, H * 0.45, Math.max(W, H) * 0.78);
  seaGrad.addColorStop(0, '#e8f0ea');
  seaGrad.addColorStop(1, '#cddbd4');

  let activeBorderRegime = 'south';
  async function syncPolityLayer() {
    const wantNorth = state.mapBorder === 'north' ||
      (state.mapBorder === 'auto' && state.filters.years && state.filters.years[1] <= 1126);
    const target = wantNorth ? 'north' : 'south';
    activeBorderRegime = target;
    if (target === 'north' && !p2d.northSong) {
      const sl = await ensureNorthSongGeo();
      const liaoFeats = [], songFeats = [];
      for (const f of (sl.features || [])) {
        if (((f.properties && f.properties.name) || '').includes('遼')) liaoFeats.push(f);
        else songFeats.push(f);
      }
      p2d.northLiao = featuresToP2D(liaoFeats);
      p2d.northSong = featuresToP2D(songFeats);
    }
    schedulePaint();
  }

  const P = DB.placeById;
  for (const p of P) {
    if (p.lon != null && p.lat != null) { const xy = proj([p.lon, p.lat]); p.px = xy[0]; p.py = xy[1]; }
  }
  const hmStages = ((DB.writing && DB.writing.stages) || []).map((s, idx) => {
    const xy = proj([s.lon, s.lat]);
    return { ...s, idx, px: xy[0], py: xy[1] };
  });
  const hubByName = new Map();
  for (const nm of ['鄱陽', '臨安', '贛州', '建寧']) {
    const hp = P.find(p => p.name === nm && p.px != null);
    if (hp) hubByName.set(nm, hp);
  }
  const defaultHub = hubByName.get('鄱陽') || { name: '鄱陽', px: proj([116.674, 28.993])[0], py: proj([116.674, 28.993])[1] };

  let curT = d3.zoomIdentity, curK = 1;
  let curList = [];
  let focusPid = null;
  let focusRouteStory = null;
  let hoveredItem = null;
  let rafPending = false;
  let destroyed = false;

  // 当前视图层的几何数据缓存（仅在筛选/模式/气泡↔单点跨阈值切换时重建，平移缩放时直接复用！）
  let sceneSig = '';
  let regionItems = [];   // 宏观路域虚线圆
  let pointItems = [];    // 气泡 / 单篇圆点 / 讲述者点 / 洪迈驻地点
  let hubItems = [];      // 讲述采风汇聚中心
  let rawLabels = [];     // 待碰撞裁剪的标签候选
  let curArcs = [];       // 讲述网或洪迈行迹弧线（<=38 条）
  let curRoutes = [];     // 单篇行旅路径（<=6 条）

  function modeNow() { return curK < THRESH ? 'bubble' : 'dot'; }
  function fillFor(r) {
    if (state.colorBy === 'motif') return MOTIF_COLORS[(r.m || [])[0]] || '#8a7a66';
    return collectColor(r.ec || r.c);
  }
  function filteredByPlace(list) {
    const m = new Map();
    for (const r of list) {
      if (r.pl != null && r.pl >= 0) {
        if (!m.has(r.pl)) m.set(r.pl, []);
        m.get(r.pl).push(r);
      }
    }
    return m;
  }

  function rebuildRoutes() {
    curRoutes = [];
    gRoutes.selectAll('*').remove();
    const r = focusRouteStory;
    if (!r || state.mapMode !== 'event' || r.pl == null || r.pl < 0 || !r.ex || !r.ex.length) return;
    const dst = P[r.pl];
    if (!dst || dst.px == null) return;
    for (const ep of r.ex) {
      const pid = Array.isArray(ep) ? ep[0] : ep;
      const src = P[pid];
      if (!src || src.px == null || Math.hypot(src.px - dst.px, src.py - dst.py) < 4) continue;
      curRoutes.push({ sx: src.px, sy: src.py, dx: dst.px, dy: dst.py });
    }
    gRoutes.selectAll('path').data(curRoutes).join('path')
      .attr('class', 'route-flow')
      .attr('fill', 'none').attr('stroke', '#a63a24').attr('stroke-width', 1.9)
      .attr('marker-end', 'url(#routeArrow)').attr('opacity', 0.88);
    gRoutes.selectAll('circle').data(curRoutes).join('circle')
      .attr('r', 4.2).attr('fill', '#fff6e8').attr('stroke', '#a63a24').attr('stroke-width', 1.8);
    syncOverlayPositions();
  }

  function ensureScene() {
    const mode = state.mapMode;
    const view = mode === 'hm' ? 'hm' : modeNow();
    const sig = `${mode}|${view}|${state.colorBy}|${curList.length}|${curList.length ? curList[0].id + '_' + curList[curList.length - 1].id : ''}|${focusPid}|${state.selected || ''}`;
    if (sig === sceneSig) return;
    sceneSig = sig;

    regionItems = [];
    pointItems = [];
    hubItems = [];
    rawLabels = [];
    curArcs = [];
    gArcs.selectAll('*').remove();
    gHubRings.selectAll('*').remove();

    if (mode === 'hm') {
      const segs = [];
      for (let i = 0; i < hmStages.length - 1; i++) {
        const a = hmStages[i], b = hmStages[i + 1];
        if (Math.hypot(a.px - b.px, a.py - b.py) < 2) continue;
        segs.push({ sx: a.px, sy: a.py, dx: b.px, dy: b.py, envoy: b.place === '燕京' || a.place === '燕京' });
      }
      curArcs = segs;
      gArcs.selectAll('path').data(segs).join('path')
        .attr('class', 'arc-flow').attr('fill', 'none')
        .attr('stroke', d => d.envoy ? '#3f5a82' : '#a8402a')
        .attr('stroke-width', d => d.envoy ? 2.1 : 1.75).attr('stroke-opacity', 0.72);

      const byStation = new Map();
      for (const s of hmStages) {
        if (!byStation.has(s.place)) byStation.set(s.place, { place: s.place, modern: s.modern, px: s.px, py: s.py, stages: [] });
        byStation.get(s.place).stages.push(s);
      }
      for (const d of byStation.values()) {
        const r = (d.place === '鄱陽' || d.place === '臨安') ? 11 : 7.5;
        pointItems.push({
          px: d.px, py: d.py, r,
          fill: d.place === '燕京' ? '#3f5a82' : (d.stages.some(s => s.works.length) ? '#a8402a' : '#a9792b'),
          alpha: 0.9, stroke: '#fff8ea', sw: 2,
          tip: () => `<b>洪邁駐地 · ${esc(d.place)}</b>（今${esc(d.modern)}）<br>${d.stages.map(s => `${s.y1 === s.y2 ? s.y1 : s.y1 + '–' + s.y2}：${esc(s.role)}`).join('<br>')}`,
          click: () => showStationPanel(d),
        });
        rawLabels.push({
          px: d.px, py: d.py, yOff: -r - 6, fs: 12.5, major: true, color: '#332419',
          text: `${d.place}${d.stages.some(s => s.works.length) ? '（成書）' : ''}`,
          weight: d.stages.length * 10,
        });
      }
      rebuildRoutes();
      return;
    }

    if (mode === 'event') {
      const byPid = filteredByPlace(curList);
      for (const [pid, arr] of byPid.entries()) {
        const p = P[pid];
        if (p && p.px != null && p.region) {
          regionItems.push({
            pid, p, n: arr.length, px: p.px, py: p.py, baseR: Math.max(18, (p.radius || 160) * 0.14),
            tip: () => `<b>${esc(p.name)}</b>（${esc(p.modern)}）<br>空間範圍域 · ${arr.length} 則故事`,
            click: () => showPlacePanel(pid),
          });
        }
      }

      if (view === 'bubble') {
        const data = [...byPid.entries()].map(([pid, arr]) => ({ pid, n: arr.length, p: P[pid] }))
          .filter(d => d.p && d.p.px != null && !d.p.ow && !d.p.region)
          .sort((a, b) => b.n - a.n);
        for (const d of data) {
          const r = Math.min(30, 3.5 + Math.sqrt(d.n) * 2.3);
          pointItems.push({
            px: d.p.px, py: d.p.py, r,
            fill: focusPid === d.pid ? '#d9a441' : '#b0472e',
            alpha: 0.58, stroke: '#fbf2df', sw: 1.2,
            tip: () => `<b>${esc(d.p.name)}</b>${d.p.modern ? ' · 今' + esc(d.p.modern) : ''}${d.p.aliases && d.p.aliases.length ? '<br><span style="opacity:.8">原文又作 ' + esc(d.p.aliases.slice(0, 4).join('、')) + '</span>' : ''}<br>${d.n} 則故事　<span style="opacity:.75">點擊放大查看地方檔案</span>`,
            click: () => zoomToPlace(d.pid),
          });
          rawLabels.push({
            px: d.p.px, py: d.p.py, yOff: -r - 5,
            fs: 10.5 + Math.min(4, Math.sqrt(d.n) * 0.6), major: true, color: '#332419',
            text: `${d.p.name} ${d.n}`,
            weight: d.n * 100 + (d.p.name === '鄱陽' ? 50 : 0),
          });
        }
      } else {
        // 放大单点模式：采用黄金角向日葵螺旋排布同城多篇故事，互不遮挡且随放大自然舒展
        const agg = [];
        for (const [pid, arr] of byPid.entries()) {
          const p = P[pid];
          if (!p || p.px == null || p.ow) continue;
          agg.push({ p, n: arr.length });
          const len = arr.length;
          for (let idx = 0; idx < len; idx++) {
            const r = arr[idx];
            const rad = len === 1 ? 0 : (1.18 * Math.sqrt(idx + 0.6));
            const ang = idx * GOLDEN_ANGLE;
            const isSel = r.id === state.selected;
            pointItems.push({
              px: p.px + Math.cos(ang) * rad,
              py: p.py + Math.sin(ang) * rad,
              r: isSel ? 6.4 : 3.9,
              fill: fillFor(r),
              alpha: isSel ? 1 : 0.86,
              stroke: isSel ? '#1f1712' : '#fbf2df',
              sw: isSel ? 2.0 : 0.85,
              story: r,
              tip: () => `<b>${esc(r.t)}</b> · ${esc(r.c)}<br>${esc(timeText(r))}${r.s ? '<br>' + esc(r.s) : ''}`,
              click: () => { focusRouteStory = r; rebuildRoutes(); openStory(r.id); sceneSig = ''; schedulePaint(); },
            });
          }
        }
        agg.sort((a, b) => b.n - a.n);
        for (const d of agg.slice(0, 75)) {
          rawLabels.push({
            px: d.p.px, py: d.p.py, yOff: -18, fs: 11.5, major: true, color: '#332419',
            text: d.n > 1 ? `${d.p.name} · ${d.n}` : d.p.name,
            weight: d.n,
          });
        }
      }
      rebuildRoutes();
      return;
    }

    // ---- 模式 2：讲述采风网 ----
    const cnt = new Map();
    const arcPair = new Map();
    const chubMap = (DB.writing && DB.writing.collectHub) || {};
    const activeHubs = new Map();

    for (const r of curList) {
      const inf = r.inf; if (!inf || inf.o == null || inf.o < 0) continue;
      const p = P[inf.o]; if (!p || p.px == null || p.ow) continue;
      let d = cnt.get(inf.o);
      if (!d) { d = { pid: inf.o, p, n: 0, tellers: new Map() }; cnt.set(inf.o, d); }
      d.n += 1;
      const tn = inf.t || (inf.ch && inf.ch[0]) || '';
      if (tn) d.tellers.set(tn, (d.tellers.get(tn) || 0) + 1);

      const hnm = chubMap[r.ec || r.c] || '鄱陽';
      const hp = hubByName.get(hnm) || defaultHub;
      activeHubs.set(hp.name, (activeHubs.get(hp.name) || 0) + 1);
      const pk = `${inf.o}_${hp.name}`;
      if (!arcPair.has(pk)) arcPair.set(pk, { sx: p.px, sy: p.py, dx: hp.px, dy: hp.py, n: 0, hname: hp.name });
      arcPair.get(pk).n += 1;
    }

    const data = [...cnt.values()].filter(d => d.n > 0).sort((a, b) => b.n - a.n);
    if (view === 'bubble') {
      const arcs = [...arcPair.values()].sort((a, b) => b.n - a.n).slice(0, 38).filter(d => Math.hypot(d.sx - d.dx, d.sy - d.dy) > 16);
      curArcs = arcs;
      gArcs.selectAll('path').data(arcs).join('path')
        .attr('class', 'arc-flow').attr('fill', 'none')
        .attr('stroke', d => d.hname === '臨安' ? '#a9792b' : (d.hname === '贛州' ? '#75487a' : '#2e6f6c'))
        .attr('stroke-opacity', d => 0.22 + Math.min(0.38, d.n * 0.02))
        .attr('stroke-width', d => 0.8 + Math.sqrt(d.n) * 0.36);

      for (const d of data) {
        const r = Math.min(28, 3.5 + Math.sqrt(d.n) * 2.3);
        pointItems.push({
          px: d.p.px, py: d.p.py, r,
          fill: '#2e6f6c', alpha: 0.56, stroke: '#f6f0df', sw: 1.2,
          tip: () => `<b>${esc(d.p.name)}</b>（今${esc(d.p.modern)}）· 講述者籍貫<br>供稿 ${d.n} 則 · ${d.tellers.size} 位講述者`,
          click: () => showPlacePanel(d.pid, d.tellers),
        });
        rawLabels.push({
          px: d.p.px, py: d.p.py, yOff: -r - 5,
          fs: 10.5 + Math.min(3, Math.sqrt(d.n) * 0.5), major: false, color: '#574535',
          text: `${d.p.name} ${d.n}`, weight: d.n,
        });
      }

      hubItems = [...activeHubs.entries()].map(([nm, cntN]) => ({ hp: hubByName.get(nm) || defaultHub, cntN }));
      gHubRings.selectAll('circle').data(hubItems).join('circle')
        .attr('class', 'hub-ring').attr('r', 12).attr('fill', 'none').attr('stroke', '#a8402a').attr('stroke-width', 1.6);
      for (const h of hubItems) {
        pointItems.push({
          px: h.hp.px, py: h.hp.py, r: 7.5,
          fill: '#a8402a', alpha: 1, stroke: '#fff6e8', sw: 2.2,
          tip: () => `<b>洪邁成書駐地 · ${esc(h.hp.name)}</b><br>匯入有籍貫傳聞 ${h.cntN} 則`,
          click: null,
        });
        rawLabels.push({
          px: h.hp.px, py: h.hp.py, yOff: 21, fs: 12.5, major: true, color: '#a8402a',
          text: `成書駐地·${h.hp.name}`, weight: 99999,
        });
      }
    } else {
      for (const d of data) {
        const entries = [...d.tellers.entries()];
        entries.forEach(([tn, n], idx) => {
          const rad = entries.length === 1 ? 0 : (1.35 * Math.sqrt(idx + 0.6));
          const ang = idx * GOLDEN_ANGLE;
          pointItems.push({
            px: d.p.px + Math.cos(ang) * rad,
            py: d.p.py + Math.sin(ang) * rad,
            r: 3.0 + Math.min(5, Math.sqrt(n) * 1.6),
            fill: '#2e6f6c', alpha: 0.85, stroke: '#f6f0df', sw: 0.85,
            tip: () => `<b>${esc(tn)}</b> · 籍貫 ${esc(d.p.name)}<br>講述 ${n} 則`,
            click: () => showTellerPanel(tn),
          });
        });
      }
      for (const d of data.slice(0, 55)) {
        rawLabels.push({
          px: d.p.px, py: d.p.py, yOff: -18, fs: 12, major: true, color: '#332419',
          text: d.p.name, weight: d.n,
        });
      }
    }
    rebuildRoutes();
  }

  function syncOverlayPositions() {
    const t = curT;
    if (curArcs.length) {
      gArcs.selectAll('path').each(function (d) {
        const x1 = t.applyX(d.sx), y1 = t.applyY(d.sy), x2 = t.applyX(d.dx), y2 = t.applyY(d.dy);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.18;
        d3.select(this).attr('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
      });
    }
    if (hubItems.length) {
      gHubRings.selectAll('circle').each(function (d) {
        d3.select(this).attr('cx', t.applyX(d.hp.px)).attr('cy', t.applyY(d.hp.py));
      });
    }
    if (curRoutes.length) {
      gRoutes.selectAll('path').each(function (d) {
        const x1 = t.applyX(d.sx), y1 = t.applyY(d.sy), x2 = t.applyX(d.dx), y2 = t.applyY(d.dy);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.16;
        d3.select(this).attr('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
      });
      gRoutes.selectAll('circle').each(function (d) {
        d3.select(this).attr('cx', t.applyX(d.sx)).attr('cy', t.applyY(d.sy));
      });
    }
  }

  function schedulePaint() {
    if (rafPending || destroyed) return;
    rafPending = true;
    requestAnimationFrame(paintFrame);
  }

  function paintFrame() {
    rafPending = false;
    if (destroyed) return;
    ensureScene();
    const t = curT;
    const k = t.k;
    // 随缩放自适应微调线宽，使高倍放大时政区与河流依然纤细锐利如宋刻线版
    const invK = 1 / Math.pow(k, 0.85);

    gCtx.save();
    gCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. 海面渐变底色
    gCtx.fillStyle = seaGrad;
    gCtx.fillRect(0, 0, W, H);

    // 2. 硬件加速 Path2D 地理底图与政区绘制
    gCtx.save();
    gCtx.translate(t.x, t.y);
    gCtx.scale(k, k);

    gCtx.strokeStyle = 'rgba(134,168,176,0.38)';
    gCtx.lineWidth = 2.8 * invK;
    gCtx.lineJoin = 'round';
    gCtx.stroke(p2d.land);

    gCtx.fillStyle = '#ede2c8';
    gCtx.fill(p2d.land);
    gCtx.strokeStyle = '#bea980';
    gCtx.lineWidth = 0.7 * invK;
    gCtx.stroke(p2d.land);

    gCtx.fillStyle = '#c5d9d4';
    gCtx.fill(p2d.lakes);
    gCtx.strokeStyle = '#a9c3bd';
    gCtx.lineWidth = 0.4 * invK;
    gCtx.stroke(p2d.lakes);

    gCtx.strokeStyle = 'rgba(130,165,178,0.82)';
    gCtx.lineWidth = 0.72 * invK;
    gCtx.stroke(p2d.rivers);

    if (activeBorderRegime === 'north' && p2d.northSong) {
      gCtx.fillStyle = 'rgba(184,134,47,0.065)';
      gCtx.fill(p2d.northSong);
      gCtx.strokeStyle = 'rgba(150,90,40,0.34)';
      gCtx.lineWidth = 0.7 * invK;
      gCtx.stroke(p2d.northSong);

      gCtx.fillStyle = 'rgba(63,90,130,0.05)';
      gCtx.fill(p2d.northLiao);
      gCtx.stroke(p2d.northLiao);
    } else {
      gCtx.fillStyle = 'rgba(168,64,42,0.06)';
      gCtx.fill(p2d.song);
      gCtx.strokeStyle = 'rgba(150,72,45,0.36)';
      gCtx.lineWidth = 0.7 * invK;
      gCtx.stroke(p2d.song);

      gCtx.fillStyle = 'rgba(63,90,130,0.045)';
      gCtx.fill(p2d.jin);
      gCtx.save();
      gCtx.setLineDash([3 * invK, 2 * invK]);
      gCtx.strokeStyle = 'rgba(63,90,130,0.26)';
      gCtx.lineWidth = 0.65 * invK;
      gCtx.stroke(p2d.jin);
      gCtx.restore();
    }

    gCtx.fillStyle = 'rgba(150,120,40,0.07)';
    gCtx.fill(p2d.xixia);
    gCtx.strokeStyle = 'rgba(130,100,40,0.3)';
    gCtx.lineWidth = 0.7 * invK;
    gCtx.stroke(p2d.xixia);

    gCtx.strokeStyle = 'rgba(182,198,192,0.32)';
    gCtx.lineWidth = 0.5 * invK;
    gCtx.stroke(p2d.grat);
    gCtx.restore();

    // 3. 屏幕空间绘制宏观路域虚线圆（带视口裁剪）
    if (regionItems.length) {
      gCtx.save();
      gCtx.setLineDash([4, 3]);
      const sqrtK = Math.sqrt(k);
      for (const rg of regionItems) {
        const sx = t.x + rg.px * k, sy = t.y + rg.py * k;
        const sr = rg.baseR * sqrtK;
        if (sx + sr < 0 || sx - sr > W || sy + sr < 0 || sy - sr > H) continue;
        gCtx.beginPath();
        gCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        gCtx.fillStyle = rg === hoveredItem ? 'rgba(63,90,130,0.18)' : 'rgba(63,90,130,0.10)';
        gCtx.fill();
        gCtx.strokeStyle = 'rgba(63,90,130,0.48)';
        gCtx.lineWidth = 1.15;
        gCtx.stroke();
      }
      gCtx.restore();
    }

    // 4. 屏幕空间绘制全部气泡 / 2700+ 单篇故事圆点（视口裁剪，耗时 <0.3ms）
    for (let i = 0; i < pointItems.length; i++) {
      const pt = pointItems[i];
      const sx = t.x + pt.px * k, sy = t.y + pt.py * k;
      const sr = pt.r;
      if (sx < -sr - 4 || sx > W + sr + 4 || sy < -sr - 4 || sy > H + sr + 4) continue;
      const isHov = pt === hoveredItem;
      gCtx.beginPath();
      gCtx.arc(sx, sy, isHov ? sr + 1.4 : sr, 0, Math.PI * 2);
      gCtx.globalAlpha = isHov ? 1 : pt.alpha;
      gCtx.fillStyle = pt.fill;
      gCtx.fill();
      gCtx.globalAlpha = 1;
      gCtx.strokeStyle = isHov ? '#1f1712' : pt.stroke;
      gCtx.lineWidth = isHov ? 2.0 : pt.sw;
      gCtx.stroke();
    }

    // 5. 屏幕空间碰撞裁剪并绘制高清描边地名标签（随简繁模式实时渲染）
    if (rawLabels.length) {
      const visibleCands = [];
      for (const lb of rawLabels) {
        const sx = t.x + lb.px * k, sy = t.y + lb.py * k + lb.yOff;
        if (sx < -60 || sx > W + 60 || sy < -20 || sy > H + 20) continue;
        visibleCands.push({ ...lb, text: zh(lb.text), sx, sy });
      }
      const picked = pickLabels(visibleCands);
      gCtx.textAlign = 'center';
      gCtx.textBaseline = 'alphabetic';
      gCtx.lineJoin = 'round';
      gCtx.strokeStyle = 'rgba(247,240,224,0.9)';
      gCtx.lineWidth = 3;
      const serifStack = '"Noto Serif TC","Noto Serif SC","Songti SC","SimSun",serif';
      for (const lb of picked) {
        gCtx.font = `${lb.major ? '700 ' : '500 '}${lb.fs.toFixed(1)}px ${serifStack}`;
        gCtx.strokeText(lb.text, lb.sx, lb.sy);
        gCtx.fillStyle = lb.color;
        gCtx.fillText(lb.text, lb.sx, lb.sy);
      }
    }

    gCtx.restore();
    syncOverlayPositions();
  }

  // ------------------------------------------------------------ 极速指针拾取（悬停提示 & 点击打开故事/地方档案）
  function hitTestAt(mx, my) {
    const t = curT, k = t.k;
    // 优先拾取最上层圆点/气泡
    for (let i = pointItems.length - 1; i >= 0; i--) {
      const pt = pointItems[i];
      const dx = (t.x + pt.px * k) - mx;
      const dy = (t.y + pt.py * k) - my;
      const hitR = pt.r + 3.2;
      if (dx * dx + dy * dy <= hitR * hitR) return pt;
    }
    // 其次拾取路域虚线圆
    const sqrtK = Math.sqrt(k);
    for (let i = regionItems.length - 1; i >= 0; i--) {
      const rg = regionItems[i];
      const dx = (t.x + rg.px * k) - mx;
      const dy = (t.y + rg.py * k) - my;
      const sr = rg.baseR * sqrtK;
      if (dx * dx + dy * dy <= sr * sr) return rg;
    }
    return null;
  }

  let isDragging = false;
  const zoom = d3.zoom().scaleExtent([1, 16])
    .on('start', () => { isDragging = false; })
    .on('zoom', (e) => {
      if (curT.x !== e.transform.x || curT.y !== e.transform.y || curT.k !== e.transform.k) {
        isDragging = true;
      }
      curT = e.transform; curK = curT.k;
      hideTip();
      schedulePaint();
    });

  const d3Canvas = d3.select(canvas);
  d3Canvas.call(zoom).on('dblclick.zoom', null);

  let lastMapCursor = '';
  canvas.addEventListener('mousemove', (ev) => {
    if (ev.buttons !== 0) return;
    const hit = hitTestAt(ev.offsetX, ev.offsetY);
    if (hit !== hoveredItem) {
      hoveredItem = hit;
      const wantCur = hit ? 'pointer' : 'grab';
      if (wantCur !== lastMapCursor) { lastMapCursor = wantCur; canvas.style.cursor = wantCur; }
      schedulePaint();
    }
    if (hit && hit.tip) {
      showTip(hit.tip(), ev);
    } else {
      hideTip();
    }
  });
  canvas.addEventListener('mouseleave', () => {
    if (hoveredItem) { hoveredItem = null; schedulePaint(); }
    hideTip();
  });
  canvas.addEventListener('click', (ev) => {
    if (isDragging && ev.detail === 0) return;
    const rect = canvas.getBoundingClientRect();
    const hit = hitTestAt(ev.clientX - rect.left, ev.clientY - rect.top);
    if (hit && hit.click) {
      hideTip();
      hit.click();
    }
  });

  function zoomToPlace(pid, k = 4.2) {
    const p = P[pid]; if (!p || p.px == null) return;
    const tr = d3.zoomIdentity.translate(W / 2 - k * p.px, H / 2 - k * p.py).scale(k);
    d3Canvas.transition().duration(600).call(zoom.transform, tr);
    showPlacePanel(pid);
  }

  function panelOpen(html) {
    const side = stage.querySelector('#mapside');
    side.innerHTML = `<button class="close">×</button>` + html;
    side.hidden = false;
    side.querySelector('.close').onclick = () => {
      side.hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null;
      gRoutes.selectAll('*').remove(); curRoutes = []; sceneSig = ''; schedulePaint(); syncUrlState();
    };
    bindStoryLinks(side);
  }

  function showStationPanel(st) {
    let h = `<h3>洪邁駐地 · ${esc(st.place)}</h3><div class="sub">今 ${esc(st.modern)} · 共 ${st.stages.length} 段仕履時期</div>`;
    for (const s of st.stages) {
      h += `<div style="border-top:1px dashed var(--line);padding:8px 0">
        <div style="font-size:12px;color:var(--accent);font-weight:700">${s.y1 === s.y2 ? s.y1 + ' 年' : s.y1 + '–' + s.y2 + ' 年'}（${esc(s.age)}）</div>
        <div style="font-weight:700;margin:2px 0">${esc(s.role)}</div>
        <div style="font-size:12.5px;color:var(--ink-2);line-height:1.65">${esc(s.desc)}</div>
        ${s.works.length ? `<div style="margin-top:4px">${s.works.map(w => `<span class="badge" style="color:${collectColor(w)}">${esc(w)}</span>`).join('')}</div>` : ''}
      </div>`;
    }
    const pObj = P.find(p => p.name === st.place);
    if (pObj) {
      const localStories = curList.filter(r => r.pl === pObj.pid).slice(0, 15);
      if (localStories.length) {
        h += `<div style="border-top:1px solid var(--line);padding-top:8px;margin-top:4px"><b>此地相關故事（${pObj.n} 則）</b>${localStories.map(r => miniStoryHTML(r)).join('')}</div>`;
      }
    }
    panelOpen(h);
  }

  function showPlacePanel(pid, tellersMap) {
    const p = P[pid]; if (!p) return;
    focusPid = pid;
    state.activePlace = pid;
    syncUrlState();
    const arr = curList.filter(r => r.pl === pid).sort((a, b) => (a.tm ? a.tm[0] : 9999) - (b.tm ? b.tm[0] : 9999));
    let h = `<h3>${esc(p.name)}</h3><div class="sub">${p.modern ? (p.region ? esc(p.modern) : '今 ' + esc(p.modern)) : '方位未定'}${p.aliases && p.aliases.length ? ' · 又作 ' + esc(p.aliases.slice(0, 5).join('、')) : ''} · 本圖所見 ${arr.length} 則</div>`;
    if (arr.length) {
      const cs = {}; for (const r of arr) { const g = groupOf(r.ec || r.c); cs[g] = (cs[g] || 0) + 1; }
      h += `<div style="margin-bottom:6px">${Object.entries(cs).sort((a, b) => b[1] - a[1]).map(([g, n]) => `<span class="badge" style="color:${COLOR[g]}">${GROUP_LABEL[g]} ${n}</span>`).join('')}</div>`;
      h += `<div style="max-height:340px;overflow:auto">` + arr.slice(0, 80).map(r => miniStoryHTML(r)).join('') + (arr.length > 80 ? `<div style="color:var(--muted);padding:6px 0">…… 另有 ${arr.length - 80} 則</div>` : '') + '</div>';
    } else {
      h += '<div style="color:var(--muted)">目前篩選條件下此處無主事件故事。</div>';
    }
    if (tellersMap && tellersMap.size) {
      h += `<div style="margin-top:8px"><b style="font-size:13px">此籍貫的講述者</b><div style="margin-top:4px">${[...tellersMap.entries()].sort((a, b) => b[1] - a[1]).map(([tn, n]) => `<span class="chip" data-teller="${esc(tn)}">${esc(tn)} ${n}</span>`).join(' ')}</div></div>`;
    }
    panelOpen(h);
    stage.querySelectorAll('#mapside [data-teller]').forEach(el => el.onclick = () => showTellerPanel(el.dataset.teller));
    sceneSig = '';
    schedulePaint();
  }

  function showTellerPanel(tn) {
    const t = DB.tellers.find(x => x.name === tn || (x.labels || []).includes(tn));
    if (!t) return;
    const arr = t.stories.map(id => DB.byId.get(id)).filter(Boolean);
    let h = `<h3>${esc(t.name)}</h3><div class="sub">講述 ${t.n} 則（直接歸因 ${t.d} · 跨篇／整卷歸因 ${t.i}）${t.origins && t.origins.length ? ' · 籍貫 ' + esc(t.origins.map(i => (P[i] || {}).name).filter(Boolean).join('、')) : ''}${t.aliases && t.aliases.length ? ' · 原文又作 ' + esc(t.aliases.join('、')) : ''}</div>` + (t.pid ? `<div style="margin:0 0 6px"><a class="linkbtn" href="#/person/${esc(t.pid)}">人物頁：${esc(t.name)} →</a></div>` : '');
    h += `<div style="margin-bottom:6px">${Object.entries(t.modes || {}).map(([m, n]) => `<span class="badge b-teal">${esc(m)} ${n}</span>`).join('')}</div>`;
    h += arr.map(r => miniStoryHTML(r)).join('');
    panelOpen(h);
  }

  function updateLegend() {
    const el = stage.querySelector('#maplegend');
    if (state.mapMode === 'hm') {
      el.innerHTML = `<span><span class="lg-dot" style="background:#a8402a"></span>成書駐地（鄱陽／臨安／贛州／建寧等）</span><span><span class="lg-dot" style="background:#a9792b"></span>仕宦駐地</span><span><span class="lg-dot" style="background:#3f5a82"></span>1162 奉使金國燕京</span><span class="tips">點擊駐地圓點查看洪邁當期仕履與所撰序言</span>`;
      return;
    }
    if (state.mapMode === 'tell') {
      el.innerHTML = `<span><span class="lg-dot" style="background:#2e6f6c"></span>講述者籍貫（大小＝供稿則數）</span><span><span class="lg-dot" style="background:#a8402a"></span>洪邁成書駐地（臨安／贛州／建寧／鄱陽）</span><span class="tips">弧線按各編實際成書駐地匯聚；放大可看每位講述者</span>`;
      return;
    }
    let items = '';
    if (state.colorBy === 'motif') {
      for (const m of DB.meta.motifs) items += `<span><span class="lg-dot" style="background:${MOTIF_COLORS[m]}"></span>${m}</span>`;
    } else {
      for (const g of ['A', 'B', 'C', 'D', 'ZHI', 'SAN', 'BU', 'JI', 'RZ']) items += `<span><span class="lg-dot" style="background:${COLOR[g]}"></span>${GROUP_LABEL[g]}</span>`;
    }
    el.innerHTML = items + `<span><span class="lg-dot" style="border:1.5px dashed #3f5a82;background:rgba(63,90,130,.15)"></span>路域範圍</span>`;
  }

  function recompute() {
    curList = filteredStories({ onlyMapped: true, dedupCluster: true });
    syncPolityLayer();
    const sel = stage.querySelector('#mapplace');
    const opts = P.filter(p => p.n > 0 && p.lon != null && !p.ow && !p.region).sort((a, b) => b.n - a.n).slice(0, 32);
    sel.innerHTML = '<option value="">飛往熱點州縣…</option>' + opts.map(p => `<option value="${p.pid}">${esc(p.name)}（${p.n}）</option>`).join('');
    updateLegend();
    sceneSig = '';
    schedulePaint();
    ctx.setCount(curList.length);
  }

  stage.querySelectorAll('#mapmode button').forEach(b => b.onclick = () => {
    state.mapMode = b.dataset.mode;
    stage.querySelectorAll('#mapmode button').forEach(x => x.classList.toggle('on', x === b));
    stage.querySelector('#mapcolor').style.display = state.mapMode === 'event' ? '' : 'none';
    stage.querySelector('#mapside').hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null;
    gRoutes.selectAll('*').remove(); curRoutes = [];
    syncUrlState();
    updateLegend(); sceneSig = ''; schedulePaint();
  });
  stage.querySelector('#mapcolor').value = state.colorBy;
  stage.querySelector('#mapcolor').onchange = (e) => { state.colorBy = e.target.value; syncUrlState(); updateLegend(); sceneSig = ''; schedulePaint(); };
  stage.querySelector('#mapborder').onchange = (e) => { state.mapBorder = e.target.value; syncUrlState(); syncPolityLayer(); };
  stage.querySelector('#mapzin').onclick = () => d3Canvas.transition().duration(260).call(zoom.scaleBy, 1.55);
  stage.querySelector('#mapzout').onclick = () => d3Canvas.transition().duration(260).call(zoom.scaleBy, 0.65);
  stage.querySelector('#mapreset').onclick = () => {
    stage.querySelector('#mapside').hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null;
    gRoutes.selectAll('*').remove(); curRoutes = [];
    syncUrlState();
    d3Canvas.transition().duration(550).call(zoom.transform, d3.zoomIdentity);
  };
  stage.querySelector('#mapplace').onchange = (e) => { if (e.target.value) { zoomToPlace(+e.target.value); e.target.value = ''; } };

  recompute();

  if (state.focusStage) {
    const stg = hmStages.find(s => s.id === state.focusStage);
    state.focusStage = null;
    if (stg) {
      const k = 3.2;
      setTimeout(() => {
        d3Canvas.transition().duration(650).call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * stg.px, H / 2 - k * stg.py).scale(k));
        const stGroup = { place: stg.place, modern: stg.modern, px: stg.px, py: stg.py, stages: hmStages.filter(x => x.place === stg.place) };
        showStationPanel(stGroup);
      }, 80);
    }
  }

  const tourObj = state.tour ? tourById(state.tour) : null;
  if (tourObj && tourObj.placeFilter && tourObj.placeFilter.length) {
    const ps = P.filter(p => tourObj.placeFilter.includes(p.name) && p.px != null && curList.some(r => r.pl === p.pid));
    if (ps.length) {
      const mx = ps.reduce((a, p) => a + p.px, 0) / ps.length, my = ps.reduce((a, p) => a + p.py, 0) / ps.length;
      const k = Math.min(6, Math.max(2.2, 360 / Math.max(60, Math.max(...ps.map(p => Math.hypot(p.px - mx, p.py - my))) * 2)));
      setTimeout(() => d3Canvas.transition().duration(750).call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * mx, H / 2 - k * my).scale(k)), 80);
    }
  }

  const fs = state.focusStory; state.focusStory = null;
  if (fs) {
    const r = DB.byId.get(fs);
    if (r && r.pl != null && r.pl >= 0 && P[r.pl] && P[r.pl].px != null) {
      state.mapMode = 'event';
      stage.querySelectorAll('#mapmode button').forEach(x => x.classList.toggle('on', x.dataset.mode === 'event'));
      stage.querySelector('#mapcolor').style.display = '';
      focusRouteStory = r;
      updateLegend(); sceneSig = ''; schedulePaint();
      setTimeout(() => { zoomToPlace(r.pl, 4.6); rebuildRoutes(); openStory(fs); }, 60);
    } else if (r) setTimeout(() => openStory(fs), 60);
  }

  if (state.focusPlace != null) {
    const pid = state.focusPlace; state.focusPlace = null;
    setTimeout(() => { zoomToPlace(pid, 4.2); }, 80);
  }

  return {
    update() { recompute(); },
    onLangChange() { schedulePaint(); },
    destroy() { destroyed = true; hideTip(); },
  };
}
