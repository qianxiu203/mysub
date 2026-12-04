// POST /api/admin/subs/batch-delete 批量删除机场源（同时清理订阅组内的引用）

import { fail, filterExistingIds, ok, parseIdList, readJson } from '../../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method !== 'POST') return fail('不支持的请求方法', 405)

  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const ids = parseIdList(body.ids)
  if (!ids.length) return fail('请选择要删除的机场源', 400)

  // 先确认哪些 ID 真实存在，避免把不存在的 ID 计入删除条数。
  const existing = await filterExistingIds(env, 'subscriptions', ids)
  const targetIds = ids.filter((id) => existing.has(id))
  if (!targetIds.length) return ok({ deleted: 0, ids: [], missing: ids.length })

  const placeholders = targetIds.map(() => '?').join(',')
  // 同一个批次里先清引用再删主表，避免出现指向已删除资源的组内条目。
  await env.DB.batch([
    env.DB
      .prepare(`DELETE FROM group_items WHERE item_type = 'sub' AND item_id IN (${placeholders})`)
      .bind(...targetIds),
    env.DB.prepare(`DELETE FROM subscriptions WHERE id IN (${placeholders})`).bind(...targetIds)
  ])

  return ok({
    deleted: targetIds.length,
    ids: targetIds,
    missing: ids.length - targetIds.length
  })
}
