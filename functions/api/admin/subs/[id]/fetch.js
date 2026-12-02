// POST /api/admin/subs/:id/fetch 立即回源拉取并同步流量与节点数

import { syncSubscription } from '../../../../lib/fetcher.js'
import { fail, ok } from '../../../../lib/util.js'

export async function onRequest(context) {
  const { request, env, params } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const id = Number(params.id)
  if (!Number.isInteger(id) || id <= 0) return fail('无效的机场 ID', 400)

  const row = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()
  if (!row) return fail('机场源不存在', 404)

  const sync = await syncSubscription(env, row, { forceRefresh: true })
  const latest = await env.DB.prepare('SELECT * FROM subscriptions WHERE id = ?').bind(id).first()

  if (!sync.ok) return fail(sync.error || '拉取失败', 502)

  return ok({
    subscription: latest,
    node_count: sync.nodes.length,
    stale: sync.stale,
    warning: sync.warning || '',
    notice: sync.notice || ''
  })
}
