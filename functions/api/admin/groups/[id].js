// PUT /api/admin/groups/:id 全量更新 · DELETE /api/admin/groups/:id 删除

import {
  insertGroupItems,
  loadGroups,
  normalizeItems,
  validateGroupFields
} from '../../../lib/groups.js'
import { fail, ok, readJson, run, toBool } from '../../../lib/util.js'

export async function onRequest(context) {
  const { request, env, params } = context
  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return fail('无效的订阅组 ID', 400)

  const existing = await env.DB.prepare('SELECT * FROM groups WHERE id = ?').bind(id).first()
  if (!existing) return fail('订阅组不存在', 404)

  if (request.method === 'PUT') return updateGroup({ request, env, id, existing })
  if (request.method === 'DELETE') return deleteGroup({ env, id })
  return fail('不支持的请求方法', 405)
}

async function updateGroup({ request, env, id, existing }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const merged = {
    name: body.name === undefined ? existing.name : body.name,
    converter_mode: body.converter_mode === undefined ? existing.converter_mode : body.converter_mode,
    external_backend:
      body.external_backend === undefined ? existing.external_backend : body.external_backend,
    external_config:
      body.external_config === undefined ? existing.external_config : body.external_config,
    cache_ttl: body.cache_ttl === undefined ? existing.cache_ttl : body.cache_ttl
  }

  const fields = validateGroupFields(merged)
  if (fields.error) return fail(fields.error, 400)

  const enabled = body.enabled === undefined ? existing.enabled : toBool(body.enabled, existing.enabled) ? 1 : 0

  await run(
    env,
    'UPDATE groups SET name = ?, converter_mode = ?, external_backend = ?, external_config = ?, cache_ttl = ?, enabled = ? WHERE id = ?',
    fields.name,
    fields.converterMode,
    fields.externalBackend,
    fields.externalConfig,
    fields.cacheTtl,
    enabled,
    id
  )

  // 请求体带 items 时全量替换组内资源与排序。
  if ('items' in body) {
    const items = normalizeItems(body.items)
    await run(env, 'DELETE FROM group_items WHERE group_id = ?', id)
    await insertGroupItems(env, id, items)
  }

  const groups = await loadGroups(env)
  const group = groups.find((item) => item.id === id) || null
  return ok(group)
}

async function deleteGroup({ env, id }) {
  await run(env, 'DELETE FROM group_items WHERE group_id = ?', id)
  await run(env, 'DELETE FROM groups WHERE id = ?', id)
  return ok({ deleted: id })
}
