// app.js — 快速分片启动、全状态深层链接同步、手机端折叠筛选条与后台静默预热
import {
  DB, publicSiteBase, state, defaultFilters, esc, openStory, closeDrawer, closeModal, hideTip, resetTipCache,
  tourById, GROUPS, fetchStaticJSON, ensurePersons, ensureGroupText, ensureAllTexts,
  setUrlSyncHandler, syncUrlState, updateDocTitle, refreshDocTitle,
} from './core.js?v=3.1';
import { initZhConv, installDomZhObserver, getLang, setLang, onLangChange } from './zhconv.js?v=3.1';
import { renderMap } from './map.js?v=3.1';
import { renderTimeline } from './timeline.js?v=3.1';
import { renderWriting } from './writing.js?v=3.1';
import {
  renderStories, renderTellers, renderRetellings, renderTours, renderAbout, renderPersons, renderPerson,
} from './views.js?v=3.1';

const VIEWS = {
  tours: renderTours,
  writing: renderWriting,
  map: renderMap,
  timeline: renderTimeline,
  stories: renderStories,
  persons: renderPersons,
  person: (stage, ctx) => renderPerson(stage, ctx, ctx.param),
  tellers: renderTellers,
  retellings: renderRetellings,
  about: renderAbout,
};
const ROUTE_TITLES = {
  tours: '',
  writing: '洪邁與寫作',
  map: '宋代歷史輿圖',
  timeline: '三層年代年表',
  stories: '故事庫',
  persons: '人物庫',
  tellers: '講述者網絡',
  retellings: '重出與異文',
  about: '方法與說明',
};
const NAV_ALIAS = { person: 'persons' };
const FILTER_ROUTES = new Set(['map', 'timeline', 'stories']);

const YEAR_PRESETS = [
  ['', '全部年代'],
  ['960-1126', '北宋（960–1126）'],
  ['1127-1162', '建炎 · 紹興（1127–1162）'],
  ['1163-1189', '隆興 · 乾道 · 淳熙（1163–1189）'],
  ['1190-1204', '紹熙 · 慶元 · 嘉泰（1190–1204）'],
  ['dated', '全部有年代區間者'],
  ['direct', '衹看原文直接紀年'],
];
const TELL_PRESETS = [
  ['all', '講述：不限'],
  ['any', '有講述來源'],
  ['self', '親歷／目擊'],
  ['chain', '兩手以上轉述'],
];

let currentView = null;
let currentName = null;
let stageEl = null, fbarEl = null;
let searchTimer = null;
let fbarExpandedMobile = false;

function queryObj(qs) {
  const o = {};
  if (!qs) return o;
  for (const kv of qs.split('&')) {
    const idx = kv.indexOf('=');
    const k = idx >= 0 ? kv.slice(0, idx) : kv;
    const v = idx >= 0 ? kv.slice(idx + 1) : '';
    if (k) o[decodeURIComponent(k)] = decodeURIComponent(v || '');
  }
  return o;
}
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const qIdx = h.indexOf('?');
  const path = qIdx >= 0 ? h.slice(0, qIdx) : h;
  const qs = qIdx >= 0 ? h.slice(qIdx + 1) : '';
  const parts = path.split('/');
  return { name: parts[0] || 'tours', param: parts[1] || null, q: queryObj(qs) };
}

// ================================================================ 全状态 URL 深层链接双向同步
function yearParamFromState(years) {
  if (!years) return '';
  if (years[0] === 900 && years[1] === 1300) return 'dated';
  if (years[0] === 901 && years[1] === 1300) return 'direct';
  return `${years[0]}-${years[1]}`;
}

function applyUrlParams(name, q) {
  if (q.tour && tourById(q.tour)) {
    state.tour = q.tour;
    state.filters = defaultFilters();
  } else if ('tour' in q && !q.tour) {
    state.tour = null;
  }

  if (FILTER_ROUTES.has(name)) {
    const f = state.filters;
    if (q.g && GROUPS.some(x => x.k === q.g)) f.group = q.g;
    if (q.m && (q.m === 'all' || (DB.meta && DB.meta.motifs.includes(q.m)))) f.motif = q.m;
    if ('y' in q) {
      const v = q.y;
      if (!v) f.years = null;
      else if (v === 'dated') f.years = [900, 1300];
      else if (v === 'direct') f.years = [901, 1300];
      else if (/^\d+-\d+$/.test(v)) {
        const [a, b] = v.split('-').map(Number);
        f.years = [a, b];
      }
    }
    if (q.tell && TELL_PRESETS.some(x => x[0] === q.tell)) f.tell = q.tell;
    if (q.q != null) f.q = q.q;
  }

  if (name === 'map') {
    if (q.mode && ['event', 'tell', 'hm'].includes(q.mode)) state.mapMode = q.mode;
    if (q.color && ['group', 'motif'].includes(q.color)) state.colorBy = q.color;
    if (q.border && ['auto', 'south', 'north'].includes(q.border)) state.mapBorder = q.border;
    if (q.place != null && q.place !== '' && !isNaN(+q.place)) state.focusPlace = +q.place;
  }

  if (name === 'timeline') {
    if (q.tlc && ['group', 'motif', 'tier'].includes(q.tlc)) state.tlColorMode = q.tlc;
    if ('inf' in q) state.tlShowInferred = q.inf !== '0';
    if ('bnd' in q) state.tlShowBounded = q.bnd !== '0';
    if ('arcs' in q) state.tlShowArcs = q.arcs !== '0';
  }

  if (q.story) state.focusStory = q.story;
}

function buildCurrentHash() {
  const parsed = parseHash();
  // 若用户以 #/story/<id> 直达且抽屉仍打开同一篇，保持简洁直达格式
  if (parsed.name === 'story' && state.selected && parsed.param === state.selected) {
    return `#/story/${encodeURIComponent(state.selected)}`;
  }
  const name = currentName || 'tours';
  const param = state.route.param;
  const base = `#/${name}${param ? '/' + encodeURIComponent(param) : ''}`;
  const params = [];
  const push = (k, v) => { if (v !== '' && v != null) params.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`); };

  if (FILTER_ROUTES.has(name)) {
    const f = state.filters;
    if (state.tour) push('tour', state.tour);
    if (f.group !== 'all') push('g', f.group);
    if (f.motif !== 'all') push('m', f.motif);
    const yp = yearParamFromState(f.years);
    if (yp) push('y', yp);
    if (f.tell !== 'all') push('tell', f.tell);
    if (f.q && f.q.trim()) push('q', f.q.trim());
  }

  if (name === 'map') {
    if (state.mapMode !== 'event') push('mode', state.mapMode);
    if (state.colorBy !== 'group') push('color', state.colorBy);
    if (state.mapBorder !== 'auto') push('border', state.mapBorder);
    if (state.activePlace != null) push('place', state.activePlace);
  } else if (name === 'timeline') {
    if (state.tlColorMode !== 'group') push('tlc', state.tlColorMode);
    if (!state.tlShowInferred) push('inf', '0');
    if (!state.tlShowBounded) push('bnd', '0');
    if (!state.tlShowArcs) push('arcs', '0');
  }

  if (state.selected) push('open', state.selected);
  return params.length ? `${base}?${params.join('&')}` : base;
}

function doSyncUrlState() {
  if (!currentName) return;
  const targetHash = buildCurrentHash();
  if (location.hash !== targetHash) {
    history.replaceState(null, '', targetHash);
  }
  if (!state.selected && currentName !== 'person') {
    updateDocTitle(ROUTE_TITLES[currentName] || '');
  }
}
setUrlSyncHandler(doSyncUrlState);

function activeFilterCount() {
  const f = state.filters;
  let c = 0;
  if (state.tour) c++;
  if (f.group !== 'all') c++;
  if (f.motif !== 'all') c++;
  if (f.years) c++;
  if (f.tell !== 'all') c++;
  return c;
}

// ================================================================ 路由调度
function route() {
  const { name, param, q } = parseHash();
  if (name === 'story' && param) {
    if (!currentName) renderRoute('tours', {}, { keepDrawer: true });
    openStory(param, { skipUrlSync: true });
    return;
  }
  renderRoute(VIEWS[name] ? name : 'tours', q);
}

function renderRoute(name, q, opt = {}) {
  const { param } = parseHash();
  if (currentView && currentView.destroy) { try { currentView.destroy(); } catch (e) {} }
  currentView = null; currentName = name; state.route = { name, param };
  state.activePlace = null;
  hideTip(); closeModal();
  const navName = NAV_ALIAS[name] || name;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('active', a.dataset.route === navName));
  if (!opt.keepDrawer) closeDrawer({ skipUrlSync: true });
  updateDocTitle(ROUTE_TITLES[name] || '');

  applyUrlParams(name, q);

  // 若链接带有文本检索词，确保全文分片已加载
  if (state.filters.q && state.filters.q.trim() && DB.textsLoaded.size < ((DB.meta.textChunks || []).length || 9)) {
    Promise.all([ensureAllTexts(), ensurePersons()]).then(() => {
      if (currentView && currentView.update) currentView.update();
    });
  }

  const view = document.getElementById('view');
  const needFilter = FILTER_ROUTES.has(name);
  view.innerHTML = (needFilter ? `<div id="fbar" class="fbar${fbarExpandedMobile ? ' expanded' : ''}"></div>` : '') + '<div id="stage" class="stage"></div>';
  stageEl = view.querySelector('#stage');
  fbarEl = view.querySelector('#fbar');
  if (needFilter) renderFilterBar();

  const ctx = {
    param,
    setCount(n) {
      const el = document.getElementById('fcount');
      if (el) el.innerHTML = `目前 <b>${n.toLocaleString()}</b> 則`;
    },
    update() { if (currentView && currentView.update) currentView.update(); },
  };
  try {
    currentView = (VIEWS[name] || renderTours)(stageEl, ctx);
    if (q.open && !q.story && DB.byId.has(q.open)) {
      setTimeout(() => openStory(q.open, { skipUrlSync: true }), 60);
    }
  } catch (e) {
    console.error(e);
    stageEl.innerHTML = `<div class="empty">這個視圖出了點問題：${esc(e.message)}<br><br><a class="btn" href="#/tours">回到首頁</a></div>`;
  }
}

// ================================================================ 筛选条（桌面全展开 + 手机端可折叠 + 复制同屏链接）
function renderFilterBar() {
  if (!fbarEl) return;
  const f = state.filters;
  const tour = state.tour ? tourById(state.tour) : null;
  const actCnt = activeFilterCount();
  const groupChips = GROUPS.map(g => `<button class="chip ${f.group === g.k ? 'on' : ''}" data-g="${g.k}">${g.label}</button>`).join('');
  const motifOpts = ['<option value="all">全部類型（8類）</option>', ...DB.meta.motifs.map(m => `<option value="${m}" ${f.motif === m ? 'selected' : ''}>${m}</option>`)].join('');
  const curYear = yearParamFromState(f.years);
  const yearOpts = YEAR_PRESETS.map(([v, l]) => `<option value="${v}" ${curYear === v ? 'selected' : ''}>${l}</option>`).join('');
  const tellOpts = TELL_PRESETS.map(([v, l]) => `<option value="${v}" ${f.tell === v ? 'selected' : ''}>${l}</option>`).join('');

  fbarEl.classList.toggle('expanded', fbarExpandedMobile);
  fbarEl.innerHTML = `
    <div class="fbar-main">
      <input id="fq" type="search" placeholder="繁簡異體通搜：人名、地名、詞語" value="${esc(f.q)}" style="border:1px solid var(--line-2);background:var(--card);border-radius:14px;padding:4px 12px;font-size:12.5px;width:215px;max-width:52vw;outline:none;flex:1 1 160px">
      <button class="fbar-toggle ${actCnt > 0 ? 'active' : ''}" id="ftoggle" type="button">篩選${actCnt > 0 ? ` (${actCnt})` : ''} ▾</button>
      <span class="fcount" id="fcount"></span>
    </div>
    <div class="fbar-collapsible">
      ${tour ? `<div class="fgroup"><span class="flabel">專題</span><span class="chip on" style="cursor:default">${esc(tour.title)}</span><button class="linkbtn" id="fcleartour">× 退出專題</button></div>` : ''}
      <div class="fgroup"><span class="flabel">編</span>${groupChips}</div>
      <div class="fgroup"><select class="sel" id="fmotif">${motifOpts}</select><select class="sel" id="fyear">${yearOpts}</select><select class="sel" id="ftell">${tellOpts}</select></div>
      <button class="linkbtn" id="freset">重置條件</button>
      <button class="linkbtn" id="fshare" title="複製包含當前篩選與視圖模式的分享網址">🔗 複製視圖連結</button>
    </div>`;

  const tog = fbarEl.querySelector('#ftoggle');
  tog.onclick = () => {
    fbarExpandedMobile = !fbarExpandedMobile;
    fbarEl.classList.toggle('expanded', fbarExpandedMobile);
  };

  fbarEl.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { f.group = b.dataset.g; onFilterChange(); });
  fbarEl.querySelector('#fmotif').onchange = (e) => { f.motif = e.target.value; onFilterChange(); };
  fbarEl.querySelector('#fyear').onchange = (e) => {
    const v = e.target.value;
    if (!v) f.years = null;
    else if (v === 'dated') f.years = [900, 1300];
    else if (v === 'direct') f.years = [901, 1300];
    else { const [a, b] = v.split('-').map(Number); f.years = [a, b]; }
    onFilterChange();
  };
  fbarEl.querySelector('#ftell').onchange = (e) => { f.tell = e.target.value; onFilterChange(); };

  const fq = fbarEl.querySelector('#fq');
  const runQuery = async () => {
    f.q = fq.value;
    onFilterChange();
    if (f.q.trim() && DB.textsLoaded.size < ((DB.meta.textChunks || []).length || 9)) {
      await Promise.all([ensureAllTexts(), ensurePersons()]);
      onFilterChange();
    }
  };
  fq.oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(runQuery, 240); };
  fq.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(searchTimer); runQuery(); } };

  fbarEl.querySelector('#freset').onclick = () => {
    state.filters = defaultFilters();
    state.tour = null;
    renderFilterBar();
    syncUrlState();
    if (currentView && currentView.update) currentView.update();
  };

  const shareBtn = fbarEl.querySelector('#fshare');
  shareBtn.onclick = async () => {
    syncUrlState();
    const base = publicSiteBase();
    const sep = base.endsWith('.html') ? '' : '/';
    const fullUrl = `${base}${sep}${buildCurrentHash()}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(fullUrl);
      shareBtn.textContent = '✓ 已複製同屏連結';
      setTimeout(() => { shareBtn.textContent = '🔗 複製視圖連結'; }, 1800);
    }
  };

  const ct = fbarEl.querySelector('#fcleartour');
  if (ct) ct.onclick = () => {
    state.tour = null;
    renderFilterBar();
    syncUrlState();
    if (currentView && currentView.update) currentView.update();
  };
}

function onFilterChange() {
  const f = state.filters;
  if (fbarEl) {
    fbarEl.querySelectorAll('[data-g]').forEach(b => b.classList.toggle('on', b.dataset.g === f.group));
    const tog = fbarEl.querySelector('#ftoggle');
    if (tog) {
      const cnt = activeFilterCount();
      tog.classList.toggle('active', cnt > 0);
      tog.textContent = `篩選${cnt > 0 ? ` (${cnt})` : ''} ▾`;
    }
  }
  syncUrlState();
  if (currentView && currentView.update) currentView.update();
}

// ================================================================ 首屏轻量启动 + 后台静默预载
async function boot() {
  try {
    const [meta, charNorm, zhDict, stories, places, tellers, clusters, timeline, tours, writing, geoArr] = await Promise.all([
      fetchStaticJSON('data/meta.json'),
      fetchStaticJSON('data/char_norm.json'),
      fetchStaticJSON('data/zh_conv.json'),
      fetchStaticJSON('data/stories_index.json'),
      fetchStaticJSON('data/places.json'),
      fetchStaticJSON('data/tellers.json'),
      fetchStaticJSON('data/clusters.json'),
      fetchStaticJSON('data/timeline.json'),
      fetchStaticJSON('data/tours.json'),
      fetchStaticJSON('data/writing.json'),
      Promise.all(['land', 'rivers', 'lakes', 'song', 'jin', 'xixia'].map(n => fetchStaticJSON(`data/geo/${n}.json`))),
    ]);
    initZhConv(zhDict);
    Object.assign(DB, { meta, charNorm, stories, places, tellers, clusters, timeline, tours, writing });
    DB.placeById = places;
    DB.byId = new Map(stories.map(s => [s.id, s]));
    DB.clusterById = new Map(clusters.map(c => [c.cid, c]));
    DB.geo = { land: geoArr[0], rivers: geoArr[1], lakes: geoArr[2], song: geoArr[3], jin: geoArr[4], xixia: geoArr[5], songLiao: null };

    const langSw = document.getElementById('langSwitch');
    const syncLangBtns = () => {
      if (!langSw) return;
      const cur = getLang();
      langSw.querySelectorAll('button[data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === cur));
    };
    if (langSw) {
      syncLangBtns();
      langSw.querySelectorAll('button[data-lang]').forEach(b => {
        b.onclick = () => setLang(b.dataset.lang);
      });
    }
    installDomZhObserver(document.getElementById('app'));
    onLangChange(() => {
      resetTipCache();
      hideTip();
      syncLangBtns();
      refreshDocTitle();
      if (currentView && currentView.onLangChange) currentView.onLangChange();
    });

    document.getElementById('loading').classList.add('hidden');
    if (!location.hash) location.hash = '#/tours';
    window.addEventListener('hashchange', route);
    document.getElementById('brand').onclick = () => { location.hash = '#/tours'; };

    let lastW = window.innerWidth;
    let rzTimer = null;
    window.addEventListener('resize', () => {
      // 移动端软键盘弹出仅改变 height，不重绘整个 SVG 视图以免丢失焦点
      if (Math.abs(window.innerWidth - lastW) < 12) return;
      lastW = window.innerWidth;
      clearTimeout(rzTimer);
      rzTimer = setTimeout(() => {
        if (['map', 'timeline', 'tellers'].includes(currentName)) {
          const q = parseHash().q;
          renderRoute(currentName, q, { keepDrawer: !!state.selected });
        }
      }, 220);
    });
    route();

    // 首屏渲染完成后按空闲帧分片渐进预热（requestIdleCallback 逐片加载，绝不抢占滚轮缩放主线程）
    const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 120));
    const warmQueue = [
      () => ensurePersons().then(() => { if (currentName === 'tours' && currentView && currentView.update) currentView.update(); }),
      ...((DB.meta && DB.meta.textChunks) || ['A', 'B', 'C', 'D', 'ZHI', 'SAN', 'BU', 'JI', 'RZ']).map(g => () => ensureGroupText(g)),
    ];
    const stepWarm = () => {
      if (!warmQueue.length) return;
      const job = warmQueue.shift();
      Promise.resolve(job()).finally(() => setTimeout(() => idle(stepWarm, { timeout: 1200 }), 80));
    };
    setTimeout(() => idle(stepWarm, { timeout: 1200 }), 450);
  } catch (e) {
    console.error(e);
    const l = document.getElementById('loading');
    l.classList.remove('hidden');
    l.innerHTML = `<div style="text-align:center;line-height:2;padding:0 20px">載入資料失敗：${esc(e.message)}<br><span style="font-size:13px;letter-spacing:0">請以本機伺服器開啟（雙擊「啟動世界.cmd」），勿直接以 file:// 打開 index.html。</span></div>`;
  }
}
boot();
