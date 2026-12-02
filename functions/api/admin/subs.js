// GET /api/admin/subs 列表 · POST /api/admin/subs 新增机场订阅源

import { DEFAULT_USER_AGENT, syncSubscription } from '../../lib/fetcher.js'
import { allRows, fail, ok, readJson, run } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method === 'GET') {
    const rows = await allRows(env, 'SELECT * FROM subscriptions ORDER BY id ASC')
    return ok(rows)
  }
  if (request.method === 'POST') return createSubscription(context)
  return fail('不支持的请求方法', 405)
}

async function createSubscription({ request, env }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const name = String(body.name ?? '').trim()
  const url = String(body.url ?? '').trim()
  if (!name) return fail('请填写机场名称', 400)
  if (!/^https?:\/\//i.test(url)) return fail('机场链接必须以 http:// 或 https:// 开头', 400)

  const userAgent = String(body.user_agent || '').trim() || DEFAULT_USER_AGENT
  const result = await run(
    env,
    'INSERT INTO subscriptions (name, url, user_agent, enabled) VALUES (?, ?, ?, ?)',
    name,
    url,
    userAgent,
    1
  )
  const id = Number(result.meta && result.meta.last_row_id)

  const row = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
  let notice = ''
  if (row) {
    const sync = await syncSubscription(env, row)
    if (!sync.ok) {
      const latest = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
      return ok({ subscription: latest, warning: sync.error })
    }
    notice = sync.notice || ''
  }

  const latest = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
  return ok({ subscription: latest, notice })
}
