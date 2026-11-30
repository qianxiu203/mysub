// POST /api/admin/groups/:id/reset-token 重新生成订阅令牌，旧链接立即失效。

import { createUniqueToken } from '../../../../lib/groups.js'
import { fail, ok, run } from '../../../../lib/util.js'

export async function onRequest(context) {
  const { request, env, params } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return fail('无效的订阅组 ID', 400)

  const existing = await env.DB.prepare('SELECT id FROM groups WHERE id = ?').bind(id).first()
  if (!existing) return fail('订阅组不存在', 404)

  const token = await createUniqueToken(env)
  await run(env, 'UPDATE groups SET token = ? WHERE id = ?', token, id)

  return ok({ id, token })
}
