// map.js — 舆图：事件地图（含路域范围圈+行旅路径） / 讲述地图（动态汇向洪迈各编成书驻地） / 洪迈宦游行迹 + 北宋辽/南宋金动态政区底图
import {
  DB, state, filteredStories, collectColor, groupOf, COLOR, GROUP_LABEL, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, timeText, miniStoryHTML, bindStoryLinks, tourById, ensureNorthSongGeo,
  syncUrlState,
} from './core.js';

const BBOX = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[95.5, 17.2], [95.5, 43.2], [127.5, 43.2], [127.5, 17.2], [95.5, 17.2]]] } };
const THRESH = 2.35;

function hashRand(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

function pickLabels(items, scale = 1) {
  items.sort((a, b) => b.weight - a.weight);
  const acc = []; const out = [];
  for (const it of items) {
    const w = it.text.length * it.fs * 1.02 + 4, h = it.fs + 2;
    const cx = it.x * scale, cy = it.y * scale;
    const box = [cx - w * scale / 2, cy - h * scale + 1, cx + w * scale / 2, cy + 2];
    if (acc.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
    acc.push(box); out.push(it);
  }
  return out;
}

export function renderMap(stage, ctx) {
  stage.innerHTML = `<div id="mapwrap">
    <svg id="mapsvg"></svg>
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
  const svgEl = stage.querySelector('#mapsvg');
  let W = wrap.clientWidth || 1200, H = wrap.clientHeight || 700;
  const svg = d3.select(svgEl).attr('width', '100%').attr('height', '100%');
  svg.selectAll('*').remove();

  const defs = svg.append('defs');
  const bg = defs.append('radialGradient').attr('id', 'seaGrad').attr('cx', '55%').attr('cy', '45%').attr('r', '75%');
  bg.append('stop').attr('offset', '0%').attr('stop-color', '#e8f0ea');
  bg.append('stop').attr('offset', '100%').attr('stop-color', '#cddbd4');
  // 行旅与行迹箭头标记
  defs.append('marker').attr('id', 'routeArrow').attr('viewBox', '0 0 10 10').attr('refX', 8).attr('refY', 5)
    .attr('markerWidth', 5.5).attr('markerHeight', 5.5).attr('orient', 'auto-start-reverse')
    .append('path').attr('d', 'M 0 1.5 L 10 5 L 0 8.5 z').attr('fill', '#a63a24');
  svg.append('rect').attr('x', 0).attr('y', 0).attr('width', '100%').attr('height', '100%').attr('fill', 'url(#seaGrad)');

  const proj = d3.geoMercator().fitExtent([[14, 14], [W - 14, H - 14]], BBOX);
  const path = d3.geoPath(proj);
  const gBase = svg.append('g').attr('id', 'gBase');

  // 宋刻古籍舆图水纹双岸线 + 宣纸陆地底色
  gBase.append('path').datum(DB.geo.land).attr('d', path).attr('fill', 'none').attr('stroke', 'rgba(134,168,176,.38)').attr('stroke-width', 2.8).attr('stroke-linejoin', 'round');
  gBase.append('path').datum(DB.geo.land).attr('d', path).attr('fill', '#ede2c8').attr('stroke', '#bea980').attr('stroke-width', 0.7);
  gBase.append('path').datum(DB.geo.lakes).attr('d', path).attr('fill', '#c5d9d4').attr('stroke', '#a9c3bd').attr('stroke-width', 0.4);
  gBase.append('path').datum(DB.geo.rivers).attr('d', path).attr('fill', 'none').attr('stroke', '#82a5b2').attr('stroke-width', 0.72).attr('opacity', 0.82);

  const gPolities = gBase.append('g').attr('id', 'gPolities');
  let activeBorderRegime = null;

  async function syncPolityLayer() {
    const wantNorth = state.mapBorder === 'north' ||
      (state.mapBorder === 'auto' && state.filters.years && state.filters.years[1] <= 1126);
    const target = wantNorth ? 'north' : 'south';
    if (target === activeBorderRegime) return;
    activeBorderRegime = target;
    gPolities.selectAll('*').remove();
    if (target === 'north') {
      const sl = await ensureNorthSongGeo();
      if (activeBorderRegime !== 'north') return;
      gPolities.append('g').selectAll('path').data(sl.features).join('path')
        .attr('d', d => path(d.geometry))
        .attr('fill', d => (d.properties.name || '').includes('遼') ? 'rgba(63,90,130,.05)' : 'rgba(184,134,47,.065)')
        .attr('stroke', 'rgba(150,90,40,.34)').attr('stroke-width', 0.7).attr('stroke-linejoin', 'round');
    } else {
      gPolities.append('g').selectAll('path').data(DB.geo.song.features).join('path')
        .attr('d', d => path(d.geometry)).attr('fill', 'rgba(168,64,42,.06)').attr('stroke', 'rgba(150,72,45,.36)').attr('stroke-width', 0.7).attr('stroke-linejoin', 'round');
      gPolities.append('g').selectAll('path').data(DB.geo.jin.features).join('path')
        .attr('d', d => path(d.geometry)).attr('fill', 'rgba(63,90,130,.045)').attr('stroke', 'rgba(63,90,130,.25)').attr('stroke-width', 0.6).attr('stroke-dasharray', '3 2');
    }
    gPolities.append('g').selectAll('path').data((DB.geo.xixia.features || [])).join('path')
      .attr('d', d => path(d.geometry)).attr('fill', 'rgba(150,120,40,.07)').attr('stroke', 'rgba(130,100,40,.3)').attr('stroke-width', 0.7);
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

  // 经纬网格
  const grat = gBase.append('g').attr('opacity', 0.32);
  for (let lon = 95; lon <= 130; lon += 5) {
    const pts = []; for (let lat = 15; lat <= 46; lat += 1) pts.push(proj([lon, lat]));
    grat.append('path').attr('d', d3.line()(pts)).attr('fill', 'none').attr('stroke', '#b6c6c0').attr('stroke-width', 0.5);
  }
  for (let lat = 20; lat <= 40; lat += 5) {
    const pts = []; for (let lon = 90; lon <= 132; lon += 1) pts.push(proj([lon, lat]));
    grat.append('path').attr('d', d3.line()(pts)).attr('fill', 'none').attr('stroke', '#b6c6c0').attr('stroke-width', 0.5);
  }

  const gRegions = svg.append('g').attr('id', 'gRegions');
  const gArcs = svg.append('g').attr('id', 'gArcs');
  const gRoutes = svg.append('g').attr('id', 'gRoutes');
  const gBubbles = svg.append('g').attr('id', 'gBubbles');
  const gDots = svg.append('g').attr('id', 'gDots');
  const gLabels = svg.append('g').attr('id', 'gLabels');

  let curT = d3.zoomIdentity, curK = 1;
  let lastMode = null;
  let focusPid = null;
  let focusRouteStory = null;
  const jitter = new Map();
  function jit(id) {
    if (jitter.has(id)) return jitter.get(id);
    const rnd = hashRand(id); const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * 13;
    const v = [Math.cos(a) * rr, Math.sin(a) * rr]; jitter.set(id, v); return v;
  }

  const zoom = d3.zoom().scaleExtent([1, 16]).on('zoom', (e) => {
    curT = e.transform; curK = curT.k;
    gBase.attr('transform', curT);
    updateOverlay();
  });
  svg.call(zoom).on('dblclick.zoom', null);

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
  function modeNow() { return curK < THRESH ? 'bubble' : 'dot'; }
  function fillFor(r) {
    if (state.colorBy === 'motif') return MOTIF_COLORS[(r.m || [])[0]] || '#8a7a66';
    return collectColor(r.ec || r.c);
  }

  let curList = [];
  let curbubbles = [], curdots = [], curregions = [], curarcs = [], curroutes = [];

  function drawStoryRoutes(r) {
    curroutes = [];
    gRoutes.selectAll('*').remove();
    if (!r || r.pl == null || r.pl < 0 || !r.ex || !r.ex.length) return;
    const dst = P[r.pl];
    if (!dst || dst.px == null) return;
    for (const ep of r.ex) {
      const pid = Array.isArray(ep) ? ep[0] : ep;
      const role = Array.isArray(ep) ? ep[1] : '關聯';
      const src = P[pid];
      if (!src || src.px == null || Math.hypot(src.px - dst.px, src.py - dst.py) < 4) continue;
      curroutes.push({ sx: src.px, sy: src.py, dx: dst.px, dy: dst.py, sname: src.name, dname: dst.name, role });
    }
    gRoutes.selectAll('path').data(curroutes).join('path')
      .attr('class', 'route-flow')
      .attr('fill', 'none').attr('stroke', '#a63a24').attr('stroke-width', 1.9)
      .attr('marker-end', 'url(#routeArrow)').attr('opacity', 0.88);
    gRoutes.selectAll('circle').data(curroutes).join('circle')
      .attr('r', 4.2).attr('fill', '#fff6e8').attr('stroke', '#a63a24').attr('stroke-width', 1.8);
    repositionRoutes(curT);
  }

  function repositionRoutes(t) {
    gRoutes.selectAll('path').each(function (d) {
      const x1 = t.applyX(d.sx), y1 = t.applyY(d.sy), x2 = t.applyX(d.dx), y2 = t.applyY(d.dy);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.16;
      d3.select(this).attr('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
    });
    gRoutes.selectAll('circle').each(function (d) {
      d3.select(this).attr('cx', t.applyX(d.sx)).attr('cy', t.applyY(d.sy));
    });
  }

  function updateOverlay() {
    const list = curList;
    const mode = state.mapMode;
    const view = mode === 'hm' ? 'hm' : modeNow();
    const t = curT;
    const key = `${mode}|${view}|${state.colorBy}|${list.length}|${list.length ? list[0].id + '_' + list[list.length - 1].id : ''}|${focusPid}`;
    if (key === updateOverlay._sig && view === lastMode) {
      reposition(t, view);
      return;
    }
    updateOverlay._sig = key;
    lastMode = view;
    gRegions.selectAll('*').remove(); gArcs.selectAll('*').remove(); gBubbles.selectAll('*').remove(); gDots.selectAll('*').remove(); gLabels.selectAll('*').remove();
    curbubbles = []; curdots = []; curregions = []; curarcs = [];

    if (mode === 'hm') {
      // ---- 模式 3：洪迈平生宦游与采风行迹 ----
      const segs = [];
      for (let i = 0; i < hmStages.length - 1; i++) {
        const a = hmStages[i], b = hmStages[i + 1];
        if (Math.hypot(a.px - b.px, a.py - b.py) < 2) continue;
        segs.push({ sx: a.px, sy: a.py, dx: b.px, dy: b.py, envoy: b.place === '燕京' || a.place === '燕京', label: `${a.y2}→${b.y1}` });
      }
      curarcs = segs;
      gArcs.selectAll('path').data(segs).join('path')
        .attr('class', 'arc-flow')
        .attr('fill', 'none')
        .attr('stroke', d => d.envoy ? '#3f5a82' : '#a8402a')
        .attr('stroke-width', d => d.envoy ? 2.1 : 1.75)
        .attr('stroke-opacity', 0.72);

      // 按驻地聚合阶段节点，使同地多次任职可一并浏览
      const byStation = new Map();
      for (const s of hmStages) {
        if (!byStation.has(s.place)) byStation.set(s.place, { place: s.place, modern: s.modern, px: s.px, py: s.py, stages: [] });
        byStation.get(s.place).stages.push(s);
      }
      const stations = [...byStation.values()];
      curbubbles = stations;
      const sel = gBubbles.selectAll('circle.bubble').data(stations).join('circle')
        .attr('class', 'bubble')
        .attr('r', d => d.place === '鄱陽' || d.place === '臨安' ? 11 : 7.5)
        .attr('fill', d => d.place === '燕京' ? '#3f5a82' : (d.stages.some(s => s.works.length) ? '#a8402a' : '#a9792b'))
        .attr('fill-opacity', 0.88).attr('stroke', '#fff8ea').attr('stroke-width', 2);
      sel.on('mousemove', (e, d) => showTip(`<b>洪邁駐地 · ${esc(d.place)}</b>（今${esc(d.modern)}）<br>${d.stages.map(s => `${s.y1 === s.y2 ? s.y1 : s.y1 + '–' + s.y2}：${esc(s.role)}`).join('<br>')}`, e))
        .on('mouseleave', hideTip)
        .on('click', (e, d) => { hideTip(); showStationPanel(d); });

      const labs = stations.map(d => ({
        x: d.px, y: d.py - 14, fs: 12.5,
        text: `${d.place}${d.stages.some(s => s.works.length) ? '（成書）' : ''}`,
        weight: d.stages.length * 10
      }));
      gLabels.selectAll('text').data(labs).join('text')
        .attr('class', 'maplabel major').attr('font-size', d => d.fs).text(d => d.text)
        .attr('data-x', d => d.x).attr('data-y', d => d.y);
      reposition(t, view);
      return;
    }

    if (mode === 'event') {
      const byPid = filteredByPlace(list);
      // 宏观区域范围圈（如 河北路、淮南、福建路）单独画半透明虚线域
      const regData = [...byPid.entries()].map(([pid, arr]) => ({ pid, n: arr.length, p: P[pid] })).filter(d => d.p && d.p.px != null && d.p.region);
      curregions = regData;
      gRegions.selectAll('circle').data(regData).join('circle')
        .attr('r', d => Math.max(18, (d.p.radius || 160) * 0.14))
        .attr('fill', 'rgba(63,90,130,.10)').attr('stroke', 'rgba(63,90,130,.45)')
        .attr('stroke-width', 1.1).attr('stroke-dasharray', '4 3').style('cursor', 'pointer')
        .on('mousemove', (e, d) => showTip(`<b>${esc(d.p.name)}</b>（${esc(d.p.modern)}）<br>空間範圍域 · ${d.n} 則故事`, e))
        .on('mouseleave', hideTip)
        .on('click', (e, d) => { hideTip(); showPlacePanel(d.pid); });

      if (view === 'bubble') {
        const data = [...byPid.entries()].map(([pid, arr]) => ({ pid, n: arr.length, p: P[pid] })).filter(d => d.p && d.p.px != null && !d.p.ow && !d.p.region);
        data.sort((a, b) => b.n - a.n);
        const sel = gBubbles.selectAll('circle').data(data).join('circle')
          .attr('class', 'bubble')
          .attr('r', d => Math.min(30, 3.5 + Math.sqrt(d.n) * 2.3))
          .attr('fill', d => focusPid === d.pid ? '#d9a441' : '#b0472e').attr('fill-opacity', 0.56)
          .attr('stroke', '#fbf2df').attr('stroke-width', 1.2);
        sel.on('mousemove', (e, d) => showTip(`<b>${esc(d.p.name)}</b>${d.p.modern ? ' · 今' + esc(d.p.modern) : ''}${d.p.aliases && d.p.aliases.length ? '<br><span style="opacity:.8">原文又作 ' + esc(d.p.aliases.slice(0, 4).join('、')) + '</span>' : ''}<br>${d.n} 則故事　<span style="opacity:.75">點擊查看地方檔案</span>`, e))
          .on('mouseleave', hideTip)
          .on('click', (e, d) => { hideTip(); zoomToPlace(d.pid); });

        const raw = data.filter(d => d.n >= 1).map(d => {
          const r = Math.min(30, 3.5 + Math.sqrt(d.n) * 2.3); const fs = 10.5 + Math.min(4, Math.sqrt(d.n) * 0.6);
          return { x: d.p.px, y: d.p.py - r - 5, fs, text: `${d.p.name} ${d.n}`, weight: d.n * 100 + (d.p.name === '鄱陽' ? 50 : 0) };
        });
        const labs = pickLabels(raw);
        gLabels.selectAll('text').data(labs).join('text')
          .attr('class', 'maplabel major').attr('font-size', d => d.fs).text(d => d.text)
          .attr('data-x', d => d.x).attr('data-y', d => d.y);
        curbubbles = data.map(d => ({ px: d.p.px, py: d.p.py }));
        reposition(t, view);
      } else {
        const pts = [];
        for (const [pid, arr] of byPid) {
          const p = P[pid]; if (!p || p.px == null || p.ow) continue;
          for (const r of arr) { const j = jit(r.id); pts.push({ r, px: p.px + j[0], py: p.py + j[1], pid }); }
        }
        const sel = gDots.selectAll('circle').data(pts, d => d.r.id).join('circle')
          .attr('class', 'storydot')
          .attr('r', d => d.r.id === state.selected ? 6.2 : 3.7)
          .attr('fill', d => fillFor(d.r)).attr('fill-opacity', 0.84)
          .attr('stroke', d => d.r.id === state.selected ? '#1f1712' : '#fbf2df')
          .attr('stroke-width', d => d.r.id === state.selected ? 1.8 : 0.8);
        sel.on('mousemove', (e, d) => showTip(`<b>${esc(d.r.t)}</b> · ${esc(d.r.c)}<br>${esc(timeText(d.r))}${d.r.s ? '<br>' + esc(d.r.s) : ''}`, e))
          .on('mouseleave', hideTip)
          .on('click', (e, d) => { hideTip(); focusRouteStory = d.r; drawStoryRoutes(d.r); openStory(d.r.id); });

        const agg = [...byPid.entries()].map(([pid, arr]) => ({ p: P[pid], n: arr.length })).filter(d => d.p && d.p.px != null && !d.p.ow && d.n >= 1).sort((a, b) => b.n - a.n);
        const raw = agg.slice(0, 65).map(d => ({ x: d.p.px, y: d.p.py - 20, fs: 11.5, text: d.n > 1 ? `${d.p.name} · ${d.n}` : d.p.name, weight: d.n }));
        const labs = pickLabels(raw, 2.4);
        gLabels.selectAll('text').data(labs).join('text').attr('class', 'maplabel major').attr('font-size', d => d.fs).text(d => d.text)
          .attr('data-x', d => d.x).attr('data-y', d => d.y);
        curdots = pts;
        reposition(t, view);
      }
      if (focusRouteStory) drawStoryRoutes(focusRouteStory);
    } else {
      // ---- 模式 2：讲述采风网（从讲述者籍贯动态汇向各编成书时洪迈所在驻地：临安 / 赣州 / 建宁 / 鄱阳） ----
      const cnt = new Map();
      const arcPair = new Map(); // `${originPid}_${hubName}` -> {p, hub, n}
      const chubMap = (DB.writing && DB.writing.collectHub) || {};
      const activeHubs = new Map();

      for (const r of list) {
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
        curarcs = arcs;
        gArcs.selectAll('path').data(arcs).join('path')
          .attr('class', 'arc-flow')
          .attr('fill', 'none')
          .attr('stroke', d => d.hname === '臨安' ? '#a9792b' : (d.hname === '贛州' ? '#75487a' : '#2e6f6c'))
          .attr('stroke-opacity', d => 0.22 + Math.min(0.38, d.n * 0.02))
          .attr('stroke-width', d => 0.8 + Math.sqrt(d.n) * 0.36);

        const sel = gBubbles.selectAll('circle.bubble').data(data).join('circle').attr('class', 'bubble')
          .attr('r', d => Math.min(28, 3.5 + Math.sqrt(d.n) * 2.3)).attr('fill', '#2e6f6c').attr('fill-opacity', 0.55).attr('stroke', '#f6f0df').attr('stroke-width', 1.2);
        sel.on('mousemove', (e, d) => showTip(`<b>${esc(d.p.name)}</b>（今${esc(d.p.modern)}）· 講述者籍貫<br>供稿 ${d.n} 則 · ${d.tellers.size} 位講述者`, e))
          .on('mouseleave', hideTip)
          .on('click', (e, d) => { hideTip(); showPlacePanel(d.pid, d.tellers); });

        // 绘制洪迈四大成书汇聚驻地脉冲光环与标记
        const hubNodes = [...activeHubs.entries()].map(([nm, cntN]) => ({ hp: hubByName.get(nm) || defaultHub, cntN }));
        gBubbles.selectAll('circle.hubring').data(hubNodes).join('circle').attr('class', 'hubring hub-ring')
          .attr('r', 12).attr('fill', 'none').attr('stroke', '#a8402a').attr('stroke-width', 1.6);
        gBubbles.selectAll('circle.hubdot').data(hubNodes).join('circle').attr('class', 'hubdot')
          .attr('r', 7.5).attr('fill', '#a8402a').attr('stroke', '#fff6e8').attr('stroke-width', 2.2)
          .on('mousemove', (e, d) => showTip(`<b>洪邁成書駐地 · ${esc(d.hp.name)}</b><br>匯入有籍貫傳聞 ${d.cntN} 則`, e))
          .on('mouseleave', hideTip);
        for (const h of hubNodes) {
          gLabels.append('text').attr('class', 'maplabel major').attr('font-size', 12.5).attr('fill', '#a8402a')
            .attr('data-x', h.hp.px).attr('data-y', h.hp.py + 22).text(`成書駐地·${h.hp.name}`);
        }
        const raw = data.map(d => { const r = Math.min(28, 3.5 + Math.sqrt(d.n) * 2.3); return { x: d.p.px, y: d.p.py - r - 5, fs: 10.5 + Math.min(3, Math.sqrt(d.n) * 0.5), text: `${d.p.name} ${d.n}`, weight: d.n }; });
        const labs = pickLabels(raw);
        gLabels.selectAll('text.lab').data(labs).join('text').attr('class', 'maplabel lab').attr('font-size', d => d.fs)
          .text(d => d.text).attr('data-x', d => d.x).attr('data-y', d => d.y);
        curbubbles = data.map(d => ({ px: d.p.px, py: d.p.py, hubs: hubNodes }));
        reposition(t, view);
      } else {
        const pts = [];
        for (const d of data) for (const [tn, n] of d.tellers) {
          const rnd = hashRand(tn + d.pid); const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * 16;
          pts.push({ tn, n, pid: d.pid, p: d.p, px: d.p.px + Math.cos(a) * rr, py: d.p.py + Math.sin(a) * rr });
        }
        const sel = gDots.selectAll('circle').data(pts).join('circle').attr('class', 'storydot')
          .attr('r', d => 2.8 + Math.min(5, Math.sqrt(d.n) * 1.6)).attr('fill', '#2e6f6c').attr('fill-opacity', 0.82).attr('stroke', '#f6f0df').attr('stroke-width', 0.8);
        sel.on('mousemove', (e, d) => showTip(`<b>${esc(d.tn)}</b> · 籍貫 ${esc(d.p.name)}<br>講述 ${d.n} 則`, e))
          .on('mouseleave', hideTip).on('click', (e, d) => { hideTip(); showTellerPanel(d.tn); });
        const raw = data.slice(0, 50).map(d => ({ x: d.p.px, y: d.p.py - 22, fs: 12, text: d.p.name, weight: d.n }));
        const labs = pickLabels(raw, 2.4);
        gLabels.selectAll('text').data(labs).join('text').attr('class', 'maplabel major').attr('font-size', d => d.fs).text(d => d.text)
          .attr('data-x', d => d.x).attr('data-y', d => d.y);
        curdots = pts;
        reposition(t, view);
      }
    }
  }

  function reposition(t, view) {
    gRegions.selectAll('circle').each(function (d) {
      d3.select(this).attr('cx', t.applyX(d.p.px)).attr('cy', t.applyY(d.p.py))
        .attr('r', Math.max(18, (d.p.radius || 160) * 0.14 * Math.sqrt(t.k)));
    });
    if (view === 'bubble' || view === 'hm') {
      gBubbles.selectAll('circle.bubble').each(function (d, i) {
        const p = curbubbles[i] || d;
        if (!p) return;
        d3.select(this).attr('cx', t.applyX(p.px)).attr('cy', t.applyY(p.py));
      });
      gBubbles.selectAll('circle.hubdot, circle.hubring').each(function (d) {
        d3.select(this).attr('cx', t.applyX(d.hp.px)).attr('cy', t.applyY(d.hp.py));
      });
      gArcs.selectAll('path').each(function (d) {
        const x1 = t.applyX(d.sx), y1 = t.applyY(d.sy), x2 = t.applyX(d.dx), y2 = t.applyY(d.dy);
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.18;
        d3.select(this).attr('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
      });
    } else {
      gDots.selectAll('circle.storydot').each(function (d) {
        d3.select(this).attr('cx', t.applyX(d.px)).attr('cy', t.applyY(d.py));
      });
    }
    gLabels.selectAll('text').each(function () {
      const el = d3.select(this); const x = +el.attr('data-x'), y = +el.attr('data-y');
      if (!isNaN(x)) el.attr('x', t.applyX(x)).attr('y', t.applyY(y));
    });
    repositionRoutes(t);
  }

  function zoomToPlace(pid, k = 4.2) {
    const p = P[pid]; if (!p || p.px == null) return;
    const tr = d3.zoomIdentity.translate(W / 2 - k * p.px, H / 2 - k * p.py).scale(k);
    svg.transition().duration(650).call(zoom.transform, tr);
    showPlacePanel(pid);
  }

  function panelOpen(html) {
    const side = stage.querySelector('#mapside');
    side.innerHTML = `<button class="close">×</button>` + html;
    side.hidden = false;
    side.querySelector('.close').onclick = () => {
      side.hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null;
      gRoutes.selectAll('*').remove(); syncUrlState();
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
    updateOverlay._sig = '';
    updateOverlay();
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
    // 地图聚合严格对重出簇去重（只计初记）
    curList = filteredStories({ onlyMapped: true, dedupCluster: true });
    syncPolityLayer();
    const sel = stage.querySelector('#mapplace');
    const opts = P.filter(p => p.n > 0 && p.lon != null && !p.ow && !p.region).sort((a, b) => b.n - a.n).slice(0, 32);
    sel.innerHTML = '<option value="">飛往熱點州縣…</option>' + opts.map(p => `<option value="${p.pid}">${esc(p.name)}（${p.n}）</option>`).join('');
    updateLegend();
    updateOverlay._sig = '';
    updateOverlay();
    ctx.setCount(curList.length);
  }

  stage.querySelectorAll('#mapmode button').forEach(b => b.onclick = () => {
    state.mapMode = b.dataset.mode;
    stage.querySelectorAll('#mapmode button').forEach(x => x.classList.toggle('on', x === b));
    stage.querySelector('#mapcolor').style.display = state.mapMode === 'event' ? '' : 'none';
    stage.querySelector('#mapside').hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null; gRoutes.selectAll('*').remove();
    syncUrlState();
    updateLegend(); updateOverlay._sig = ''; updateOverlay();
  });
  stage.querySelector('#mapcolor').value = state.colorBy;
  stage.querySelector('#mapcolor').onchange = (e) => { state.colorBy = e.target.value; syncUrlState(); updateLegend(); updateOverlay._sig = ''; updateOverlay(); };
  stage.querySelector('#mapborder').onchange = (e) => { state.mapBorder = e.target.value; syncUrlState(); syncPolityLayer(); };
  stage.querySelector('#mapzin').onclick = () => svg.transition().duration(280).call(zoom.scaleBy, 1.55);
  stage.querySelector('#mapzout').onclick = () => svg.transition().duration(280).call(zoom.scaleBy, 0.65);
  stage.querySelector('#mapreset').onclick = () => {
    stage.querySelector('#mapside').hidden = true; focusPid = null; state.activePlace = null; focusRouteStory = null; gRoutes.selectAll('*').remove();
    syncUrlState();
    svg.transition().duration(600).call(zoom.transform, d3.zoomIdentity);
  };
  stage.querySelector('#mapplace').onchange = (e) => { if (e.target.value) { zoomToPlace(+e.target.value); e.target.value = ''; } };

  recompute();

  // 从“洪邁與寫作”跳来聚焦某驻地
  if (state.focusStage) {
    const stg = hmStages.find(s => s.id === state.focusStage);
    state.focusStage = null;
    if (stg) {
      const k = 3.2;
      setTimeout(() => {
        svg.transition().duration(700).call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * stg.px, H / 2 - k * stg.py).scale(k));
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
      setTimeout(() => svg.transition().duration(800).call(zoom.transform, d3.zoomIdentity.translate(W / 2 - k * mx, H / 2 - k * my).scale(k)), 80);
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
      updateLegend(); updateOverlay._sig = ''; updateOverlay();
      setTimeout(() => { zoomToPlace(r.pl, 4.6); drawStoryRoutes(r); openStory(fs); }, 60);
    } else if (r) setTimeout(() => openStory(fs), 60);
  }

  if (state.focusPlace != null) {
    const pid = state.focusPlace; state.focusPlace = null;
    setTimeout(() => { zoomToPlace(pid, 4.2); }, 80);
  }

  return {
    update() { recompute(); },
    destroy() { hideTip(); },
  };
}
