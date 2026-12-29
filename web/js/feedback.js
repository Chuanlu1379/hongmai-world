// feedback.js — 无后端「学术指正／补充考据」模块：自动带入当前故事或人物字段，支持一键复制结构化 Markdown 勘误单或跳转 GitHub Issue
import {
  DB, SITE_CONFIG, esc, timeText, timeTierLabel, showModal, closeModal,
} from './core.js';

const STORY_CATEGORIES = [
  '年代考訂／上下限區間收窄',
  '歷史地名／今地坐標定位',
  '人物消歧／CBDB 仕履對齊',
  '講述歸因／重出異文內證',
  '原文標點／文字校訂',
  '其他學術建議',
];

const PERSON_CATEGORIES = [
  '同名異人拆分／字號官稱歸并',
  'CBDB 人物錨定／生卒仕履補充',
  '與《容齋隨筆》互文線索補充',
  '人物小傳／朝代身分修正',
  '其他學術建議',
];

export function openFeedbackModal(opts = {}) {
  const kind = opts.kind || 'story';
  const rec = opts.record || null;

  let targetLabel = '全站通用建議';
  let recordId = 'SITE';
  let currentSummaryLines = [];
  let pageUrl = location.href;

  if (kind === 'story' && rec) {
    const pl = (rec.pl != null && rec.pl >= 0) ? DB.placeById[rec.pl] : null;
    recordId = rec.id;
    targetLabel = `${rec.c} · ${rec.j} · 《${rec.t}》（${rec.id}）`;
    pageUrl = `${(SITE_CONFIG.publicBaseUrl || `${location.origin}${location.pathname}`).replace(/\/+$/, '')}/#/story/${rec.id}`;
    currentSummaryLines = [
      `篇目編號：${rec.id}（${rec.c}${rec.ec && rec.ec !== rec.c ? '，初記歸於 ' + rec.ec : ''} · ${rec.j} · 《${rec.t}》）`,
      `當前年代：[${timeTierLabel(rec)}] ${timeText(rec, true)}`,
      `當前地點：${pl ? `${pl.name}${pl.modern ? '（今 ' + pl.modern + '）' : ''}` : '未定'}`,
      `講述歸因：${rec.inf ? `${rec.inf.t || (rec.inf.ch || []).join('→') || '有歸因'}${rec.inf.md ? '（' + rec.inf.md + '）' : ''}` : '未標講述人'}`,
    ];
  } else if (kind === 'person' && rec) {
    recordId = rec.id;
    targetLabel = `人物實體：${rec.name}（${rec.id}）`;
    pageUrl = `${(SITE_CONFIG.publicBaseUrl || `${location.origin}${location.pathname}`).replace(/\/+$/, '')}/#/person/${rec.id}`;
    const c = rec.cbdb;
    currentSummaryLines = [
      `人物編號：${rec.id} · 正名：${rec.name}${rec.type ? '（' + rec.type + '）' : ''}`,
      `原文別稱：${(rec.aliases && rec.aliases.length) ? rec.aliases.join('、') : '無'}`,
      `CBDB 對齊：${c ? `CBDB #${c.id}（${c.b || '?'}–${c.d || '?'}，籍貫 ${(c.addr || []).join('/') || '未詳'}）` : '尚未綁定 CBDB'}`,
      `涉及篇數：${rec.n} 篇`,
    ];
  } else {
    currentSummaryLines = [
      `當前頁面：${location.hash || '#/about'}`,
    ];
  }

  const cats = kind === 'person' ? PERSON_CATEGORIES : STORY_CATEGORIES;
  const repoConfigured = !!(SITE_CONFIG.githubRepo && SITE_CONFIG.githubRepo.includes('/'));

  showModal(`
    <button class="mclose" title="關閉">×</button>
    <h3>學術指正／補充考據線索</h3>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">
      本站為純靜態公開學術項目，歡迎方家就年代上下限、歷史地名定位、人物消歧或重出內證賜教。系統已自動帶入當前條目欄位：
    </div>
    <div class="fb-form">
      <div class="fb-summary">${currentSummaryLines.map(ln => `<div>${esc(ln)}</div>`).join('')}</div>
      <div>
        <label for="fbCat">指正或補充類別</label>
        <select id="fbCat">${cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
      </div>
      <div>
        <label for="fbDetail">建議修訂內容（必填）</label>
        <textarea id="fbDetail" placeholder="例如：據文中某官職任期或地方志記載，本篇事件年代可收窄至乾道四至六年間（1168–1170）；或某地名應定位於今某省某縣……"></textarea>
      </div>
      <div>
        <label for="fbSource">文獻依據／史料出處（選填，推薦附卷次或內證原句）</label>
        <input id="fbSource" type="text" placeholder="例如：《宋史》卷… ／ 《景定建康志》卷… ／ CBDB 任官紀錄 ／ 本書某卷互見內證">
      </div>
      <div>
        <label for="fbAuthor">署名或聯絡方式（選填，便於修訂致謝）</label>
        <input id="fbAuthor" type="text" placeholder="您的稱呼、學術機構或郵箱／GitHub ID（可留空）">
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
        <button class="btn accent" id="fbCopyMd">📋 一鍵複製結構化勘誤單</button>
        <button class="btn ${repoConfigured ? '' : 'ghost'}" id="fbGithub">↗ 跳轉 GitHub Issue 提交</button>
      </div>
      <div id="fbMsg" style="font-size:12.5px;color:var(--teal);min-height:18px;line-height:1.6"></div>
    </div>
  `);

  const modal = document.getElementById('modal');
  modal.querySelector('.mclose').onclick = closeModal;
  const catEl = modal.querySelector('#fbCat');
  const detailEl = modal.querySelector('#fbDetail');
  const srcEl = modal.querySelector('#fbSource');
  const authorEl = modal.querySelector('#fbAuthor');
  const msgEl = modal.querySelector('#fbMsg');

  function buildMarkdown() {
    const cat = catEl.value;
    const detail = detailEl.value.trim() || '（待填寫具體修訂意見）';
    const src = srcEl.value.trim() || '（未附外部文獻）';
    const author = authorEl.value.trim() || '匿名讀者';
    return [
      `### 【洪邁與他的故事世界】考據指正單 — ${targetLabel}`,
      `- **條目編號**：\`${recordId}\``,
      `- **修訂類別**：${cat}`,
      `- **直達連結**：${pageUrl}`,
      `- **回饋署名**：${author}`,
      '',
      '#### 當前站內紀錄',
      ...currentSummaryLines.map(x => `> ${x}`),
      '',
      '#### 建議修訂內容',
      detail,
      '',
      '#### 文獻與內證依據',
      src,
    ].join('\n');
  }

  modal.querySelector('#fbCopyMd').onclick = async () => {
    if (!detailEl.value.trim()) {
      msgEl.style.color = 'var(--accent)';
      msgEl.textContent = '請先在「建議修訂內容」欄填寫您的考據意見，再複製勘誤單。';
      detailEl.focus();
      return;
    }
    const md = buildMarkdown();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(md);
      msgEl.style.color = 'var(--teal)';
      msgEl.textContent = '✓ 已複製結構化 Markdown 勘誤單！可直接貼上發送給作者或在社群／GitHub 貼出。';
    }
  };

  modal.querySelector('#fbGithub').onclick = async () => {
    if (!detailEl.value.trim()) {
      msgEl.style.color = 'var(--accent)';
      msgEl.textContent = '請先填寫「建議修訂內容」，以便自動預填至 GitHub Issue。';
      detailEl.focus();
      return;
    }
    const md = buildMarkdown();
    if (repoConfigured) {
      const title = `[考據指正] ${recordId} ${catEl.value}：${targetLabel}`;
      const issueUrl = `https://github.com/${SITE_CONFIG.githubRepo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(md)}`;
      window.open(issueUrl, '_blank', 'noopener,noreferrer');
      msgEl.style.color = 'var(--teal)';
      msgEl.textContent = '✓ 已在新分頁打開預填好的 GitHub Issue 提交頁。';
    } else {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(md);
      }
      msgEl.style.color = 'var(--ink-2)';
      msgEl.textContent = '✓ 已先為您複製結構化勘誤單！（提示：站長將項目推送至 GitHub 後，在 web/js/core.js 的 SITE_CONFIG.githubRepo 填入 "帳號/倉庫名" 即可直連 Issue 頁。）';
    }
  };
}
