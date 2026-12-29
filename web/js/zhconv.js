// zhconv.js — 全站简繁双向精准转换引擎（支持「一简对多繁」「一繁对多简」词组最长前缀消歧 + 原始文本无损缓存）

const STORAGE_KEY = 'hm_zh_lang';
let curLang = 'trad';
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'simp' || saved === 'trad') curLang = saved;
} catch {}

let ready = false;
const t2sChar = new Map();
const s2tChar = new Map();
const t2sPhrases = new Map(); // firstChar -> [[phrase, target], ...] (按长度降序)
const s2tPhrases = new Map();

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'NOSCRIPT']);
const ATTRS = ['placeholder', 'title', 'aria-label'];

let isApplying = false;
let observerRoot = null;
const changeListeners = new Set();

function buildPhraseIndex(obj, outMap) {
  outMap.clear();
  if (!obj) return;
  for (const [ph, tgt] of Object.entries(obj)) {
    if (!ph) continue;
    const fc = ph[0];
    if (!outMap.has(fc)) outMap.set(fc, []);
    outMap.get(fc).push([ph, tgt]);
  }
  for (const arr of outMap.values()) {
    arr.sort((a, b) => b[0].length - a[0].length);
  }
}

export function initZhConv(dict) {
  if (!dict) return;
  t2sChar.clear();
  s2tChar.clear();
  const tc = dict.tc || '';
  for (let i = 0; i < tc.length - 1; i += 2) t2sChar.set(tc[i], tc[i + 1]);
  const sc = dict.sc || '';
  for (let i = 0; i < sc.length - 1; i += 2) s2tChar.set(sc[i], sc[i + 1]);
  buildPhraseIndex(dict.tp, t2sPhrases);
  buildPhraseIndex(dict.sp, s2tPhrases);
  ready = true;
}

function convertWith(str, charMap, phraseMap) {
  if (!str || !ready) return str;
  const n = str.length;
  let out = '';
  let i = 0;
  while (i < n) {
    const ch = str[i];
    // ASCII 快速跳过
    if (ch.charCodeAt(0) < 128) {
      out += ch;
      i++;
      continue;
    }
    const cands = phraseMap.get(ch);
    let hit = false;
    if (cands) {
      for (let k = 0; k < cands.length; k++) {
        const [ph, tgt] = cands[k];
        if (str.startsWith(ph, i)) {
          out += tgt;
          i += ph.length;
          hit = true;
          break;
        }
      }
    }
    if (!hit) {
      out += charMap.get(ch) || ch;
      i++;
    }
  }
  return out;
}

export function toSimp(str) {
  return convertWith(String(str == null ? '' : str), t2sChar, t2sPhrases);
}

export function toTrad(str) {
  return convertWith(String(str == null ? '' : str), s2tChar, s2tPhrases);
}

export function zh(str) {
  if (!str || !ready) return str;
  return curLang === 'simp' ? toSimp(str) : toTrad(str);
}

export function getLang() {
  return curLang;
}

export function onLangChange(fn) {
  changeListeners.add(fn);
}

function shouldSkipEl(el) {
  if (!el || el.nodeType !== 1) return false;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest && el.closest('[data-no-zhconv]')) return true;
  return false;
}

function convertTextNode(node) {
  const p = node.parentElement;
  if (!p || SKIP_TAGS.has(p.tagName)) return;
  if (p.closest && p.closest('[data-no-zhconv]')) return;
  const val = node.nodeValue;
  if (!val || !val.trim()) return;
  if (node._zhOrig === undefined || (node._zhApplied !== undefined && val !== node._zhApplied)) {
    node._zhOrig = val;
  }
  const next = zh(node._zhOrig);
  node._zhApplied = next;
  if (val !== next) node.nodeValue = next;
}

function convertAttrs(el) {
  if (shouldSkipEl(el)) return;
  for (const attr of ATTRS) {
    if (!el.hasAttribute(attr)) continue;
    const cur = el.getAttribute(attr);
    if (!cur) continue;
    const keyOrig = `_zhOrig_${attr}`;
    const keyApp = `_zhApp_${attr}`;
    if (el[keyOrig] === undefined || (el[keyApp] !== undefined && cur !== el[keyApp])) {
      el[keyOrig] = cur;
    }
    const next = zh(el[keyOrig]);
    el[keyApp] = next;
    if (cur !== next) el.setAttribute(attr, next);
  }
}

export function convertSubtree(root) {
  if (!root || !ready) return;
  const prev = isApplying;
  isApplying = true;
  try {
    if (root.nodeType === 3) {
      convertTextNode(root);
      return;
    }
    if (root.nodeType === 1) {
      if (shouldSkipEl(root)) return;
      convertAttrs(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
      let n = walker.nextNode();
      while (n) {
        if (n.nodeType === 3) convertTextNode(n);
        else if (n.nodeType === 1) convertAttrs(n);
        n = walker.nextNode();
      }
    }
  } finally {
    isApplying = prev;
  }
}

export function installDomZhObserver(rootEl) {
  observerRoot = rootEl;
  document.documentElement.lang = curLang === 'simp' ? 'zh-Hans' : 'zh-Hant';
  convertSubtree(rootEl);

  const obs = new MutationObserver((mutations) => {
    if (isApplying || !ready) return;
    isApplying = true;
    try {
      for (const m of mutations) {
        if (m.type === 'characterData') {
          convertTextNode(m.target);
        } else if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            convertSubtree(added);
          }
        }
      }
    } finally {
      isApplying = false;
    }
  });
  obs.observe(rootEl, { childList: true, subtree: true, characterData: true });
}

export function setLang(lang) {
  const next = lang === 'simp' ? 'simp' : 'trad';
  if (next === curLang) return;
  curLang = next;
  try { localStorage.setItem(STORAGE_KEY, curLang); } catch {}
  document.documentElement.lang = curLang === 'simp' ? 'zh-Hans' : 'zh-Hant';
  if (observerRoot) convertSubtree(observerRoot);
  for (const fn of changeListeners) {
    try { fn(curLang); } catch (e) { console.error(e); }
  }
}
