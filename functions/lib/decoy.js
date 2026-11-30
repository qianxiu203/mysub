// 伪装页：根路径与任意未授权路径返回无害静态页，或转发到自定义远程页面。

const DECOY_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Notes</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f8fb; color: #1f2937;
         font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .card { max-width: 520px; margin: 24px; padding: 40px; background: #fff; border: 1px solid #e8edf3; border-radius: 16px;
          box-shadow: 0 8px 24px rgba(15, 23, 42, .06); }
  h1 { margin: 0 0 12px; font-size: 20px; font-weight: 600; letter-spacing: .02em; }
  p { margin: 8px 0; font-size: 14px; line-height: 1.8; color: #64748b; }
  ul { margin: 16px 0 0; padding-left: 18px; font-size: 14px; line-height: 1.9; color: #94a3b8; }
  @media (prefers-color-scheme: dark) {
    body { background: #0f172a; color: #e2e8f0; }
    .card { background: #1e293b; border-color: #334155; box-shadow: none; }
    p, ul { color: #94a3b8; }
  }
</style>
</head>
<body>
  <main class="card">
    <h1>Nothing here yet.</h1>
    <p>This page is a placeholder. Content will appear here later.</p>
    <ul>
      <li>Reading list</li>
      <li>Drafts</li>
      <li>Bookmarks</li>
    </ul>
  </main>
</body>
</html>`

const SAFE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow'
}

export async function decoyResponse(request, env) {
  const remote = env && env.DECOY_HTML_URL
  if (remote) {
    try {
      const upstream = await fetch(remote, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NotesBot/1.0)' },
        redirect: 'follow'
      })
      if (upstream.ok) {
        const body = await upstream.text()
        return new Response(body, { status: 200, headers: { ...SAFE_HEADERS } })
      }
    } catch {
      // 远程页面不可用时回落到内置静态页。
    }
  }
  return new Response(DECOY_HTML, { status: 200, headers: { ...SAFE_HEADERS } })
}
