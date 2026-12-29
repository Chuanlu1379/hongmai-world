// writing.js — “洪邁與寫作”主叙事视图：宦游行迹 × 各编成书加速度 × 自序与佚序原典 × 《夷坚》《容斋》一体两面互文
import {
  DB, state, esc, collectColor, miniStoryHTML, bindStoryLinks, openRzNoteModal,
} from './core.js?v=3.1';

export function renderWriting(stage) {
  const W = DB.writing || { stages: [], profiles: [], prefaces: [], lostPrefaces: [], intertextHighlights: [] };
  let activeIdx = 0;

  stage.innerHTML = `<div class="view-scroll">
    <div class="page-head" style="flex-direction:column;align-items:flex-start;gap:6px">
      <h2>洪邁與寫作：平生宦遊、耳目與筆墨</h2>
      <div class="desc">《夷堅志》四百二十卷與《容齋隨筆》五筆並非閉門虛構，而是洪邁（1123–1202）在五十二年仕宦遷徙與晚年歸老中，隨處聽聞、隨手追錄的產物。從早年十八年成《甲志》，到暮年居鄱陽「四十四日成《支庚》」、幼子洪櫰立侍案旁督寫《隨筆》，此頁還原洪邁「走到哪、聽到哪、寫到哪」的真實著述現場。</div>
    </div>

    <div class="statrow" style="max-width:1180px">
      <div class="stat"><b>1123–1202</b><span>洪邁生卒（享年八十）</span></div>
      <div class="stat"><b>13 階段</b><span>宦遊駐地與奉使金國行迹</span></div>
      <div class="stat"><b>52 年</b><span>《夷堅志》三十二編著述跨度</span></div>
      <div class="stat"><b>44 日</b><span>《支庚》百三十五事最快成書紀錄</span></div>
      <div class="stat"><b>16 篇</b><span>現存洪邁親筆自序（另存佚序紀要 7 組）</span></div>
      <div class="stat"><b>${(W.intertextHighlights || []).length}+</b><span>《夷堅》×《容齋》雙重書寫核心人物</span></div>
    </div>

    <!-- 一、宦游行迹与采风驻地 -->
    <div class="dsec" style="margin-top:18px"><h4>一、洪邁宦遊行迹與採風駐地（點擊階段查看當期故事與成書）</h4></div>
    <div class="wr-grid">
      <div class="stage-list" id="wrStages"></div>
      <div class="stage-detail" id="wrStageDetail"></div>
    </div>

    <!-- 二、「身益老而著書益速」：成书节奏与记忆距离 -->
    <div class="dsec" style="margin-top:24px"><h4>二、「身益老而著書益速」：各編成書節奏、駐地與記憶距離</h4></div>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px;line-height:1.75">
      早期各編（甲、乙、丙、丁）每隔五至十八年方成一書，所記事件中位數距成書約 25–40 年（多追述北宋末與建炎紹興初舊聞）；自紹熙元年（1190）末由會稽歸老鄱陽後，進入驚人的高產期，短短數月即成一編，所記幾乎全是近數年內四方賓客與鄉里卜者的新鮮見聞。
    </div>
    <div style="overflow-x:auto">
      <table class="pace-table">
        <thead>
          <tr><th>編次</th><th>成書時間</th><th>成書駐地</th><th>撰寫耗時／節奏</th><th>現存入庫</th><th>事件中位年</th><th>記憶距離</th><th>主要供稿人</th><th>序跋自述要點</th></tr>
        </thead>
        <tbody>
          ${W.profiles.map(p => {
            const maxGap = 40;
            const barW = p.memoryGap != null ? Math.max(6, Math.min(90, Math.round(Math.abs(p.memoryGap) / maxGap * 90))) : 0;
            const tellTxt = (p.topTellers || []).slice(0, 3).map(([nm, c]) => `${esc(nm)}(${c})`).join('、') || '—';
            return `<tr>
              <td><b style="color:${collectColor(p.collect)}">${esc(p.collect)}</b></td>
              <td style="white-space:nowrap">${esc(p.dateStr)}</td>
              <td style="white-space:nowrap"><span class="tag place">${esc(p.hub)}</span></td>
              <td><b>${esc(p.pace)}</b></td>
              <td>${p.nStories} 則</td>
              <td>${p.medianEventYear != null ? Math.round(p.medianEventYear) + ' 年' : '—'}</td>
              <td style="white-space:nowrap">${p.memoryGap != null ? `<span class="pacebar" style="width:${barW}px;background:${collectColor(p.collect)}"></span>約 ${p.memoryGap} 年` : '—'}</td>
              <td style="font-size:12px">${tellTxt}</td>
              <td style="font-size:12.5px;color:var(--ink-2);max-width:340px">${esc(p.highlight)}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>

    <!-- 三、洪迈自序原典与《宾退录》佚序考 -->
    <div class="dsec" style="margin-top:28px"><h4>三、洪邁親筆自序原典（現存 ${W.prefaces.length} 篇，點擊展開全文）</h4></div>
    <div class="pref-cards" id="wrPrefaces">
      ${W.prefaces.map((pr, idx) => `<div class="pref-card" data-pidx="${idx}">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="badge ${pr.book === '容齋隨筆' ? 'b-teal' : 'b-accent'}">${esc(pr.book)}</span>
          <span class="badge b-gold">${esc(pr.hub)}</span>
          <small style="color:var(--muted)">${esc(pr.dateStr)}</small>
        </div>
        <h4>${esc(pr.title)}</h4>
        <div class="pbody">${esc(pr.text)}</div>
        <div><button class="linkbtn" data-toggle-pref="${idx}">展開全文 ▾</button></div>
      </div>`).join('')}
    </div>

    <div class="dsec" style="margin-top:24px"><h4>附：原書已佚諸編之序言紀要（據南宋趙與峕《賓退録》撮錄，補見四百二十卷全貌）</h4></div>
    <div class="pref-cards">
      ${W.lostPrefaces.map(lp => `<div class="pref-card">
        <div style="display:flex;align-items:center;gap:6px">
          <span class="badge b-muted">佚編序要</span>
          <span class="badge b-teal">${esc(lp.hub)}</span>
          <small style="color:var(--muted)">${esc(lp.year)}</small>
        </div>
        <h4>${esc(lp.collect)}</h4>
        <div style="font-size:13.5px;line-height:1.8;color:var(--ink-2)">${esc(lp.summary)}</div>
      </div>`).join('')}
    </div>

    <!-- 四、《夷坚志》×《容斋随笔》一体两面互文 -->
    <div class="dsec" style="margin-top:28px"><h4>四、一體兩面：同一人物在《夷堅志》異聞與《容齋隨筆》考論中的雙重書寫</h4></div>
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px;line-height:1.75">
      洪邁左手寫志怪、右手寫考據。同一個歷史人物（如蘇軾、蔡京、秦檜、王安石、韓世忠、父兄洪皓與洪适），在《夷堅志》裡往往連帶著夢兆、祠神與冥報傳聞，而在《容齋隨筆》千餘條札記裡則是史事制度考辨的對象。點擊下方人物或《容齋》篇名可直接對讀原文。
    </div>
    <div class="itx-grid" id="wrItx">
      ${(W.intertextHighlights || []).slice(0, 18).map(it => `<div class="itx-card">
        <div class="ih">
          <span class="in" data-goto-person="${esc(it.pid)}">${esc(it.name)}</span>
          <span class="badge b-accent">夷堅 ${it.yjzCount} 篇</span>
          <span class="badge b-teal">容齋 ${it.rzCount} 條</span>
        </div>
        <div style="font-size:12.5px;line-height:1.75;color:var(--ink-2)">
          容齋考論：${it.rzSample.map(z => `<button class="linkbtn" data-rz="${esc(z.id)}">《${esc(z.t)}》</button>`).join(' ')}
        </div>
      </div>`).join('')}
    </div>
  </div>`;

  const stagesEl = stage.querySelector('#wrStages');
  const detailEl = stage.querySelector('#wrStageDetail');

  function renderStagePanel() {
    stagesEl.innerHTML = W.stages.map((s, i) => `
      <div class="stage-item ${i === activeIdx ? 'active' : ''}" data-sidx="${i}">
        <div class="sy">${s.y1 === s.y2 ? s.y1 + ' 年' : s.y1 + '–' + s.y2 + ' 年'} · ${esc(s.age)}</div>
        <div class="st">${esc(s.role)}</div>
        <div class="sp">駐地：<b>${esc(s.place)}</b>（今${esc(s.modern)}）${s.works.length ? ` · 成書：${s.works.slice(0, 3).join('、')}${s.works.length > 3 ? '等' + s.works.length + '編' : ''}` : ''}</div>
      </div>`).join('');
    stagesEl.querySelectorAll('[data-sidx]').forEach(el => {
      el.onclick = () => { activeIdx = +el.dataset.sidx; renderStagePanel(); };
    });

    const cur = W.stages[activeIdx];
    if (!cur) return;
    // 筛选与此阶段强相关的故事：1) 洪迈采录年 tt 落在该阶段；或 2) 事件发生在该驻地且年代落在该阶段前后；或 3) 该阶段成书编次的代表作
    const related = DB.stories.filter(r => {
      if (r.cr === 'variant' || r.cr === 'dup') return false;
      if (r.tt && r.tt[0] <= cur.y2 && r.tt[1] >= cur.y1) return true;
      const pl = r.pl != null && r.pl >= 0 ? DB.placeById[r.pl] : null;
      if (pl && pl.name === cur.place && r.tm && r.tm[0] <= cur.y2 + 2 && r.tm[1] >= cur.y1 - 3) return true;
      if (cur.works.includes(r.ec || r.c) && ((r.nr || []).includes('亲历') || (pl && pl.name === cur.place))) return true;
      return false;
    }).slice(0, 12);

    detailEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
        <span class="badge b-accent">${cur.y1 === cur.y2 ? cur.y1 + ' 年' : cur.y1 + '–' + cur.y2 + ' 年'}（${esc(cur.age)}）</span>
        <span class="badge b-teal">駐地：${esc(cur.place)}（今 ${esc(cur.modern)}）</span>
        <button class="tool-btn" id="wrFlyMap" style="margin-left:auto">在輿圖查看洪邁行迹 →</button>
      </div>
      <h3>${esc(cur.role)}</h3>
      <p style="font-size:14.5px;line-height:1.9;color:var(--ink-2);margin:8px 0 12px">${esc(cur.desc)}</p>
      ${cur.works.length ? `<div style="margin-bottom:12px"><span style="font-size:12.5px;color:var(--muted)">此期編定／作序：</span>${cur.works.map(w => `<span class="badge" style="color:${collectColor(w)}">${esc(w)}</span>`).join('')}</div>` : ''}
      <div class="dsec"><h4>與此階段駐地／仕履直接相關的故事舉隅（${related.length} 則）</h4>
        <div style="max-height:270px;overflow-y:auto">${related.length ? related.map(r => miniStoryHTML(r)).join('') : '<div style="color:var(--muted);font-size:13px">可點擊右上按鈕在輿圖中瀏覽該駐地周邊故事。</div>'}</div>
      </div>
    `;
    bindStoryLinks(detailEl);
    const fly = detailEl.querySelector('#wrFlyMap');
    if (fly) {
      fly.onclick = () => {
        state.mapMode = 'hm';
        state.focusStage = cur.id;
        location.hash = '#/map?mode=hm';
      };
    }
  }

  renderStagePanel();

  stage.querySelectorAll('[data-toggle-pref]').forEach(btn => {
    btn.onclick = () => {
      const card = btn.closest('.pref-card');
      const exp = card.classList.toggle('expanded');
      btn.textContent = exp ? '收起全文 ▴' : '展開全文 ▾';
    };
  });
  stage.querySelectorAll('[data-goto-person]').forEach(el => {
    el.onclick = () => { location.hash = '#/person/' + el.dataset.gotoPerson; };
  });
  stage.querySelectorAll('[data-rz]').forEach(btn => {
    btn.onclick = () => openRzNoteModal(btn.dataset.rz);
  });

  return { update() {} };
}
