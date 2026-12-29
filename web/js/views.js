// views.js — 故事库 / 讲述者 / 重出与异文(26簇·文本内证第一优先级) / 专题漫游 / 人物(含CBDB仕履+容斋互文) / 方法与说明（无校记、无版本品牌字样）
import {
  DB, state, filteredStories, collectColor, MOTIF_COLORS, openStory,
  showTip, hideTip, esc, miniStoryHTML, bindStoryLinks,
  showModal, openCompare, similarity, tourMatch,
  foldStr, ensurePersons, ensureAllTexts, openRzNoteModal, updateDocTitle,
} from './core.js';
import { openFeedbackModal } from './feedback.js';

let page = 1;
const PAGE_SIZE = 40;

// ================================================================ 故事库
export function renderStories(stage, ctx) {
  stage.innerHTML = `<div class="view-scroll">
    <div class="page-head"><h2>故事庫</h2><div class="desc">《夷堅志》${DB.meta.stats.yjzMapped.toLocaleString()} 則與《容齋隨筆》五筆中的 ${DB.meta.stats.rzStories} 條宋代當世見聞，共 ${DB.meta.stats.stories.toLocaleString()} 則。支援繁簡與古籍異體字通搜（如搜「医药」「科举」「苏轼」「吕德卿」均可精準命中）；點擊任意一則打開故事卡。</div></div>
    <div id="storylist"></div><div class="pager" id="storypager"></div>
    <div id="rznotes" style="margin-top:18px;font-size:12.5px;color:var(--muted)"></div>
  </div>`;
  const listEl = stage.querySelector('#storylist');
  const pagerEl = stage.querySelector('#storypager');
  let sortMode = 'default';

  function update() {
    let list = filteredStories({});
    if (sortMode === 'yearAsc') list = [...list].sort((a, b) => (a.tm ? a.tm[0] : 99999) - (b.tm ? b.tm[0] : 99999));
    else if (sortMode === 'yearDesc') list = [...list].sort((a, b) => (b.tm ? b.tm[0] : -1) - (a.tm ? a.tm[0] : -1));
    else if (sortMode === 'len') list = [...list].sort((a, b) => b.n - a.n);
    ctx.setCount(list.length);
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (page > pages) page = pages;
    const start = (page - 1) * PAGE_SIZE;
    const rows = list.slice(start, start + PAGE_SIZE);
    if (!rows.length) {
      listEl.innerHTML = `<div class="empty">沒有符合條件的故事。試試放寬篩選，或點擊「重置條件」。</div>`;
      pagerEl.innerHTML = ''; return;
    }
    listEl.innerHTML = rows.map((r, i) => {
      const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
      const badges = [];
      badges.push(`<span class="badge" style="color:${collectColor(r.ec || r.c)};border-color:${collectColor(r.ec || r.c)}">${esc(r.ec && r.ec !== r.c ? r.c + ' → ' + r.ec : r.c)}</span>`);
      if (r.cl) badges.push(`<span class="badge b-gold">${r.cr === 'primary' ? '重出·初記' : r.cr === 'dup' ? '衍重' : '異文'}</span>`);
      if (r.ti === 1) badges.push(`<span class="badge b-gold" title="${esc((r.ta || '') + (r.tw ? ' — ' + r.tw : ''))}">間接考訂</span>`);
      else if (r.ti === 2) badges.push(`<span class="badge b-indigo" title="${esc(r.tw || '')}">生卒／成書約束</span>`);
      if ((r.f || []).includes('quotation')) badges.push(`<span class="badge b-muted">他書轉引</span>`);
      const tags = [];
      if (r.tm) {
        const ystr = r.tm[0] === r.tm[1] ? r.tm[0] : `${r.tm[0]}–${r.tm[1]}`;
        tags.push(`<span class="tag time">${r.ti === 2 ? '約束 ' : (r.ti === 1 ? '約 ' : '')}${esc(r.tm[4] || '')} ${ystr}</span>`);
      }
      if (pl) tags.push(`<span class="tag ${pl.ow ? 'ow' : 'place'}">${esc(pl.name)}</span>`);
      for (const m of (r.m || []).slice(0, 2)) tags.push(`<span class="tag motif">${esc(m)}</span>`);
      return `<div class="srow" data-open="${esc(r.id)}">
        <div class="idx">${start + i + 1}</div>
        <div><div class="st">${esc(r.t)}</div><div class="smeta">${badges.join('')}<span style="margin-left:4px">${esc(r.j)}</span> · ${r.n} 字</div>
        <div class="ssum">${esc(r.s || '')}</div></div>
        <div class="tags">${tags.join('')}</div></div>`;
    }).join('');
    bindStoryLinks(listEl);
    pagerEl.innerHTML = `<button id="pgprev" ${page <= 1 ? 'disabled' : ''}>上一頁</button><span>第 ${page} / ${pages} 頁 · 共 ${list.length} 則</span><button id="pgnext" ${page >= pages ? 'disabled' : ''}>下一頁</button>
      <span style="margin-left:14px;color:var(--muted)">排序</span><select class="sel" id="sortsel"><option value="default">按編次</option><option value="yearAsc">年代早→晚</option><option value="yearDesc">年代晚→早</option><option value="len">篇幅長→短</option></select>`;
    pagerEl.querySelector('#pgprev').onclick = () => { page--; update(); stage.querySelector('.view-scroll').scrollTop = 0; };
    pagerEl.querySelector('#pgnext').onclick = () => { page++; update(); stage.querySelector('.view-scroll').scrollTop = 0; };
    const ss = pagerEl.querySelector('#sortsel'); ss.value = sortMode;
    ss.onchange = () => { sortMode = ss.value; page = 1; update(); };
  }
  const noteEl = stage.querySelector('#rznotes');
  noteEl.innerHTML = `《容齋隨筆》五筆共 1,220 條，其中記述宋代當世人物、事件與見聞的 ${DB.meta.stats.rzStories} 條已納入輿圖與年表；其餘 1,032 條前代考據、議論札記作為洪邁著述互文參照保留。<button class="linkbtn" id="showrz">瀏覽並點讀其餘《容齋》考論條目 →</button>`;
  noteEl.querySelector('#showrz').onclick = async () => {
    await ensurePersons();
    const h = `<h3>《容齋隨筆》五筆 · 考據議論條目（${DB.rzNotes.length} 條，點擊可讀原文）</h3><div style="font-size:12.5px;color:var(--muted);margin-bottom:10px">此類條目以史事考辨、經史辭章議論為主，不強入當世輿圖，但與《夷堅志》共同構成洪邁的知識世界。</div><div style="columns:3;column-gap:22px;font-size:12.5px">${DB.rzNotes.map(n => `<div style="padding:2px 0;break-inside:avoid"><button class="linkbtn" data-rzopen="${esc(n.id)}" style="text-align:left;color:var(--ink-2)">${esc(n.c.replace('容齋', ''))}·${esc(n.t)}</button></div>`).join('')}</div>`;
    showModal(h);
    document.querySelectorAll('#modal [data-rzopen]').forEach(b => b.onclick = () => openRzNoteModal(b.dataset.rzopen));
  };
  page = 1;
  update();
  return { update };
}

// ================================================================ 讲述者
export function renderTellers(stage) {
  stage.innerHTML = `<div id="tellerwrap"><svg id="tellersvg"></svg><div id="tellerpanel"></div></div>`;
  const svgEl = stage.querySelector('#tellersvg');
  const panel = stage.querySelector('#tellerpanel');
  const mapped = DB.stories.filter(r => r.by && r.cr !== 'variant' && r.cr !== 'dup');
  const withInf = mapped.filter(r => r.inf);
  const selfN = mapped.filter(r => (r.nr || []).includes('亲历') || (r.nr || []).includes('目击') || (r.inf && (r.inf.md === '亲历' || r.inf.md === '目击')));
  const chainN = withInf.filter(r => [...new Set((r.inf.ch || []).filter(Boolean))].length >= 2);
  const modeCnt = {};
  for (const r of withInf) { const m = r.inf.md || '未詳'; modeCnt[m] = (modeCnt[m] || 0) + 1; }
  const tellers = DB.tellers.slice(0, 88);

  const W = svgEl.clientWidth || 820, H = svgEl.clientHeight || 700;
  const svg = d3.select(svgEl).attr('width', W).attr('height', H);
  svg.selectAll('*').remove();
  const cx = W / 2, cy = H / 2 + 6;
  const maxR = Math.min(W, H) / 2 - 62;
  const nodes = tellers.map((t, i) => {
    const r = 54 + Math.sqrt(i + 1) * (maxR - 60) / Math.sqrt(tellers.length);
    const a = i * 2.399963229728653 - Math.PI / 2;
    return { ...t, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, r: Math.min(18, 3.6 + Math.sqrt(t.n) * 1.9) };
  });
  const g = svg.append('g');
  g.selectAll('line').data(nodes).join('line')
    .attr('x1', cx).attr('y1', cy).attr('x2', d => d.x).attr('y2', d => d.y)
    .attr('stroke', '#2e6f6c').attr('stroke-opacity', d => 0.1 + Math.min(0.5, d.n * 0.03)).attr('stroke-width', d => 0.6 + Math.sqrt(d.n) * 0.42);
  g.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 26).attr('fill', '#a8402a').attr('stroke', '#fff6e8').attr('stroke-width', 3);
  g.append('text').attr('x', cx).attr('y', cy + 5).attr('text-anchor', 'middle').attr('font-size', 15).attr('fill', '#fff6e8').attr('font-family', 'var(--kai)').text('洪邁');
  const nd = g.selectAll('circle.tnode').data(nodes).join('circle').attr('class', 'tnode')
    .attr('cx', d => d.x).attr('cy', d => d.y).attr('r', d => d.r)
    .attr('fill', d => (d.d / Math.max(1, d.n) >= 0.5 ? '#a8402a' : '#2e6f6c')).attr('fill-opacity', .82).attr('stroke', '#fbf2df').attr('stroke-width', 1.2).style('cursor', 'pointer');
  nd.on('mousemove', (e, d) => showTip(`<b>${esc(d.name)}</b><br>供稿 ${d.n} 則（單篇直署 ${d.d} · 整卷／連篇歸因 ${d.i}）`, e))
    .on('mouseleave', hideTip).on('click', (e, d) => { hideTip(); showTeller(d.name); });
  g.selectAll('text.tlab').data(nodes.filter((d, i) => i < 28 || d.n >= 9)).join('text').attr('class', 'tlab')
    .attr('x', d => d.x).attr('y', d => d.y - d.r - 3).attr('text-anchor', 'middle').attr('font-size', d => 10.5 + Math.min(3, d.n * 0.1)).attr('fill', '#3a2b20').attr('pointer-events', 'none')
    .attr('paint-order', 'stroke').attr('stroke', 'rgba(247,240,224,.85)').attr('stroke-width', 3).text(d => `${d.name}${d.n >= 4 ? ' ' + d.n : ''}`);

  function overview() {
    const modes = Object.entries(modeCnt).sort((a, b) => b[1] - a[1]).map(([m, n]) => `<span class="badge b-teal">${esc(m)} ${n}</span>`).join('');
    panel.innerHTML = `<div class="page-head" style="margin-bottom:8px"><h2 style="font-size:26px">講述者網絡</h2></div>
      <div style="font-size:13px;line-height:1.75;color:var(--ink-2);margin-bottom:10px">《夷堅志》的實錄感來自篇末或卷末那句歸因：既有單篇直署（「某人說」），亦有整卷乃至連跨三卷的集中供稿（如晚輩呂德卿、朱從龍、盲卜者徐謙、建昌鄧植等）。講述者已與人物庫消歧對齊，點擊可查看全部供稿故事及人物仕履。</div>
      <div class="statrow"><div class="stat"><b>${withInf.length}</b><span>有講述來源篇章</span></div><div class="stat"><b>${DB.tellers.length}</b><span>可考講述者</span></div>
      <div class="stat"><b>${DB.meta.stats.tellerLinked || 0}</b><span>已對齊人物庫</span></div>
      <div class="stat"><b>${selfN.length}</b><span>親歷／目擊</span></div><div class="stat"><b>${chainN.length}</b><span>兩手以上轉述</span></div></div>
      <div style="margin-bottom:10px">${modes}</div>
      <div class="dsec" style="margin-top:6px"><h4>高頻供稿人 · 前 35 位</h4><div class="tlist" id="tlist"></div></div>`;
    const tl = panel.querySelector('#tlist');
    tl.innerHTML = DB.tellers.slice(0, 35).map((t, i) => `<div class="titem" data-t="${esc(t.name)}"><span style="color:var(--faint);width:22px">${i + 1}</span><span class="tn">${esc(t.name)}${t.aliases && t.aliases.length ? ` <small style="color:var(--muted);font-size:11px">（${esc(t.aliases.join('、'))}）</small>` : ''}${t.pid ? ' <small style="color:var(--teal);font-size:11px">人物</small>' : ''}</span><span class="td">${t.n} 則</span><span class="tc">${Object.keys(t.modes || {}).slice(0, 2).join('/')}</span></div>`).join('');
    tl.querySelectorAll('.titem').forEach(el => el.onclick = () => showTeller(el.dataset.t));
  }
  function showTeller(nm) {
    const t = DB.tellers.find(x => x.name === nm || (x.labels || []).includes(nm)); if (!t) return;
    const arr = t.stories.map(id => DB.byId.get(id)).filter(Boolean);
    const orig = (t.origins || []).map(i => DB.placeById[i]).filter(Boolean).map(p => p.name);
    const chains = arr.filter(r => r.inf && (r.inf.ch || []).length >= 2).slice(0, 8);
    panel.innerHTML = `<button class="linkbtn" id="tback">← 返回總覽</button>
      <h2 style="font-family:var(--kai);font-size:30px;margin:6px 0 2px">${esc(t.name)}</h2>
      <div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">供稿 ${t.n} 則（單篇直署 ${t.d} · 跨篇／整卷歸因 ${t.i}）${orig.length ? ' · 籍貫 ' + esc(orig.join('、')) : ''}${t.aliases && t.aliases.length ? ' · 又作 ' + esc(t.aliases.join('、')) : ''}</div>
      ${t.pid ? `<div style="margin:0 0 8px"><a class="linkbtn" href="#/person/${esc(t.pid)}">人物詳情頁：${esc(t.name)} →</a></div>` : ''}
      <div style="margin-bottom:10px">${Object.entries(t.modes || {}).map(([m, n]) => `<span class="badge b-teal">${esc(m)} ${n}</span>`).join('')}</div>
      ${chains.length ? `<div class="dsec"><h4>多手傳聞鏈</h4>${chains.map(r => `<div style="font-size:12.5px;margin-bottom:4px"><b>${esc(r.t)}</b>：${esc((r.inf.ch || []).join(' → '))} → 洪邁</div>`).join('')}</div>` : ''}
      <div class="dsec"><h4>講述的故事 · ${arr.length} 則</h4>${arr.map(r => miniStoryHTML(r)).join('')}</div>`;
    panel.querySelector('#tback').onclick = overview;
    bindStoryLinks(panel);
  }
  overview();
  return { update() {}, destroy() { hideTip(); } };
}

// ================================================================ 重出与异文（文本内证第一优先级）
export function renderRetellings(stage) {
  ensureAllTexts().then(() => {});
  const cs = DB.clusters;
  const nMembers = cs.reduce((s, c) => s + c.members.length, 0);
  const nInternal = cs.filter(c => c.basis !== 'fallback').length;
  const nFallback = cs.filter(c => c.basis === 'fallback').length;
  const cards = cs.map(c => {
    const prim = c.members.find(m => m.id === c.primary) || c.members[0];
    const pr = DB.byId.get(prim.id);
    const ms = c.members.map(m => {
      const r = DB.byId.get(m.id); if (!r) return '';
      const sim = (m.id === c.primary || !pr || !pr.x || !r.x) ? 1 : similarity(pr, r);
      const roleTxt = m.role === 'primary' ? '初記' : m.role === 'dup' ? '衍重' : '異文';
      return `<div class="member ${m.role}" data-open="${esc(m.id)}">
        <div class="mt">${esc(m.t)} <span class="badge ${m.role === 'primary' ? 'b-accent' : m.role === 'dup' ? 'b-muted' : 'b-gold'}">${roleTxt}</span></div>
        <div class="mm">${esc(m.c)} · ${esc(m.j)} · ${m.n} 字</div>
        <div class="ms">${esc(m.s || '')}</div>
        ${m.id === c.primary ? '<div class="simbar"><i style="width:100%"></i></div><div class="mm" style="margin-top:2px">初記基準</div>' : `<div class="simbar"><i style="width:${Math.round(sim * 100)}%"></i></div><div class="mm" style="margin-top:2px">${pr && pr.x && r.x ? '文字重合度約 ' + (sim * 100).toFixed(0) + '%' : '點擊對照原文'}</div>`}
      </div>`;
    }).join('');
    return `<div class="cluster">
      <div class="chead"><h3>${esc(c.title)}</h3><span class="badge ${c.basis === 'fallback' ? 'b-muted' : 'b-accent'}">${esc(c.basisLabel)}</span><span class="badge b-teal">初記歸於 ${esc(c.eff)}</span><span class="badge b-muted">${c.members.length} 篇</span></div>
      <div class="note">${esc(c.note)}</div>
      ${c.quote ? `<div class="quote">內證依據：「${esc(c.quote)}」</div>` : ''}
      <div class="members">${ms}</div>
      <div style="margin-top:10px"><button class="tool-btn" data-cmp="${esc(c.cid)}">並排對照原文</button></div>
    </div>`;
  }).join('');

  stage.innerHTML = `<div class="view-scroll">
    <div class="page-head"><h2>重出與異文</h2><div class="desc">《夷堅志》在數十年傳抄、重刻與後世輯佚中形成多層文本。本站界定初記歸屬以<b>文本內證為第一優先級</b>——凡有篇內互指、篇末按語、明確晚出紀年、原始歸因保留或他書轉引標記者，一律依內證定其初記（共 <b>${nInternal}</b> 簇）；僅在確無任何文本內證時，方退按較早之編歸併（<b>${nFallback}</b> 簇）。</div></div>
    <div class="statrow" style="max-width:920px">
      <div class="stat"><b>${cs.length}</b><span>審定重出／異文簇</span></div>
      <div class="stat"><b>${nMembers}</b><span>涉及篇目</span></div>
      <div class="stat"><b>${cs.filter(c => c.basis === 'internal' || c.basis === 'internal_chrono').length}</b><span>互指／紀年／歸因內證</span></div>
      <div class="stat"><b>${cs.filter(c => c.basis === 'quotation').length}</b><span>他書轉引內證（輯佚）</span></div>
      <div class="stat"><b>${nFallback}</b><span>無內證 · 從早兜底</span></div>
    </div>
    ${cards}
  </div>`;
  bindStoryLinks(stage);
  stage.querySelectorAll('[data-cmp]').forEach(b => b.onclick = () => openCompare(b.dataset.cmp));
  return { update() {} };
}

// ================================================================ 首页 / 专题漫游
export function toursList() {
  return DB.tours.map(t => {
    const matched = DB.stories.filter(r => r.by && r.cr !== 'variant' && r.cr !== 'dup' && tourMatch(r, t));
    return { ...t, count: matched.length };
  });
}

export function renderTours(stage) {
  const st = DB.meta.stats;
  const ts = toursList();
  const topPlaces = [...DB.places].filter(p => p.n > 0 && p.lon != null && !p.region).sort((a, b) => b.n - a.n).slice(0, 10);
  stage.innerHTML = `<div class="view-scroll">
    <div class="hero">
      <div>
        <div class="sub">洪邁平生宦遊與著述 · 三層時空錨定 · 一條條傳聞鏈</div>
        <h2>把洪邁的筆記攤開成<br>一張可走的世界輿圖</h2>
        <p>五十二年間，洪邁從行在臨安、閩泮福州、北使燕京，一路寫到贛州、建寧、當塗、婺州、會稽與故里鄱陽，留下《夷堅志》與《容齋隨筆》五筆。每一則故事背後，既有<b>事件發生的時空</b>，也有<b>誰在何處講給洪邁、何時編入哪一集</b>的寫作軌跡。</p>
        <div class="hact">
          <a class="btn" href="#/writing">洪邁與寫作主線</a>
          <a class="btn" href="#/map">展開輿圖</a>
          <a class="btn ghost" href="#/timeline">滑動年表</a>
          <a class="btn ghost" href="#/stories" id="randstory">隨意翻一則</a>
        </div>
      </div>
      <div class="minimap-card"><svg id="homeMini" viewBox="0 0 520 330"></svg>
        <div style="font-size:11.5px;color:var(--muted);text-align:center;padding:4px 0 2px">故事空間分布與洪邁成書中心（點的大小＝則數）</div></div>
    </div>
    <div class="statgrid">
      <div class="stat"><b>${st.stories.toLocaleString()}</b><span>入世界總篇數（夷堅 ${st.yjzMapped.toLocaleString()} + 容齋 ${st.rzStories}）</span></div>
      <div class="stat"><b>${st.dated.toLocaleString()}</b><span>可置入年表（${Math.round(st.dated / st.stories * 100)}%，三層年代體系）</span></div>
      <div class="stat"><b>${st.located.toLocaleString()}</b><span>空間可定位（${Math.round(st.located / st.stories * 100)}%，含行旅路徑 ${st.withRoutes.toLocaleString()}）</span></div>
      <div class="stat"><b>${st.informant.toLocaleString()}</b><span>有明確講述歸因（${Math.round(st.informant / st.stories * 100)}%）</span></div>
      <div class="stat"><b>${st.tellers}</b><span>消歧後講述者</span></div>
      <div class="stat"><b>${st.personCbdb.toLocaleString()}</b><span>CBDB 錨定人物（含仕履 ${st.personCbdbPosts.toLocaleString()} 人）</span></div>
      <div class="stat"><b>8 類</b><span>精簡均衡故事類型</span></div>
      <div class="stat"><b>${st.clusters} 簇</b><span>重出異文（內證定案 ${st.clustersInternal} 簇）</span></div>
    </div>
    <div class="page-head" style="margin-top:26px"><h2 style="font-size:26px">專題漫遊</h2><div class="desc">點選任一專題，即可將對應的時間、空間與類型篩選條件一併帶入輿圖或年表。</div></div>
    <div class="cards">
      ${ts.map(t => `<div class="tour-card">
        <h3>${esc(t.title)}</h3><div class="tsub">${esc(t.sub)}</div>
        <p>${esc(t.desc)}</p>
        <div class="tact"><span class="badge b-accent">${t.count} 則</span>
        <a class="btn" href="#/map?tour=${t.id}">在輿圖打開</a><a class="btn ghost" href="#/timeline?tour=${t.id}">在年表打開</a></div>
      </div>`).join('')}
    </div>
    <div style="margin-top:26px;font-size:12.5px;color:var(--muted);line-height:1.9">
      <b style="color:var(--ink-2)">熱點州縣直達</b>：${topPlaces.map(p => `<a href="#/map?place=${p.pid}" class="linkbtn">${esc(p.name)}（${p.n}）</a>`).join(' · ')}
    </div>
  </div>`;
  drawHomeMini(stage.querySelector('#homeMini'));
  const rb = stage.querySelector('#randstory');
  if (rb) rb.onclick = (e) => {
    e.preventDefault();
    const arr = DB.stories.filter(r => r.by && r.tm && r.s);
    const r = arr[Math.floor(Math.random() * arr.length)];
    if (r) openStory(r.id);
  };
  return { update() {} };
}

function drawHomeMini(svgEl) {
  if (!svgEl) return;
  const W = 520, H = 330;
  const svg = d3.select(svgEl);
  svg.selectAll('*').remove();
  const proj = d3.geoMercator().fitExtent([[6, 6], [W - 6, H - 6]], { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[97, 19], [97, 41], [124, 41], [124, 19], [97, 19]]] } });
  const path = d3.geoPath(proj);
  svg.append('rect').attr('width', W).attr('height', H).attr('fill', '#e3ece6');
  svg.append('path').datum(DB.geo.land).attr('d', path).attr('fill', '#ece1c8').attr('stroke', '#c8b590').attr('stroke-width', .5);
  svg.append('path').datum(DB.geo.rivers).attr('d', path).attr('fill', 'none').attr('stroke', '#8fb0ba').attr('stroke-width', .5).attr('opacity', .7);
  svg.append('g').selectAll('path').data(DB.geo.song.features).join('path').attr('d', d => path(d.geometry)).attr('fill', 'rgba(168,64,42,.05)').attr('stroke', 'rgba(150,72,45,.28)').attr('stroke-width', .5);
  const pts = DB.places.filter(p => p.n > 1 && p.lon != null && !p.ow && !p.region).sort((a, b) => b.n - a.n).slice(0, 70);
  svg.append('g').selectAll('circle').data(pts).join('circle')
    .attr('cx', d => proj([d.lon, d.lat])[0]).attr('cy', d => proj([d.lon, d.lat])[1])
    .attr('r', d => Math.min(14, 2 + Math.sqrt(d.n) * 1.25)).attr('fill', '#a8402a').attr('fill-opacity', .46).attr('stroke', '#fbf2df').attr('stroke-width', .8);
  svg.append('g').selectAll('text').data(pts.slice(0, 16)).join('text').attr('x', d => proj([d.lon, d.lat])[0]).attr('y', d => proj([d.lon, d.lat])[1] - Math.min(17, 3 + Math.sqrt(d.n) * 1.25) - 2)
    .attr('text-anchor', 'middle').attr('font-size', 9.5).attr('fill', '#4a3a2c').attr('paint-order', 'stroke').attr('stroke', 'rgba(247,240,224,.9)').attr('stroke-width', 2.5).text(d => d.name);
}

// ================================================================ 人物库 & 人物详情（含 CBDB 仕履 + 容斋互文 + 简繁异体通搜）
let persLimit = 60;
const persState = { q: '', type: 'all', sort: 'n', multi: true };

export function renderPersons(stage) {
  stage.innerHTML = `<div class="view-scroll"><div class="empty">正在載入人物庫……</div></div>`;
  ensurePersons().then(() => {
    const s = DB.meta.stats;
    const splitNames = new Set(DB.persons.filter(p => p.split).map(p => p.splitFrom)).size;
    stage.innerHTML = `<div class="view-scroll">
      <div class="page-head" style="flex-direction:column;align-items:flex-start;gap:6px"><h2>人物庫</h2><div class="desc">跨篇消歧後的《夷堅志》《容齋隨筆》人物實體庫。字號、官稱、諡號已歸并正名，同名異人按上下文與年代校驗拆分，並關聯 CBDB 生卒、科第、任官履歷及《容齋隨筆》考論互文。支援繁簡異體檢索。</div></div>
      <div class="statrow" style="max-width:1180px">
        <div class="stat"><b>${s.personEntities.toLocaleString()}</b><span>人物實體總數</span></div>
        <div class="stat"><b>${s.persons}</b><span>出現 ≥2 篇的核心人物</span></div>
        <div class="stat"><b>${s.personAliasMerged}</b><span>歸并字號／官稱</span></div>
        <div class="stat"><b>${s.personSplit}</b><span>同名拆分實體（自 ${splitNames} 個稱謂）</span></div>
        <div class="stat"><b>${s.personCbdb.toLocaleString()}</b><span>CBDB 錨定（含仕履 ${s.personCbdbPosts.toLocaleString()}）</span></div>
      </div>
      <div class="pers-tools">
        <input type="search" id="pq" placeholder="繁簡異體搜人物：姓名、字號、籍貫、官職…" value="${esc(persState.q)}">
        <span class="fgroup" id="ptypes"></span>
        <label style="font-size:12.5px;cursor:pointer"><input type="checkbox" id="pmulti" ${persState.multi ? 'checked' : ''}> 僅出現 ≥2 篇</label>
        <select class="sel" id="psort"><option value="n">按篇數</option><option value="name">按姓名</option></select>
        <span class="fcount" id="pcount" style="margin-left:auto"></span>
      </div>
      <div class="pers-grid" id="persgrid"></div>
      <div class="pager" id="ppers"></div>
    </div>`;
    const grid = stage.querySelector('#persgrid'); const typesEl = stage.querySelector('#ptypes'); const countEl = stage.querySelector('#pcount'); const pagerEl = stage.querySelector('#ppers');
    const types = ['all', '官员', '士人', '平民', '妇女', '僧道', '医者', '神祇', '鬼', '精怪', '动物', '其他'];
    function renderTypes() {
      typesEl.innerHTML = types.map(t => `<button class="chip ${persState.type === t ? 'on' : ''}" data-pt="${t}">${t === 'all' ? '全部' : t}</button>`).join('');
      typesEl.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { persState.type = b.dataset.pt; persLimit = 60; renderTypes(); draw(); });
    }
    function filtered() {
      const q = foldStr(persState.q.trim());
      let arr = DB.persons.filter(p => {
        if (persState.multi && p.n < 2) return false;
        if (persState.type !== 'all' && p.type !== persState.type) return false;
        if (q) {
          if (!p._folded) {
            const extra = p.cbdb ? ((p.cbdb.alts || []).join(' ') + ' ' + (p.cbdb.addr || []).join(' ') + ' ' + ((p.cbdb.posts || []).map(x => x.slice(0, 2).join('')).join(' '))) : '';
            p._folded = foldStr(p.name + ' ' + (p.aliases || []).join(' ') + ' ' + (p.bio || '') + ' ' + (p.era || '') + ' ' + extra);
          }
          for (const w of q.split(/\s+/)) if (w && !p._folded.includes(w)) return false;
        }
        return true;
      });
      if (persState.sort === 'name') arr = [...arr].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
      return arr;
    }
    function draw() {
      const arr = filtered();
      countEl.innerHTML = `共 <b>${arr.length.toLocaleString()}</b> 位`;
      const show = arr.slice(0, persLimit);
      if (!show.length) { grid.innerHTML = `<div class="empty" style="grid-column:1/-1">沒有符合條件的人物。</div>`; pagerEl.innerHTML = ''; return; }
      grid.innerHTML = show.map(p => {
        const c = p.cbdb || null;
        const al = (p.aliases || []).slice(0, 5);
        const rzCnt = ((DB.writing && DB.writing.personRz && DB.writing.personRz[p.id]) || []).length;
        const cbTxt = c ? [c.b || c.d ? `${c.b || '?'}–${c.d || '?'}` : '', c.addr && c.addr.length ? c.addr.join('/') : '', c.posts && c.posts.length ? `仕履${c.posts.length}條` : ''].filter(Boolean).join(' · ') : '';
        return `<div class="pcard" data-pid="${esc(p.id)}">
          <div class="pn">${esc(p.name)}${p.split ? `<span class="badge b-gold">${p.splitFrom ? '原稱「' + esc(p.splitFrom) + '」' + (p.note ? '·' + esc(p.note) : '') : '同名拆分'}</span>` : ''}<span class="pc">${p.n} 篇${rzCnt ? ` · 容齋${rzCnt}` : ''}</span></div>
          <div class="pa">${p.type ? `<span class="badge" style="color:var(--teal)">${esc(p.type)}</span>` : ''}${p.era ? esc(p.era) + ' ' : ''}${al.length ? '又作 ' + esc(al.join('、')) : ''}</div>
          ${p.bio ? `<div class="pb">${esc(p.bio)}</div>` : ''}
          <div class="pmeta">${cbTxt ? esc(cbTxt) : ''}</div>
        </div>`;
      }).join('');
      grid.querySelectorAll('.pcard').forEach(el => el.onclick = () => { location.hash = '#/person/' + el.dataset.pid; });
      pagerEl.innerHTML = arr.length > persLimit ? `<button id="pmore">顯示更多（已顯 ${show.length} / ${arr.length}）</button>` : `<span style="color:var(--muted)">已顯示全部 ${arr.length.toLocaleString()} 位</span>`;
      const mb = pagerEl.querySelector('#pmore'); if (mb) mb.onclick = () => { persLimit += 60; draw(); };
    }
    stage.querySelector('#pq').oninput = (e) => { persState.q = e.target.value; persLimit = 60; draw(); };
    stage.querySelector('#pmulti').onchange = (e) => { persState.multi = e.target.checked; persLimit = 60; draw(); };
    const ss = stage.querySelector('#psort'); ss.value = persState.sort; ss.onchange = (e) => { persState.sort = e.target.value; draw(); };
    renderTypes(); draw();
  });
  return { update() {} };
}

export function renderPerson(stage, ctx, pid) {
  stage.innerHTML = `<div class="view-scroll"><div class="empty">正在載入人物檔案……</div></div>`;
  ensurePersons().then(() => {
    const p = DB.personById.get(pid);
    if (!p) { stage.innerHTML = `<div class="view-scroll"><div class="empty">未找到該人物。<br><br><a class="btn" href="#/persons">返回人物列表</a></div></div>`; return; }
    updateDocTitle(`${p.name} · 人物庫`);
    const arr = (p.storyIds || []).map(id => DB.byId.get(id)).filter(Boolean);
    const cs = {}; const co = {};
    for (const r of arr) {
      const k = r.ec || r.c; cs[k] = (cs[k] || 0) + 1;
      const seen = new Set();
      for (const m of r.ppl || []) { const q = m[3]; if (q && q !== p.id && !seen.has(q)) { seen.add(q); co[q] = (co[q] || 0) + 1; } }
    }
    const yrs = arr.filter(r => r.tm).map(r => r.tm[0]).sort((a, b) => a - b);
    const coTop = Object.entries(co).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([q, n]) => ({ p: DB.personById.get(q), n })).filter(x => x.p);
    const c = p.cbdb || null;
    const cbits = [];
    if (c) {
      if (c.b || c.d) cbits.push(`生卒：${c.b || '?'}–${c.d || '?'}`);
      if (c.dy) cbits.push(`朝代：${esc(c.dy)}`);
      if (c.addr && c.addr.length) cbits.push(`籍貫：${esc(c.addr.join('、'))}`);
      if (c.alts && c.alts.length) cbits.push(`字號：${esc(c.alts.join('；'))}`);
      if (c.entry && c.entry.length) cbits.push(`科第：${esc(c.entry.join('；'))}`);
    }
    const posts = (c && c.posts) || [];
    const rzLinks = ((DB.writing && DB.writing.personRz && DB.writing.personRz[p.id]) || []);

    let h = `<div class="view-scroll"><div class="person-page">
      <div style="margin-bottom:8px"><a class="linkbtn" href="#/persons">← 人物列表</a></div>
      <div class="pp-head"><h2>${esc(p.name)}</h2>
        <div style="margin-bottom:6px">${p.type ? `<span class="badge" style="color:var(--teal)">${esc(p.type)}</span>` : ''}${p.era ? `<span class="badge b-muted">${esc(p.era)}</span>` : ''}${c && c.dy ? `<span class="badge b-indigo">${esc(c.dy)}</span>` : ''}${p.cbdb ? `<span class="badge b-gold">CBDB #${p.cbdb.id}</span>` : ''}</div>
        <button class="btn ghost" id="pfeedback" style="margin-left:auto;margin-bottom:6px">指正／補充人物考據</button>
      </div>
      <div class="pp-sub">${p.aliases && p.aliases.length ? `原文又作：<b>${esc(p.aliases.join('、'))}</b>　｜　` : ''}入世界故事 <b>${p.n}</b> 篇${yrs.length ? `　｜　事件年約 ${yrs[0]}–${yrs[yrs.length - 1]}` : ''}</div>
      ${p.split ? `<div class="pp-note">同名拆分：原文「${esc(p.splitFrom || '')}」的多次出現按上下文分屬不同人物${p.note ? `；此組為「${esc(p.note)}」` : ''}。</div>` : ''}
      ${p.bio ? `<div class="pp-bio">${esc(p.bio)}</div>` : ''}
      <div class="pp-grid">
        ${c ? `<div class="pp-box"><h4>CBDB 基本資料</h4>${cbits.map(x => `<div>${x}</div>`).join('')}</div>` : ''}
        ${posts.length ? `<div class="pp-box"><h4>CBDB 任官仕履（供時空區間交叉考訂）</h4>${posts.map(([onm, anm, y1, y2]) => {
          const yt = (y1 || y2) ? `${y1 || '?'}–${y2 || y1 || '?'} ` : '';
          return `<div style="font-size:12.5px">· ${esc(yt)}${anm ? `<b>${esc(anm)}</b> ` : ''}${esc(onm)}</div>`;
        }).join('')}</div>` : ''}
        <div class="pp-box"><h4>編次分布</h4>${Object.entries(cs).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="badge" style="color:${collectColor(k)}">${esc(k)} ${n}</span>`).join('')}</div>
      </div>
      ${rzLinks.length ? `<div class="dsec" style="margin-top:14px"><h4>洪邁在《容齋隨筆》中的相關考論互文（${rzLinks.length} 條，點擊閱讀）</h4><div class="cochips">${rzLinks.map(z => `<button class="cochip" data-rz="${esc(z.id)}">${esc(z.c.replace('容齋', ''))} · 《${esc(z.t)}》</button>`).join('')}</div></div>` : ''}
      ${coTop.length ? `<div class="dsec" style="margin-top:14px"><h4>同篇共現人物</h4><div class="cochips">${coTop.map(x => `<span class="cochip" data-goto="${esc(x.p.id)}">${esc(x.p.name)}<b>${x.n}</b></span>`).join('')}</div></div>` : ''}
      <div class="dsec" style="margin-top:14px"><h4>相關故事 · ${arr.length} 則</h4><div id="pstories">${arr.map(r => miniStoryHTML(r)).join('')}</div></div>
    </div></div>`;
    stage.innerHTML = h;
    const pfb = stage.querySelector('#pfeedback');
    if (pfb) pfb.onclick = () => openFeedbackModal({ kind: 'person', record: p });
    stage.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => { location.hash = '#/person/' + el.dataset.goto; });
    stage.querySelectorAll('[data-rz]').forEach(el => el.onclick = () => openRzNoteModal(el.dataset.rz));
    bindStoryLinks(stage);
  });
  return { update() {} };
}

// ================================================================ 方法与说明（不提及任何底本版本与校记）
export function renderAbout(stage) {
  const s = DB.meta.stats;
  const motifRows = DB.meta.motifs.map(m => `<tr><td><b style="color:${MOTIF_COLORS[m]}">${esc(m)}</b></td><td>${esc((DB.meta.motifDesc || {})[m] || '')}</td><td>${DB.stories.filter(r => (r.m || []).includes(m)).length} 則</td></tr>`).join('');
  stage.innerHTML = `<div class="view-scroll"><div class="about">
    <h2>方法與說明</h2>
    <p class="lead">「洪邁與他的故事世界」以洪邁平生宦遊與五十餘年著述為主線，將《夷堅志》與《容齋隨筆》五筆整理成一個可按空間、三層年代區間與傳聞網絡漫遊的數位人文世界。本站的核心原則是：<b>每一項時空與歸因結論皆可回溯原文依據，並把不確定性誠實地畫成區間。</b></p>

    <h3>一、收錄範圍與一體兩面</h3>
    <table>
      <tr><th>著作</th><th>規模</th><th>納入方式</th></tr>
      <tr><td>《夷堅志》</td><td>甲志至三志壬 14 編 180 卷，及志補、再補、三補、四補共 217 卷</td><td>除有目無文及少數非敘事短方外，共 <b>${s.yjzMapped.toLocaleString()}</b> 則故事納入世界。</td></tr>
      <tr><td>《容齋隨筆》五筆</td><td>隨筆、續筆、三筆、四筆、五筆共 1,220 條</td><td>記述宋代當世人物見聞之 <b>${s.rzStories}</b> 條直接進入輿圖與年表；其餘 1,032 條史事考辨與辭章議論保留全文，並與人物庫打通互文對讀。</td></tr>
    </table>

    <h3>二、三層年代體系：盡可能將故事鎖定至精確年份或客觀區間</h3>
    <p>為兼顧精確度與文獻誠實性，全站 <b>${s.dated.toLocaleString()} 則（${Math.round(s.dated / s.stories * 100)}%）</b>有年代範圍的故事嚴格分為三個層級（年表可按層級篩選與開關）：</p>
    <ol>
      <li><b>第一層 · 原文直接紀年（${s.datedDirect.toLocaleString()} 則）：</b>原文明確書寫年號、干支或相對紀年。模糊詞按文獻常規區分（如「某年號初／中／末」收窄至前、中、後段，僅「某年號間」取全期），再與<b>各編序跋成書上限</b>及 <b>CBDB 人物仕履任期／卒年</b>求交集收窄。</li>
      <li><b>第二層 · 間接考訂（${s.datedInferred.toLocaleString()} 則）：</b>原文雖無年號，但含明確歷史事件（靖康之難、偽齊、采石之戰等）、洪邁自述任所（「予守贛」「頃使金國」）或與 CBDB 任官任地精確吻合之仕履，據以考訂出事件區間，卡片均附原文線索與推理說明。</li>
      <li><b>第三層 · 生卒／成書約束區間（${s.datedBounded.toLocaleString()} 則）：</b>針對無具體事年、但含可考 CBDB 人物／講述者生卒科第或南宋政區置年（如「行在臨安府」≥1129、「隆興府」≥1163）的篇章，以客觀下限（TPQ）與各編成書序跋／人物卒年上限（TAQ）求出數學約束區間（僅保留跨度 ≤70 年之有效區間）。其餘 <b>${s.undated}</b> 則無從定錨者留於「年代不詳」，絕不強塞預設值。</li>
    </ol>
    <p>年表頂部直方圖採用<b>「精確到年（實色柱）＋區間按跨度均攤概率密度（淺色疊柱）」</b>雙層繪法，消除傳統將區間全部堆入改元首年所造成的假峰值。</p>

    <h3>三、歷史空間編碼與洪邁著述行迹</h3>
    <ul>
      <li><b>宋金歷史政區對齊：</b>優先綁定 CHGIS 宋、遼、金歷史州府治所坐標，消除現代同名市轄區干擾與同城多點分裂；「河北路」「淮南」「福建路」等宏觀地域以<b>空間範圍圈</b>呈現，陽世祠廟（如東嶽廟）與幽冥仙鄉虛境嚴格區分。</li>
      <li><b>行旅路徑與動態採風中心：</b>保留 <b>${s.withRoutes.toLocaleString()} 則</b>故事中的籍貫、途經與任職關聯地點，點選故事可在輿圖繪出遷徙路徑；「講述採風網」按各編實際成書駐地（臨安、贛州、建寧、鄱陽）動態匯聚，並設「洪邁宦遊行迹」專圖與北宋遼／南宋金動態政區底圖。</li>
    </ul>

    <h3>四、重出與異文界定：文本內證為第一優先級</h3>
    <p>全站審定 <b>${s.clusters} 簇</b>重出與異文，在輿圖、年表與編次分布統計中每簇只計一次，初記歸屬優先級如下：</p>
    <ol>
      <li><b>文本內證第一優先（共 ${s.clustersInternal} 簇）：</b>包含①作者篇內自述互指（如「前志屢書」「復載於此」）與篇末明確參照按語（「此條見支志甲／三志己／支戊／三志辛」）；②明確晚出紀年與原始歸因保留內證（如《俞一郎放生》明書紹熙三年、《黃主簿畫眉》明書慶元二年，晚於甲志成書三十年，知甲志係據後編補入；《觀坑虎》支戊保留「張照遠説」原始歸因）；③輯佚篇明標「《夷堅志》云」或他書節引出處。</li>
      <li><b>從早兜底（僅 ${s.clusters - s.clustersInternal} 簇）：</b>僅在兩篇文字幾同且確無任何互指、紀年衝突或轉引內證時，方歸入成書較早之編。</li>
    </ol>

    <h3>五、精簡後的八大故事類型</h3>
    <table>
      <tr><th>類型</th><th>涵蓋範疇</th><th>涉及篇數</th></tr>
      ${motifRows}
    </table>

    <h3>六、人物跨篇消歧與資料致謝</h3>
    <p>全庫共消歧出 <b>${s.personEntities.toLocaleString()}</b> 個人物實體（出現 ≥2 篇者 ${s.persons} 人），歸并 ${s.personAliasMerged} 個字號／官稱，拆分 ${s.personSplit} 個同名異人實體，並以中國歷代人物傳記資料庫（CBDB）錨定 <b>${s.personCbdb.toLocaleString()}</b> 人（含任官仕履 ${s.personCbdbPosts.toLocaleString()} 人），結合宋代詩文總集作者小傳交叉校驗年代。輿圖底圖採用 Natural Earth 公域自然地理與 CHGIS／Hartwell 歷史政區資料，前端基於本地 D3.js 構建，純靜態離線可用。</p>

    <h3>七、公開分享與學術共創</h3>
    <p>全站視圖、篩選條件、地圖模式及任一故事卡均已同步至網址列，可直接複製連結分享同屏畫面；故事卡內亦支援一鍵生成帶二維碼之古籍豎版「故事籤」海報。若您在閱讀中發現某篇年代上下限可進一步收窄、某古地名或同名人物可補充考訂，歡迎點擊各故事卡與人物頁中的「指正／補充考據」，或直接由下方入口提交勘誤單。</p>
    <div style="margin-top:10px"><button class="btn accent" id="aboutFeedback">提交考據指正／補充線索</button></div>
  </div></div>`;
  const afb = stage.querySelector('#aboutFeedback');
  if (afb) afb.onclick = () => openFeedbackModal({ kind: 'site' });
  return { update() {} };
}
