// Cloudflare Pages Function: POST /api/feedback
// 允许读者无需注册/登录 GitHub，直接在网站页面提交考据指正或新创意留言，由边缘节点安全代发至站长 GitHub Issues。

const DEFAULT_REPO = 'Chuanlu1379/hongmai-world';

function jsonResp(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const token = (env.GITHUB_TOKEN || '').trim();
  const repo = (env.GITHUB_REPO || DEFAULT_REPO).trim();

  if (!token) {
    return jsonResp({
      ok: false,
      code: 'TOKEN_NOT_CONFIGURED',
      error: '站長尚未在 Cloudflare 環境變數配置 GITHUB_TOKEN',
    }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResp({ ok: false, error: '無效的請求格式' }, 400);
  }

  // 蜜罐防刷校验（正常用户隐藏字段为空）
  if (body.website && String(body.website).trim() !== '') {
    return jsonResp({ ok: true, issueNumber: 0 });
  }

  const detail = String(body.detail || '').trim();
  if (!detail || detail.length < 2) {
    return jsonResp({ ok: false, error: '請填寫留言或修訂內容' }, 400);
  }
  if (detail.length > 6000) {
    return jsonResp({ ok: false, error: '內容過長，請精簡至 6000 字以內' }, 400);
  }

  const recordId = String(body.recordId || 'SITE').slice(0, 60);
  const targetLabel = String(body.targetLabel || '全站留言與創意建議').slice(0, 140);
  const category = String(body.category || '留言與建議').slice(0, 60);
  const source = String(body.source || '').trim().slice(0, 1000) || '（未附外部文獻）';
  const author = String(body.author || '').trim().slice(0, 100) || '匿名讀者';
  const pageUrl = String(body.pageUrl || '').trim().slice(0, 500);
  const summaryLines = Array.isArray(body.summaryLines)
    ? body.summaryLines.slice(0, 8).map(s => String(s).slice(0, 300))
    : [];

  const tagPrefix = recordId === 'SITE' ? '[讀者留言]' : `[考據指正 ${recordId}]`;
  const title = `${tagPrefix} ${category} — ${targetLabel}`.slice(0, 220);

  const mdLines = [
    `### 【洪邁與他的志異時代】網站直投留言`,
    `- **條目／頁面**：${targetLabel}（\`${recordId}\`）`,
    `- **類別**：${category}`,
    pageUrl ? `- **來源頁面**：${pageUrl}` : '',
    `- **讀者署名**：${author}`,
    '',
  ].filter(Boolean);

  if (summaryLines.length) {
    mdLines.push('#### 關聯站內紀錄', ...summaryLines.map(x => `> ${x}`), '');
  }
  mdLines.push('#### 留言／建議修訂內容', detail, '');
  if (body.source && String(body.source).trim()) {
    mdLines.push('#### 文獻與內證依據', source, '');
  }

  const ghRes = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': 'HongMai-World-Cloudflare-Pages',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({
      title,
      body: mdLines.join('\n'),
    }),
  });

  if (!ghRes.ok) {
    const errTxt = await ghRes.text();
    return jsonResp({
      ok: false,
      code: 'GITHUB_API_ERROR',
      status: ghRes.status,
      error: `GitHub 接口返回錯誤 (${ghRes.status})`,
      detail: errTxt.slice(0, 200),
    }, 502);
  }

  const created = await ghRes.json();
  return jsonResp({
    ok: true,
    issueNumber: created.number,
    issueUrl: created.html_url,
  });
}
