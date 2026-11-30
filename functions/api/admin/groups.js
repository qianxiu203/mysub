// GET /api/admin/groups 列表 · POST /api/admin/groups 创建订阅组

import {
  createGroupRecord,
  loadGroups,
  normalizeItems,
  validateGroupFields
} from '../../lib/groups.js'
import { fail, ok, readJson } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method === 'GET') {
    const groups = await loadGroups(env)
    return ok(groups)
  }
  if (request.method === 'POST') return createGroup(context)
  return fail('不支持的请求方法', 405)
}

async function createGroup({ request, env }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const fields = validateGroupFields(body)
  if (fields.error) return fail(fields.error, 400)

  const items = normalizeItems(body.items)
  const { id } = await createGroupRecord(env, fields, items)

  const groups = await loadGroups(env)
  const group = groups.find((item) => item.id === id) || null
  return ok(group)
}
