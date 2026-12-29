// core.js — 全局状态、站点分享配置、按需分片加载、简繁异体折叠检索、8大类型配色、三层年代生命线与故事抽屉（无校勘记、无底本版本字样）
import { openStoryPosterModal } from './poster.js?v=3.1';
import { openFeedbackModal } from './feedback.js?v=3.1';
import { zh } from './zhconv.js?v=3.1';

export { zh };

export const BUILD_VER = '3.1';

// 公开部署配置：已绑定 GitHub 仓库与 Cloudflare Pages 正式网址
export const SITE_CONFIG = {
  githubRepo: 'Chuanlu1379/hongmai-world',
  publicBaseUrl: 'https://hongmai-world.pages.dev',
};

export function publicSiteBase(customBase = '') {
  if (customBase) return customBase.replace(/\/+$/, '');
  const isLocal = location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.protocol === 'file:';
  const raw = isLocal ? (SITE_CONFIG.publicBaseUrl || `${location.origin}${location.pathname}`) : `${location.origin}${location.pathname}`;
  return raw.replace(/\/+$/, '');
}

let _urlSyncFn = null;
export function setUrlSyncHandler(fn) { _urlSyncFn = fn; }
export function syncUrlState() { if (_urlSyncFn) _urlSyncFn(); }

const DEFAULT_DOC_TITLE = '洪邁與他的志異時代';
let _lastTitleSub = '';
export function updateDocTitle(sub) {
  _lastTitleSub = sub || '';
  document.title = zh(_lastTitleSub ? `${_lastTitleSub} — 洪邁與他的志異時代` : DEFAULT_DOC_TITLE);
}
export function refreshDocTitle() {
  document.title = zh(_lastTitleSub ? `${_lastTitleSub} — 洪邁與他的志異時代` : DEFAULT_DOC_TITLE);
}

export const DB = {
  meta: null, stories: [], places: [], tellers: [], persons: [], clusters: [], timeline: null, tours: [],
  rzNotes: [], writing: null, charNorm: {}, geo: {},
  byId: new Map(), placeById: [], clusterById: new Map(), personById: new Map(), rzNoteById: new Map(),
  textsLoaded: new Set(), textsLoading: new Map(), rzNotesText: null, personsReady: false, personsPromise: null,
};

export const GROUPS = [
  { k: 'all', label: '全部' },
  { k: 'A', label: '甲志', cs: ['甲志'] },
  { k: 'B', label: '乙志', cs: ['乙志'] },
  { k: 'C', label: '丙志', cs: ['丙志'] },
  { k: 'D', label: '丁志', cs: ['丁志'] },
  { k: 'ZHI', label: '支志', cs: ['支甲', '支乙', '支景', '支丁', '支戊', '支庚', '支癸'] },
  { k: 'SAN', label: '三志', cs: ['三志己', '三志辛', '三志壬'] },
  { k: 'BU', label: '志補', cs: ['志補'] },
  { k: 'JI', label: '輯佚', cs: ['再補', '三補', '四補'] },
  { k: 'RZ', label: '容齋', cs: ['容齋隨筆', '容齋續筆', '容齋三筆', '容齋四筆', '容齋五筆'] },
];

export const COLOR = {
  A: '#a8402a', B: '#b3542c', C: '#9c3d25', D: '#b85a3a',
  ZHI: '#b8862f', SAN: '#3f5a82', BU: '#75487a', JI: '#857e70', RZ: '#2e6f6c',
};
export const GROUP_LABEL = { A: '甲志', B: '乙志', C: '丙志', D: '丁志', ZHI: '支志', SAN: '三志', BU: '志補', JI: '輯佚', RZ: '容齋' };

// 合并精简后的 8 大故事类型高辨识度古雅配色
export const MOTIF_COLORS = {
  '幽冥果報': '#8c3b2e',
  '精怪異物': '#587a35',
  '夢兆讖應': '#c08826',
  '仙佛方術': '#2e6f6c',
  '祠廟神祇': '#b0472e',
  '仕宦文事': '#3f5a82',
  '醫藥療疾': '#4c8091',
  '災異世變': '#6e4975',
};

export const BOOK_YEAR = {
  '甲志': { y: 1162, approx: true, note: '約紹興末（據年譜約成於1159–1162）' },
  '乙志': { y: 1166, approx: false, note: '序：乾道二年十二月十八日' },
  '丙志': { y: 1171, approx: false, note: '序：乾道七年五月十八日（贛州）' },
  '丁志': { y: 1188, approx: true, note: '約淳熙末（所載最晚事在淳熙十四年）' },
  '支甲': { y: 1194, approx: false, note: '序：紹熙五年六月一日' },
  '支乙': { y: 1195, approx: false, note: '序：慶元元年二月二十八日' },
  '支景': { y: 1195, approx: false, note: '序：慶元元年十月十三日' },
  '支丁': { y: 1196, approx: false, note: '序：慶元二年三月十九日' },
  '支戊': { y: 1196, approx: false, note: '序：慶元二年七月初五' },
  '支庚': { y: 1196, approx: false, note: '序：慶元二年十二月八日（四十四日成）' },
  '支癸': { y: 1197, approx: false, note: '序：慶元三年五月十四日' },
  '三志己': { y: 1198, approx: false, note: '序：慶元四年四月一日' },
  '三志辛': { y: 1198, approx: false, note: '序：慶元四年六月八日' },
  '三志壬': { y: 1198, approx: false, note: '序：慶元四年九月初六日' },
};

export const RZ_YEAR = {
  '容齋隨筆': { y: 1180, approx: false, note: '序：淳熙七年庚子（建寧）' },
  '容齋續筆': { y: 1192, approx: false, note: '序：紹熙三年三月十日' },
  '容齋三筆': { y: 1196, approx: false, note: '序：慶元二年六月晦日' },
  '容齋四筆': { y: 1197, approx: false, note: '序：慶元三年九月二十四日' },
  '容齋五筆': { y: 1201, approx: true, note: '嘉泰間未竟絕筆（約1201–1202）' },
};

export function groupOf(c) {
  if (!c) return 'A';
  if (c.startsWith('容齋')) return 'RZ';
  if (c === '志補') return 'BU';
  if (c === '再補' || c === '三補' || c === '四補') return 'JI';
  if (c.startsWith('三志')) return 'SAN';
  if (c.startsWith('支')) return 'ZHI';
  return { '甲志': 'A', '乙志': 'B', '丙志': 'C', '丁志': 'D' }[c] || 'A';
}
export function collectColor(c) { return COLOR[groupOf(c)] || '#666'; }
export function bookYearOf(r) {
  if (!r) return null;
  const c = r.ec || r.c;
  if (r.b === 'rz') {
    const rb = RZ_YEAR[c];
    return rb ? { ...rb, collect: c, original: r.c, fromEc: false } : null;
  }
  const b = BOOK_YEAR[c];
  return b ? { ...b, collect: c, original: r.c, fromEc: c !== r.c } : null;
}

export const state = {
  route: { name: 'tours', param: null },
  filters: defaultFilters(),
  selected: null,
  mapMode: 'event',      // 'event' | 'tell' | 'hm'
  mapBorder: 'auto',     // 'auto' | 'south' | 'north'
  colorBy: 'group',
  tlShowArcs: true,
  tlColorMode: 'group',  // 'group' | 'motif' | 'tier'
  tlShowInferred: true,
  tlShowBounded: true,
  tlPlayYear: null,
  focusStory: null,
  focusPlace: null,
  activePlace: null,
  focusStage: null,
  tour: null,
};

// ------------------------------------------------------------ 按需分片加载器（正文 & 人物库 & 北宋底图）
export async function fetchStaticJSON(relPath) {
  const sep = relPath.includes('?') ? '&' : '?';
  const r = await fetch(`${relPath}${sep}v=${BUILD_VER}`);
  if (!r.ok) throw new Error(`${relPath} (${r.status})`);
  return r.json();
}

export async function ensureGroupText(grp) {
  if (!grp || DB.textsLoaded.has(grp)) return;
  if (DB.textsLoading.has(grp)) return DB.textsLoading.get(grp);
  const p = fetchStaticJSON(`data/texts/${grp}.json`).then(mp => {
    for (const [sid, txt] of Object.entries(mp)) {
      const rec = DB.byId.get(sid);
      if (rec) {
        rec.x = txt;
        hayCache.delete(sid);
      }
    }
    DB.textsLoaded.add(grp);
    DB.textsLoading.delete(grp);
  }).catch(err => {
    DB.textsLoading.delete(grp);
    console.warn('Text chunk load warning:', grp, err);
  });
  DB.textsLoading.set(grp, p);
  return p;
}

export async function ensureAllTexts() {
  const chunks = (DB.meta && DB.meta.textChunks) || ['A', 'B', 'C', 'D', 'ZHI', 'SAN', 'BU', 'JI', 'RZ'];
  await Promise.all(chunks.map(g => ensureGroupText(g)));
}

export async function ensureStoryText(r) {
  if (!r || r.x) return;
  await ensureGroupText(r.g || groupOf(r.c));
}

export async function ensurePersons() {
  if (DB.personsReady) return DB.persons;
  if (DB.personsPromise) return DB.personsPromise;
  DB.personsPromise = Promise.all([
    fetchStaticJSON('data/persons.json'),
    DB.rzNotes.length ? Promise.resolve(DB.rzNotes) : fetchStaticJSON('data/rz_notes.json'),
  ]).then(([persons, rzNotes]) => {
    DB.persons = persons;
    DB.personById = new Map(persons.map(p => [p.id, p]));
    DB.rzNotes = rzNotes;
    DB.rzNoteById = new Map(rzNotes.map(n => [n.id, n]));
    DB.personsReady = true;
    hayCache.clear();
    return persons;
  });
  return DB.personsPromise;
}

export async function ensureNorthSongGeo() {
  if (DB.geo.songLiao) return DB.geo.songLiao;
  DB.geo.songLiao = await fetchStaticJSON('data/geo/song_liao.json');
  return DB.geo.songLiao;
}

export async function openRzNoteModal(rzId) {
  // 若该条容斋随笔本身已入世界，直接打开故事卡
  if (DB.byId.has(rzId)) {
    openStory(rzId);
    return;
  }
  await ensurePersons();
  if (!DB.rzNotesText) {
    DB.rzNotesText = await fetchStaticJSON('data/texts/RZ_NOTES.json');
  }
  const meta = DB.rzNoteById.get(rzId);
  const txt = (DB.rzNotesText && DB.rzNotesText[rzId]) || '';
  if (!meta && !txt) return;
  const paras = txt.split(/(?<=[。！？])/).filter(Boolean);
  const chunks = [];
  for (let i = 0; i < paras.length; i += 4) chunks.push(paras.slice(i, i + 4).join(''));
  showModal(`
    <div style="margin-bottom:6px"><span class="badge b-teal">${esc(meta ? meta.c : '容齋隨筆')}</span><span style="font-size:12.5px;color:var(--muted)">${esc(meta ? meta.j : '')} · 考據議論條目（與《夷堅志》互文參照）</span></div>
    <h3>《${esc(meta ? meta.t : rzId)}》</h3>
    <div class="origtext" style="max-height:66vh;overflow-y:auto">${chunks.map(p => `<p style="margin:0 0 10px">${esc(p)}</p>`).join('')}</div>
  `);
}

// ------------------------------------------------------------ 简繁 + 古籍异体统一折叠检索
export function foldStr(str) {
  if (!str) return '';
  const s = String(str).toLowerCase();
  const cn = DB.charNorm || {};
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    out += cn[ch] || ch;
  }
  return out;
}

export function tourById(id) { return (DB.tours || []).find(t => t.id === id) || null; }
export function tourMatch(r, tour) {
  const t = typeof tour === 'string' ? tourById(tour) : tour;
  if (!t) return true;
  if (t.book && r.b !== t.book) return false;
  if (t.year) { if (!r.tm) return false; if (r.tm[0] > t.year[1] || r.tm[1] < t.year[0]) return false; }
  if (t.motifs && t.motifs.length) { if (!(r.m || []).some(m => t.motifs.includes(m))) return false; }
  if (t.placeFilter && t.placeFilter.length) {
    const names = new Set(t.placeFilter);
    let hit = false;
    if (r.pl != null && r.pl >= 0) { const p = DB.placeById[r.pl]; if (p && names.has(p.name)) hit = true; }
    if (!hit && r.ex) {
      for (const ep of r.ex) {
        const pid = Array.isArray(ep) ? ep[0] : ep;
        const p = DB.placeById[pid];
        if (p && names.has(p.name)) { hit = true; break; }
      }
    }
    if (!hit) return false;
  }
  return true;
}

export function defaultFilters() {
  return { group: 'all', motif: 'all', years: null, tell: 'all', q: '' };
}
export function filtersActive() {
  const f = state.filters;
  return f.group !== 'all' || f.motif !== 'all' || !!f.years || f.tell !== 'all' || !!f.q;
}

export function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const GROUP_CS = Object.fromEntries(GROUPS.map(g => [g.k, g.cs || null]));
export function passesFilter(r, f, opt = {}) {
  if (!r) return false;
  if (opt.onlyMapped && !r.by) return false;
  if (opt.dedupCluster && (r.cr === 'variant' || r.cr === 'dup')) return false;
  if (f.group !== 'all') {
    const cs = GROUP_CS[f.group];
    if (cs && !cs.includes(r.ec || r.c)) return false;
  }
  if (f.motif !== 'all' && !(r.m && r.m.includes(f.motif))) return false;
  if (f.years) {
    if (!r.tm) return false;
    if (f.years[0] === 901 && f.years[1] === 1300) {
      // 只看直接纪年
      if (r.ti) return false;
    } else if (r.tm[0] > f.years[1] || r.tm[1] < f.years[0]) {
      return false;
    }
  }
  if (f.tell === 'any' && !r.inf) return false;
  if (f.tell === 'self' && !((r.nr || []).includes('亲历') || (r.nr || []).includes('目击'))) return false;
  if (f.tell === 'chain' && !(r.inf && r.inf.ch && r.inf.ch.length >= 2)) return false;
  if (f.q) {
    const q = foldStr(f.q.trim());
    if (q) {
      const hay = searchHay(r);
      for (const w of q.split(/\s+/)) if (w && !hay.includes(w)) return false;
    }
  }
  return true;
}

const hayCache = new Map();
export function clearHayCache() { hayCache.clear(); }

export function searchHay(r) {
  if (hayCache.has(r.id)) return hayCache.get(r.id);
  const h = [r.t, r.s, r.c, r.j, r.x || '', (r.m || []).join(' ')];
  if (r.tm && r.tm[4]) h.push(r.tm[4]);
  if (r.ta) h.push(r.ta);
  for (const p of r.ppl || []) {
    h.push(p[0], p[2] || '');
    if (p[3] && DB.personById.has(p[3])) {
      const pe = DB.personById.get(p[3]);
      h.push(pe.name);
      if (pe.aliases && pe.aliases.length) h.push(pe.aliases.join(' '));
    }
  }
  const pl = r.pl != null ? DB.placeById[r.pl] : null;
  if (pl) h.push(pl.name, pl.simp, pl.modern || '', (pl.aliases || []).join(' '));
  for (const ep of r.ex || []) {
    const pid = Array.isArray(ep) ? ep[0] : ep;
    const epl = DB.placeById[pid];
    if (epl) h.push(epl.name, epl.modern || '');
  }
  if (r.inf) h.push(r.inf.t, (r.inf.ch || []).join(' '));
  const folded = foldStr(h.join(' '));
  hayCache.set(r.id, folded);
  return folded;
}

export function filteredStories(opt = {}) {
  const f = opt.filters || state.filters;
  const tour = opt.tour !== undefined ? opt.tour : state.tour;
  return DB.stories.filter(r => passesFilter(r, f, opt) && (!tour || tourMatch(r, tour)));
}

export function yearLabel(r) {
  if (!r.tm) return '';
  const [y1, y2] = r.tm;
  return y1 === y2 ? `${y1}` : `${y1}–${y2}`;
}
export function timeTierLabel(r) {
  if (!r.tm) return '年代不詳';
  if (r.ti === 2) return '生卒／成書約束';
  if (r.ti === 1) return '間接考訂';
  return '直接紀年';
}
export function timeText(r, long = false) {
  if (!r.tm) return '年代不詳';
  const [y1, y2, , , raw] = r.tm;
  const yr = y1 === y2 ? `${y1}年` : `${y1}–${y2}年`;
  if (r.ti === 2) return `約束區間 ${yr}`;
  if (r.ti === 1) return `考訂約 ${yr}`;
  if (!long) return raw ? `${raw}（${yr}）` : yr;
  return raw ? `「${raw}」 → 約 ${yr}` : `約 ${yr}`;
}
export function placeName(r) {
  if (r.pl == null || r.pl < 0) return '';
  const p = DB.placeById[r.pl];
  return p ? p.name : '';
}

// ------------------------------------------------------------ 原文证据高亮
const STRIP_RE = /[\s，。、「」『』：；？！（）《》〈〉【】…—\-,.!?;:()“”"'\[\]·]/;
function stripWithMap(text) {
  let s = ''; const map = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!STRIP_RE.test(ch)) { s += ch; map.push(i); }
  }
  return { s, map };
}
function stripStr(q) { let s = ''; for (const ch of (q || '')) if (!STRIP_RE.test(ch)) s += ch; return s; }
export function highlightText(text, r) {
  if (!text) return '<span style="color:var(--muted)">正在載入原文……</span>';
  const evs = [];
  if (r.ev && r.ev.i) evs.push({ q: r.ev.i, cls: 'ev-inf', prio: 1 });
  if (r.ev && r.ev.p) evs.push({ q: r.ev.p, cls: 'ev-place', prio: 2 });
  if (r.ev && r.ev.t) evs.push({ q: r.ev.t, cls: 'ev-time', prio: 3 });
  else if (r.ta && r.ti === 1) evs.push({ q: r.ta, cls: 'ev-time', prio: 3 });
  if (!evs.length) return esc(text);
  const { s, map } = stripWithMap(text);
  const ranges = [];
  for (const e of evs) {
    const qs = stripStr(e.q);
    if (!qs) continue;
    let idx = s.indexOf(qs);
    if (idx < 0 && qs.length > 4) idx = s.indexOf(qs.slice(0, Math.floor(qs.length * 0.7)));
    if (idx < 0) continue;
    const a = map[idx], b = (idx + qs.length - 1 < map.length) ? map[idx + qs.length - 1] + 1 : text.length;
    ranges.push({ a, b, cls: e.cls, prio: e.prio });
  }
  if (!ranges.length) return esc(text);
  ranges.sort((x, y) => x.prio - y.prio);
  const accepted = [];
  for (const rg of ranges) {
    if (!accepted.some(o => rg.a < o.b && o.a < rg.b)) accepted.push(rg);
  }
  accepted.sort((x, y) => x.a - y.a);
  let out = '', pos = 0;
  for (const rg of accepted) {
    if (rg.a < pos) continue;
    out += esc(text.slice(pos, rg.a)) + `<mark class="${rg.cls}">` + esc(text.slice(rg.a, rg.b)) + '</mark>';
    pos = rg.b;
  }
  out += esc(text.slice(pos));
  return out;
}

// ------------------------------------------------------------ tooltip & modal（1000Hz 指针事件全异步 rAF 合批：mousemove 内零 DOM 读写、零强制同步回流、零 MutationObserver）
let _lastTipHtml = '';
let _pendingTipHtml = null;
let _tipVisible = false;
let _tipX = 0, _tipY = 0;
let _tipW = 220, _tipH = 64;
let _tipRaf = 0;

function flushTipFrame() {
  _tipRaf = 0;
  const t = document.getElementById('tooltip');
  if (!t) return;
  if (!_tipVisible) {
    if (!t.classList.contains('hidden')) t.classList.add('hidden');
    return;
  }
  if (t.classList.contains('hidden')) t.classList.remove('hidden');
  if (_pendingTipHtml !== null && _pendingTipHtml !== _lastTipHtml) {
    _lastTipHtml = _pendingTipHtml;
    t.innerHTML = zh(_pendingTipHtml);
    _tipW = t.offsetWidth || 220;
    _tipH = t.offsetHeight || 64;
  }
  _pendingTipHtml = null;
  const pad = 14;
  let x = _tipX + pad, y = _tipY + pad;
  if (x + _tipW > window.innerWidth - 8) x = _tipX - _tipW - pad;
  if (y + _tipH > window.innerHeight - 8) y = _tipY - _tipH - pad;
  t.style.transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`;
}

export function resetTipCache() { _lastTipHtml = ''; _pendingTipHtml = null; }
export function showTip(html, ev) {
  _tipVisible = true;
  _pendingTipHtml = html;
  _tipX = ev.clientX;
  _tipY = ev.clientY;
  if (!_tipRaf) _tipRaf = requestAnimationFrame(flushTipFrame);
}
export function moveTip(ev) {
  _tipX = ev.clientX;
  _tipY = ev.clientY;
  if (_tipVisible && !_tipRaf) _tipRaf = requestAnimationFrame(flushTipFrame);
}
export function hideTip() {
  if (!_tipVisible) return;
  _tipVisible = false;
  _pendingTipHtml = null;
  if (!_tipRaf) _tipRaf = requestAnimationFrame(flushTipFrame);
}

export function showModal(html) {
  const m = document.getElementById('modal');
  m.innerHTML = `<div class="mbox">${html}</div>`;
  m.classList.remove('hidden');
  m.onclick = (e) => { if (e.target === m) closeModal(); };
}
export function closeModal() { const m = document.getElementById('modal'); m.classList.add('hidden'); m.innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeDrawer(); } });

// ------------------------------------------------------------ story drawer
export async function openStory(id, opt = {}) {
  const r = DB.byId.get(id);
  if (!r) return;
  state.selected = id;
  updateDocTitle(`《${r.t}》（${r.c}）`);
  const d = document.getElementById('drawer');
  const bd = document.getElementById('drawer-backdrop');
  d.classList.add('open'); d.classList.remove('closed'); d.setAttribute('aria-hidden', 'false');
  if (bd) {
    bd.classList.remove('hidden');
    bd.onclick = () => closeDrawer();
  }
  if (!opt.skipUrlSync) syncUrlState();
  // 若正文分片尚未就绪，先展示骨架并瞬时补载分片
  if (!r.x) {
    d.innerHTML = storyCardHTML(r);
    wireDrawer(d, r);
    await Promise.all([ensureStoryText(r), DB.personsReady ? Promise.resolve() : ensurePersons()]);
    if (state.selected !== id) return;
  }
  d.innerHTML = storyCardHTML(r);
  wireDrawer(d, r);
}
export function closeDrawer(opt = {}) {
  const wasOpen = state.selected != null;
  const d = document.getElementById('drawer');
  const bd = document.getElementById('drawer-backdrop');
  d.classList.remove('open'); d.classList.add('closed'); d.setAttribute('aria-hidden', 'true');
  if (bd) bd.classList.add('hidden');
  state.selected = null;
  if (wasOpen && !opt.skipUrlSync) {
    updateDocTitle('');
    syncUrlState();
  }
}

function chainHTML(inf) {
  const nodes = [];
  let list = [...new Set((inf.ch || []).filter(Boolean))];
  if (!list.length) list = [inf.t || '佚名'];
  list.forEach((c, i) => {
    if (i) nodes.push('<span class="infarrow">→</span>');
    const isTeller = (c === inf.t);
    const place = isTeller && inf.o != null && inf.o >= 0 && DB.placeById[inf.o] ? ' · ' + esc(DB.placeById[inf.o].name) : '';
    nodes.push(`<span class="infnode"${isTeller ? ' style="border-color:var(--gold)"' : ''}>${esc(c)}${place}</span>`);
  });
  nodes.push('<span class="infarrow">→</span><span class="infnode" style="border-color:var(--accent);color:var(--accent)">洪邁</span>');
  return nodes.join('');
}

// 诚实绘制区间与听闻时间的三节点生命线
function lifebarSVG(r) {
  const tm = r.tm;
  const bk = bookYearOf(r);
  const tt = r.tt; // [y1, y2, raw] 听闻/采录时间
  const W = 480, H = 76, L = 18, R = W - 16;
  const minEv = tm ? tm[0] : 1080;
  const y0 = Math.min(1060, minEv - 8), y1 = 1204;
  const x = (y) => L + (Math.min(y1, Math.max(y0, y)) - y0) / (y1 - y0) * (R - L);
  const col = collectColor(r.ec || r.c);
  let s = `<svg class="lifebar" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">`;
  s += `<line x1="${L}" y1="48" x2="${R}" y2="48" stroke="#c9b693" stroke-width="1"/>`;
  const tickStep = (y1 - y0) > 160 ? 20 : 10;
  for (let yy = Math.ceil(y0 / tickStep) * tickStep; yy <= 1200; yy += tickStep) {
    s += `<line x1="${x(yy)}" y1="45" x2="${x(yy)}" y2="51" stroke="#b8a583"/><text x="${x(yy)}" y="64" font-size="9.5" fill="#8a7963" text-anchor="middle">${yy}</text>`;
  }
  let evMid = null;
  if (tm) {
    const [a, b] = tm;
    evMid = (a + b) / 2;
    const tierTxt = r.ti === 2 ? '約束區間 ' : r.ti === 1 ? '事件·考訂 ' : '事件 ';
    if (a === b) {
      const hollow = r.ti ? '#fbf6e9' : col;
      s += `<circle cx="${x(a)}" cy="48" r="5" fill="${hollow}" stroke="${col}" stroke-width="2"/>`;
      s += `<text x="${x(a)}" y="35" font-size="10.5" fill="#6b563c" text-anchor="${a > 1172 ? 'end' : 'middle'}">${tierTxt}${a}</text>`;
    } else {
      const xa = x(a), xb = Math.max(xa + 5, x(b));
      const dash = r.ti === 2 ? 'stroke-dasharray="2 2"' : (r.ti === 1 ? 'stroke-dasharray="4 2"' : '');
      s += `<rect x="${xa}" y="44" width="${xb - xa}" height="8" rx="4" fill="${col}" fill-opacity="${r.ti === 2 ? '.16' : '.28'}" stroke="${col}" stroke-width="1.2" ${dash}/>`;
      s += `<text x="${(xa + xb) / 2}" y="35" font-size="10" fill="#6b563c" text-anchor="${b > 1178 ? 'end' : 'middle'}">${tierTxt}${a}–${b}</text>`;
    }
  } else {
    s += `<text x="${L + 4}" y="35" font-size="10.5" fill="#a08e76">事件年代不詳</text>`;
  }
  // 听闻/任所中间节点
  if (tt) {
    const tx = x((tt[0] + tt[1]) / 2);
    s += `<circle cx="${tx}" cy="48" r="3.8" fill="#a9792b" stroke="#fff8ea" stroke-width="1.2"/>`;
    s += `<text x="${tx}" y="74" font-size="9.5" fill="#8a6019" text-anchor="middle">采錄 ${tt[0] === tt[1] ? tt[0] : tt[0] + '–' + tt[1]}</text>`;
  }
  if (bk) {
    const bx = x(bk.y);
    s += `<line x1="${bx}" y1="39" x2="${bx}" y2="56" stroke="#2e6f6c" stroke-width="2.5"/>`;
    s += `<text x="${bx}" y="35" font-size="10" fill="#2e6f6c" text-anchor="${bx > W - 75 ? 'end' : 'middle'}">${bk.fromEc ? '初記' : ''}${r.ec || r.c} ${bk.y}${bk.approx ? '?' : ''}</text>`;
    if (evMid != null) {
      const ex = x(evMid);
      const mid = (ex + bx) / 2, h = Math.min(26, Math.abs(bx - ex) / 3 + 8);
      s += `<path d="M ${ex} 48 Q ${mid} ${48 - h} ${bx} 48" fill="none" stroke="${col}" stroke-width="1.3" stroke-dasharray="3 2" opacity=".7"/>`;
      const d1 = Math.max(0, bk.y - tm[1]), d2 = Math.max(0, bk.y - tm[0]);
      const dTxt = tm[0] === tm[1] ? `相距約 ${bk.y - tm[0]} 年` : `相距約 ${d1}–${d2} 年`;
      if (bk.y >= tm[0]) {
        s += `<text x="${mid}" y="${Math.max(11, 48 - h - 3)}" font-size="9.8" fill="#7a6a58" text-anchor="middle">${dTxt}</text>`;
      }
    }
  }
  s += '</svg>';
  return s;
}

export function storyCardHTML(r) {
  const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
  const inf = r.inf;
  const cl = r.cl ? DB.clusterById.get(r.cl) : null;
  const bk = bookYearOf(r);
  const [y1, y2, prec, cert, raw] = r.tm || [null, null, null, null, ''];
  const later = (r.tm && bk && r.tm[0] > bk.y + 1);
  const exs = (r.ex || []).map(ep => {
    const pid = Array.isArray(ep) ? ep[0] : ep;
    const role = Array.isArray(ep) ? ep[1] : '';
    const p = DB.placeById[pid];
    return p ? { p, role } : null;
  }).filter(Boolean);
  const flags = (r.f || []).filter(x => x !== 'supplement');
  const flagLabel = { lacuna: '原文有闕字', lacuna_title: '題有闕文', ids_glyph: '含古異體字構件', quotation: '他書轉引' };

  const head = [];
  head.push(`<span class="badge ${r.b === 'rz' ? 'b-teal' : 'b-accent'}">${r.b === 'rz' ? '容齋五筆' : '夷堅志 · ' + esc(r.c)}</span>`);
  if (r.ec && r.ec !== r.c) head.push(`<span class="badge b-muted">初記歸於 ${esc(r.ec)}</span>`);
  if (cl) head.push(`<span class="badge b-gold">${r.cr === 'primary' ? '重出 · 初記' : r.cr === 'dup' ? '衍重' : '異文 · 參見'}</span>`);

  let h = `<div class="dhead"><div class="dhandle" aria-hidden="true"></div><button class="dclose" title="關閉">×</button>
    <div class="dsub">${head.join('')}${esc(r.j)}</div>
    <div class="dtitle">${esc(r.t)}</div>
    <div class="dsub">${esc(r.s || '')}</div></div><div class="dbody">`;

  const tagHtml = [];
  for (const m of (r.m || [])) tagHtml.push(`<span class="tag motif" style="background:${MOTIF_COLORS[m] || '#a8402a'}1c;color:${MOTIF_COLORS[m] || '#8a3320'}">${esc(m)}</span>`);
  for (const n of (r.nr || [])) tagHtml.push(`<span class="tag">${esc(n)}</span>`);
  if (r.sup) tagHtml.push('<span class="tag ow">超自然</span>');
  for (const fl of flags) if (flagLabel[fl]) tagHtml.push(`<span class="tag">${flagLabel[fl]}</span>`);
  if (tagHtml.length) h += `<div style="margin:2px 0 4px">${tagHtml.join('')}</div>`;

  h += '<div class="dsec"><h4>事件 · 采錄 · 成書生命線</h4>' + lifebarSVG(r) + '</div>';

  // 时 · 地 · 人
  h += '<div class="dsec"><h4>時 · 地 · 人</h4><div class="kv">';
  if (r.tm) {
    const yr = y1 === y2 ? `${y1} 年` : `${y1}–${y2} 年`;
    if (r.ti === 2) {
      h += `<div class="k">事件年代</div><div class="v"><b>${yr}</b> ` +
        `<span class="badge b-indigo">生卒／成書約束區間</span>` +
        (r.tw ? `<div class="evquote">${esc(r.tw)}</div>` : '') + '</div>';
    } else if (r.ti === 1) {
      h += `<div class="k">事件年代</div><div class="v"><b>約 ${yr}</b> ` +
        `<span class="badge b-gold">間接考訂</span>` +
        `<span class="badge ${cert === '高' ? 'b-teal' : 'b-gold'}">把握：${esc(cert)}</span>` +
        (r.ta || r.tw ? `<div class="evquote">線索：「${esc(r.ta || '')}」${r.tw ? ' — ' + esc(r.tw) : ''}</div>` : '') +
        (r.tnw ? `<div class="evquote">區間收窄依據：${esc(r.tnw)}</div>` : '') + '</div>';
    } else {
      h += `<div class="k">事件年代</div><div class="v"><span class="raw">${esc(raw || '')}</span> <b>→ ${prec === 'year' ? '' : '約 '}${yr}</b> ` +
        `<span class="badge ${prec === 'year' ? 'b-teal' : 'b-gold'}">${prec === 'year' ? '具體年份' : '區間'}</span>` +
        `<span class="badge ${cert === '高' ? 'b-teal' : cert === '中' ? 'b-gold' : 'b-muted'}">把握：${esc(cert)}</span>` +
        (r.ev && r.ev.t ? `<div class="evquote">原文：「${esc(r.ev.t)}」</div>` : '') +
        (r.tnw ? `<div class="evquote">多源收窄依據：${esc(r.tnw)}</div>` : '') +
        (later ? `<div class="evquote" style="border-color:var(--accent);color:var(--accent)">此年代晚於本編常規成書年（${bk.y}），屬後出補入或異文成分。</div>` : '') +
        '</div>';
    }
  } else {
    h += '<div class="k">事件年代</div><div class="v" style="color:var(--muted)">不詳（原文無可定錨的年代或人物生卒上下限）</div>';
  }
  if (r.tt) {
    const tty = r.tt[0] === r.tt[1] ? `${r.tt[0]} 年` : `${r.tt[0]}–${r.tt[1]} 年`;
    h += `<div class="k">洪邁采錄</div><div class="v">${esc(r.tt[2])}（約 ${tty}）</div>`;
  }
  if (pl) {
    h += `<div class="k">事件地點</div><div class="v"><span class="raw">${esc(pl.name)}</span> ` +
      (pl.aliases && pl.aliases.length ? `<small style="color:var(--muted)">（又作 ${esc(pl.aliases.slice(0, 4).join('、'))}）</small> ` : '') +
      (pl.ow ? '<span class="tag ow">幽冥 · 仙鄉 · 虛境</span>' :
        pl.region ? `<span class="badge b-indigo">${esc(pl.modern)}（空間範圍域）</span>` :
        (pl.modern ? `<span class="badge b-teal">今 ${esc(pl.modern)}</span>` : '<span class="badge b-muted">方位未定</span>')) +
      (r.ev && r.ev.p ? `<div class="evquote">原文：「${esc(r.ev.p)}」</div>` : '') + '</div>';
  } else {
    h += '<div class="k">事件地點</div><div class="v" style="color:var(--muted)">原文未明言</div>';
  }
  if (exs.length) {
    h += `<div class="k">關聯地點</div><div class="v">${exs.map(({ p, role }) =>
      `<span class="tag ${p.ow ? 'ow' : 'place'}" title="${esc(p.modern || '')}">${esc(p.name)}${role && role !== '其他' ? `<small style="opacity:.75"> · ${esc(role)}</small>` : ''}</span>`
    ).join('')}</div>`;
  }
  if (r.ppl && r.ppl.length) {
    h += `<div class="k">人物</div><div class="v">${r.ppl.map(p => {
      const nm = p[0], tp = p[1] || '', role = p[2] || '', pid = p[3] || '';
      const tail = `<small style="color:var(--muted)">${esc(tp)}${role ? ' · ' + esc(role) : ''}</small>`;
      if (pid) {
        const pe = DB.personById.get(pid);
        const canon = pe ? pe.name : '';
        const suffixSplit = !!(pe && pe.split) && canon && canon.startsWith(nm) && canon !== nm;
        const disp = suffixSplit ? canon : nm;
        const showArrow = canon && canon !== nm && !suffixSplit && !canon.startsWith(nm);
        return `<a class="tag person" href="#/person/${esc(pid)}" data-person="${esc(pid)}">${esc(disp)}${showArrow ? ` <small style="color:var(--teal)">→ ${esc(canon)}</small>` : ''} ${tail}</a>`;
      }
      return `<span class="tag">${esc(nm)} ${tail}</span>`;
    }).join('')}</div>`;
  }
  h += '</div></div>';

  // 讲述来历
  const hubPlace = (DB.writing && DB.writing.collectHub && DB.writing.collectHub[r.ec || r.c]) || '';
  h += '<div class="dsec"><h4>傳聞與編纂來歷</h4>';
  if (inf) {
    h += `<div class="infchain">${chainHTML(inf)}</div>`;
    const meta = [];
    if (inf.md) meta.push(`方式：${esc(inf.md)}`);
    if (inf.sc && inf.sc !== '本篇') meta.push(`範圍：${esc(inf.sc)}`);
    if (inf.o != null && inf.o >= 0 && DB.placeById[inf.o]) meta.push(`講述者籍貫：${esc(DB.placeById[inf.o].name)}`);
    if (hubPlace) meta.push(`本編成書駐地：${esc(hubPlace)}`);
    if (meta.length) h += `<div style="font-size:12.5px;color:var(--muted)">${meta.join(' ｜ ')}</div>`;
    if (inf.ev) h += `<div class="evquote">原文歸因：「${esc(inf.ev)}」</div>`;
    if (inf.inh && inf.ifr) h += `<div style="margin-top:4px"><a href="#/story/${esc(inf.ifr)}" class="linkbtn" data-open="${esc(inf.ifr)}">歸因見於：${esc((DB.byId.get(inf.ifr) || {}).t || inf.ifr)} →</a></div>`;
  } else {
    h += `<div style="color:var(--muted);font-size:13px">原文未標講述人（或為洪邁直書所聞${hubPlace ? `，成書於${esc(hubPlace)}` : ''}）。</div>`;
  }
  h += '</div>';

  // 异文簇
  if (cl) {
    h += '<div class="dsec"><h4>重出與異文（文本內證優先）</h4><div class="cbox">';
    h += `<div><span class="cbasis">${esc(cl.basisLabel)}</span> ｜ 初記歸於 <b>${esc(cl.eff)}</b>（${esc((cl.members.find(m => m.id === cl.primary) || {}).j || '')}）</div>`;
    h += `<div style="margin-top:4px">${esc(cl.note)}</div>`;
    if (cl.quote) h += `<div class="evquote" style="margin-top:4px">內證：「${esc(cl.quote)}」</div>`;
    h += '<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">';
    for (const m of cl.members) {
      if (m.id === r.id) continue;
      h += `<a class="chip" href="#/story/${esc(m.id)}" data-open="${esc(m.id)}">${m.role === 'primary' ? '初記' : m.role === 'dup' ? '衍重' : '異文'} · ${esc(m.c)}《${esc(m.t)}》</a>`;
    }
    h += '</div></div></div>';
  }

  // 原文（无任何校勘记）
  h += '<div class="dsec"><h4>原文</h4>';
  h += '<div class="origlegend"><span><i style="background:rgba(232,190,70,.55)"></i>年代句</span><span><i style="background:rgba(80,160,150,.4)"></i>地點句</span><span><i style="background:rgba(150,110,190,.4)"></i>歸因句</span></div>';
  h += `<div class="origtext">${highlightText(r.x, r)}</div></div>`;

  // 操作栏（含古籍竖版故事签导出、直达分享链接与无后端考据指正）
  h += '<div class="dactions">';
  h += `<button class="btn accent" data-act="poster">📜 生成故事籤海報</button>`;
  h += `<button class="btn" data-act="map">在輿圖中查看${exs.length ? '（含路徑）' : ''}</button>`;
  h += `<button class="btn ghost" data-act="timeline">在年表中查看</button>`;
  if (cl) h += `<button class="btn ghost" data-act="compare">對照異文原文</button>`;
  h += `<button class="btn ghost" data-act="copylink">複製本篇連結</button>`;
  h += `<button class="btn ghost" data-act="feedback">指正／補充考據</button>`;
  h += '</div></div>';
  return h;
}

function wireDrawer(d, r) {
  d.querySelector('.dclose').onclick = () => closeDrawer();
  // 手机端下滑表头手势关闭抽屉
  const headEl = d.querySelector('.dhead');
  if (headEl) {
    let sy = 0, sx = 0;
    headEl.ontouchstart = (e) => { if (e.touches[0]) { sy = e.touches[0].clientY; sx = e.touches[0].clientX; } };
    headEl.ontouchend = (e) => {
      const t = e.changedTouches && e.changedTouches[0];
      if (t && (t.clientY - sy) > 60 && Math.abs(t.clientX - sx) < 60) closeDrawer();
    };
  }
  d.querySelectorAll('[data-open]').forEach(a => a.onclick = (e) => { e.preventDefault(); openStory(a.dataset.open); });
  d.querySelectorAll('[data-person]').forEach(a => a.onclick = (e) => { e.preventDefault(); const pid = a.dataset.person; closeDrawer({ skipUrlSync: true }); location.hash = '#/person/' + pid; });
  const act = (name, fn) => { const b = d.querySelector(`[data-act="${name}"]`); if (b) b.onclick = fn; };
  act('poster', () => openStoryPosterModal(r.id));
  act('map', () => { closeDrawer({ skipUrlSync: true }); location.hash = `#/map?story=${r.id}`; });
  act('timeline', () => { closeDrawer({ skipUrlSync: true }); location.hash = `#/timeline?story=${r.id}`; });
  act('compare', () => openCompare(r.cl));
  act('feedback', () => openFeedbackModal({ kind: 'story', record: r }));
  act('copylink', () => {
    const base = publicSiteBase();
    const sep = base.endsWith('.html') ? '' : '/';
    const url = `${base}${sep}#/story/${r.id}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url);
      const b = d.querySelector('[data-act="copylink"]');
      if (b) { b.textContent = '✓ 已複製連結'; setTimeout(() => { b.textContent = '複製本篇連結'; }, 1600); }
    }
  });
}

const SIM_CACHE = new Map();
export function similarity(a, b) {
  if (!a || !b || !a.x || !b.x) return 0.92;
  const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
  if (SIM_CACHE.has(key)) return SIM_CACHE.get(key);
  const grams = s => { const m = new Map(); const n = s.length; for (let i = 0; i < n - 2; i++) { const g = s.slice(i, i + 3); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a.x), B = grams(b.x); let inter = 0; for (const [g, c] of A) if (B.has(g)) inter += Math.min(c, B.get(g));
  const sim = (2 * inter) / ((a.x.length - 2 + b.x.length - 2) || 1);
  SIM_CACHE.set(key, sim); return sim;
}

export async function openCompare(cid) {
  const cl = DB.clusterById.get(cid); if (!cl) return;
  const ms = cl.members.map(m => DB.byId.get(m.id)).filter(Boolean);
  await Promise.all(ms.map(m => ensureStoryText(m)));
  let h = `<h3>${esc(cl.title)} · 原文對照</h3><div style="font-size:13px;color:var(--muted);margin-bottom:10px">${esc(cl.basisLabel)} — ${esc(cl.note)}</div><div class="compare">`;
  for (const m of ms) {
    h += `<div class="col"><h5>${esc(m.c)} · ${esc(m.j)} · 《${esc(m.t)}》${cl.members.find(x => x.id === m.id).role === 'primary' ? ' · 初記' : ''}</h5>` + (m.x || '').split(/(?<=[。！？])/).map(p => `<p>${esc(p)}</p>`).join('') + '</div>';
  }
  h += '</div>';
  showModal(h);
}

export function miniStoryHTML(r, extra = '') {
  const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
  const tm = r.tm ? (r.ti === 2 ? `約束 ${r.tm[0]}–${r.tm[1]}` : r.ti === 1 ? `考訂約 ${r.tm[0] === r.tm[1] ? r.tm[0] : r.tm[0] + '–' + r.tm[1]}` : `${r.tm[4] || ''} ${r.tm[0] === r.tm[1] ? r.tm[0] : r.tm[0] + '–' + r.tm[1]}`.trim()) : '年代不詳';
  return `<div class="mini-story" data-open="${esc(r.id)}"><div class="mt">${esc(r.t)} <small style="color:var(--muted);font-weight:400">${esc(r.c)}${r.ec && r.ec !== r.c ? '→' + esc(r.ec) : ''}</small></div>
    <div class="mm">${esc(tm)}${pl ? ' · ' + esc(pl.name) : ''}${extra ? ' · ' + esc(extra) : ''}</div>${r.s ? `<div class="mm" style="color:var(--ink-2)">${esc(r.s)}</div>` : ''}</div>`;
}
export function bindStoryLinks(root) {
  root.querySelectorAll('[data-open]').forEach(el => {
    el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openStory(el.dataset.open); };
  });
}
