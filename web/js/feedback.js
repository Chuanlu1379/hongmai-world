// feedback.js — 站内免登录直投留言与考据指正模块：读者无需 GitHub 账号，直接在网页提交，通过 Cloudflare Pages Function 自动写入站长 GitHub Issues
import {
  DB, publicSiteBase, esc, timeText, timeTierLabel, showModal, closeModal,
} from './core.js?v=3.1';

const STORY_CATEGORIES = [
  '年代考訂／上下限區間收窄',
  '歷史地名／今地坐標定位',
  '人物消歧／CBDB 仕履對齊',
  '講述歸因／重出異文內證',
  '原文標點／文字校訂',
  '網站新創意／功能建議',
  '其他留言',
];

const PERSON_CATEGORIES = [
  '同名異人拆分／字號官稱歸并',
  'CBDB 人物錨定／生卒仕履補充',
  '與《容齋隨筆》互文線索補充',
  '人物小傳／朝代身分修正',
  '網站新創意／功能建議',
  '其他留言',
];

const SITE_CATEGORIES = [
  '網站新創意／功能與視覺建議',
  '年代／地名／人物考據指正',
  '重出異文／原文文字校訂',
  '其他留言與交流',
];

export function openFeedbackModal(opts = {}) {
  const kind = opts.kind || 'story';
  const rec = opts.record || null;

  let targetLabel = '全站通用留言與創意建議';
  let recordId = 'SITE';
  let currentSummaryLines = [];
  let pageUrl = `${publicSiteBase()}/${location.hash || '#/about'}`;

  if (kind === 'story' && rec) {
    const pl = (rec.pl != null && rec.pl >= 0) ? DB.placeById[rec.pl] : null;
    recordId = rec.id;
    targetLabel = `${rec.c} · ${rec.j} · 《${rec.t}》（${rec.id}）`;
    pageUrl = `${publicSiteBase()}/#/story/${rec.id}`;
    currentSummaryLines = [
      `篇目編號：${rec.id}（${rec.c}${rec.ec && rec.ec !== rec.c ? '，初記歸於 ' + rec.ec : ''} · ${rec.j} · 《${rec.t}》）`,
      `當前年代：[${timeTierLabel(rec)}] ${timeText(rec, true)}`,
      `當前地點：${pl ? `${pl.name}${pl.modern ? '（今 ' + pl.modern + '）' : ''}` : '未定'}`,
      `講述歸因：${rec.inf ? `${rec.inf.t || (rec.inf.ch || []).join('→') || '有歸因'}${rec.inf.md ? '（' + rec.inf.md + '）' : ''}` : '未標講述人'}`,
    ];
  } else if (kind === 'person' && rec) {
    recordId = rec.id;
    targetLabel = `人物實體：${rec.name}（${rec.id}）`;
    pageUrl = `${publicSiteBase()}/#/person/${rec.id}`;
    const c = rec.cbdb;
    currentSummaryLines = [
      `人物編號：${rec.id} · 正名：${rec.name}${rec.type ? '（' + rec.type + '）' : ''}`,
      `原文別稱：${(rec.aliases && rec.aliases.length) ? rec.aliases.join('、') : '無'}`,
      `CBDB 對齊：${c ? `CBDB #${c.id}（${c.b || '?'}–${c.d || '?'}，籍貫 ${(c.addr || []).join('/') || '未詳'}）` : '尚未綁定 CBDB'}`,
      `涉及篇數：${rec.n} 篇`,
    ];
  }

  const cats = kind === 'person' ? PERSON_CATEGORIES : (kind === 'site' ? SITE_CATEGORIES : STORY_CATEGORIES);
  const modalTitle = kind === 'site' ? '讀者留言 · 網站新創意與考據指正' : '考據指正／補充線索留言';
  const placeholderTxt = kind === 'site'
    ? '歡迎寫下您對本站的新創意、交互建議，或任何文史考據線索……'
    : '例如：據文中某官職任期或地方志記載，本篇事件年代可收窄至乾道四至六年間（1168–1170）；或某地名應定位於今某省某縣……';

  showModal(`
    <button class="mclose" title="關閉">×</button>
    <h3>${esc(modalTitle)}</h3>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">
      無需註冊或登入任何帳號，填寫後點擊「直接提交留言」即可送達站長後台。
    </div>
    <div class="fb-form">
      ${currentSummaryLines.length ? `<div class="fb-summary">${currentSummaryLines.map(ln => `<div>${esc(ln)}</div>`).join('')}</div>` : ''}
      <input type="text" id="fbHp" autocomplete="off" tabindex="-1" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0;height:0;width:0">
      <div>
        <label for="fbCat">留言或指正類別</label>
        <select id="fbCat">${cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
      </div>
      <div>
        <label for="fbDetail">留言或建議內容（必填）</label>
        <textarea id="fbDetail" placeholder="${esc(placeholderTxt)}"></textarea>
      </div>
      <div>
        <label for="fbSource">文獻依據／參考出處（選填，考據指正推薦附上）</label>
        <input id="fbSource" type="text" placeholder="例如：《宋史》卷… ／ 《景定建康志》 ／ 本書互見內證（創意留言可留空）">
      </div>
      <div>
        <label for="fbAuthor">您的稱呼或聯絡方式（選填，便於致謝或回覆）</label>
        <input id="fbAuthor" type="text" placeholder="稱呼、機構或郵箱（可匿名留空）">
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px">
        <button class="btn accent" id="fbSubmitDirect">✉ 直接提交留言</button>
        <button class="btn ghost" id="fbCopyMd">📋 複製內容備份</button>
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
  const hpEl = modal.querySelector('#fbHp');
  const submitBtn = modal.querySelector('#fbSubmitDirect');
  const msgEl = modal.querySelector('#fbMsg');

  function buildMarkdown() {
    const cat = catEl.value;
    const detail = detailEl.value.trim() || '（待填寫具體內容）';
    const src = srcEl.value.trim() || '（未附外部文獻）';
    const author = authorEl.value.trim() || '匿名讀者';
    return [
      `### 【洪邁與他的志異時代】讀者留言 — ${targetLabel}`,
      `- **條目編號**：\`${recordId}\``,
      `- **類別**：${cat}`,
      `- **直達連結**：${pageUrl}`,
      `- **讀者署名**：${author}`,
      '',
      ...(currentSummaryLines.length ? ['#### 關聯站內紀錄', ...currentSummaryLines.map(x => `> ${x}`), ''] : []),
      '#### 留言／建議內容',
      detail,
      '',
      '#### 文獻依據',
      src,
    ].join('\n');
  }

  submitBtn.onclick = async () => {
    const detail = detailEl.value.trim();
    if (!detail) {
      msgEl.style.color = 'var(--accent)';
      msgEl.textContent = '請先填寫「留言或建議內容」再點擊提交。';
      detailEl.focus();
      return;
    }

    submitBtn.disabled = true;
    const origText = submitBtn.textContent;
    submitBtn.textContent = '正在提交……';
    msgEl.style.color = 'var(--muted)';
    msgEl.textContent = '正在傳送留言……';

    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          recordId,
          targetLabel,
          category: catEl.value,
          detail,
          source: srcEl.value.trim(),
          author: authorEl.value.trim(),
          pageUrl,
          summaryLines: currentSummaryLines,
          website: hpEl.value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        msgEl.style.color = 'var(--teal)';
        msgEl.textContent = data.issueNumber
          ? `✓ 提交成功！感謝您的留言（已收錄為第 #${data.issueNumber} 號反饋）。`
          : '✓ 提交成功！感謝您的寶貴留言。';
        detailEl.value = '';
        srcEl.value = '';
      } else {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(buildMarkdown());
        }
        msgEl.style.color = 'var(--accent)';
        if (data.code === 'TOKEN_NOT_CONFIGURED') {
          msgEl.textContent = '站內直投接口尚未激活（站長在 Cloudflare 配置 GITHUB_TOKEN 後即生效）；已自動將您的留言複製到剪貼簿以免遺失。';
        } else {
          msgEl.textContent = `當前為本機離線環境或接口暫不可用（${data.error || res.status}），已自動將您的留言複製到剪貼簿。`;
        }
      }
    } catch {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(buildMarkdown());
      }
      msgEl.style.color = 'var(--accent)';
      msgEl.textContent = '當前處於離線預覽環境，已自動將您的結構化留言複製到剪貼簿。';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = origText;
    }
  };

  modal.querySelector('#fbCopyMd').onclick = async () => {
    if (!detailEl.value.trim()) {
      msgEl.style.color = 'var(--accent)';
      msgEl.textContent = '請先填寫留言內容再複製。';
      detailEl.focus();
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(buildMarkdown());
      msgEl.style.color = 'var(--teal)';
      msgEl.textContent = '✓ 已複製留言內容至剪貼簿。';
    }
  };
}
