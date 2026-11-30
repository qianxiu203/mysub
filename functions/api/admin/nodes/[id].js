// PUT /api/admin/nodes/:id 更新 · DELETE /api/admin/nodes/:id 删除

import { parseNodeUri } from '../../../lib/parser.js'
import { fail, ok, readJson, run, toBool } from '../../../lib/util.js'

export async function onRequest(context) {
  const { request, env, params } = context
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return fail('无效的节点 ID', 400)

  if (request.method === 'PUT') return updateNode({ request, env, id })
  if (request.method === 'DELETE') return deleteNode({ env, id })
  return fail('不支持的请求方法', 405)
}

async function updateNode({ request, env, id }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const existing = await env.DB.prepare('SELECT * FROM nodes WHERE id = ?').bind(id).first()
  if (!existing) return fail('节点不存在', 404)

  const rawUri = body.raw_uri === undefined ? existing.raw_uri : String(body.raw_uri).trim()
  if (!rawUri) return fail('原始链接不能为空', 400)

  const parsed = parseNodeUri(rawUri)
  const name = body.name === undefined ? existing.name : String(body.name).trim() || existing.name
  const protocol = body.protocol === undefined ? parsed?.protocol || existing.protocol : String(body.protocol)
  const enabled = body.enabled === undefined ? existing.enabled : toBool(body.enabled, existing.enabled) ? 1 : 0

  await run(
    env,
    'UPDATE nodes SET name = ?, protocol = ?, raw_uri = ?, enabled = ? WHERE id = ?',
    name,
    protocol,
    rawUri,
    enabled,
    id
  )

  const row = await env.DB.prepare('SELECT * FROM nodes WHERE id = ?').bind(id).first()
  return ok(row)
}

async function deleteNode({ env, id }) {
  const existing = await env.DB.prepare('SELECT id FROM nodes WHERE id = ?').bind(id).first()
  if (!existing) return fail('节点不存在', 404)

  await run(env, 'DELETE FROM group_items WHERE item_type = ? AND item_id = ?', 'node', id)
  await run(env, 'DELETE FROM nodes WHERE id = ?', id)
  return ok({ deleted: id })
}
