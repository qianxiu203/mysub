// PUT /api/admin/subs/:id 更新 · DELETE /api/admin/subs/:id 删除

import { fail, ok, readJson, run, toBool } from '../../../lib/util.js'

export async function onRequest(context) {
  const { request, env, params } = context
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return fail('无效的机场 ID', 400)

  if (request.method === 'PUT') return updateSubscription({ request, env, id })
  if (request.method === 'DELETE') return deleteSubscription({ env, id })
  return fail('不支持的请求方法', 405)
}

async function updateSubscription({ request, env, id }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const existing = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
  if (!existing) return fail('机场源不存在', 404)

  const name = body.name === undefined ? existing.name : String(body.name).trim()
  const url = body.url === undefined ? existing.url : String(body.url).trim()
  if (!name) return fail('请填写机场名称', 400)
  if (!/^https?:\/\//i.test(url)) return fail('机场链接必须以 http:// 或 https:// 开头', 400)

  const userAgent = body.user_agent === undefined ? existing.user_agent : String(body.user_agent || '').trim() || existing.user_agent
  const enabled = body.enabled === undefined ? existing.enabled : toBool(body.enabled, existing.enabled) ? 1 : 0

  await run(
    env,
    'UPDATE subscriptions SET name = ?, url = ?, user_agent = ?, enabled = ? WHERE id = ?',
    name,
    url,
    userAgent,
    enabled,
    id
  )

  const row = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
  return ok(row)
}

async function deleteSubscription({ env, id }) {
  const existing = await env.DB.prepare('SELECT id FROM subscriptions WHERE id = ?').bind(id).first()
  if (!existing) return fail('机场源不存在', 404)

  await run(env, 'DELETE FROM group_items WHERE item_type = ? AND item_id = ?', 'sub', id)
  await run(env, 'DELETE FROM subscriptions WHERE id = ?', id)
  return ok({ deleted: id })
}
