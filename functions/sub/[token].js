// GET /sub/:token 订阅组聚合输出流水线。
// 步骤：组校验 → 目标解析 → 并发拉取 → 异构解析 → 原样合并与重名兜底 → 全平台生成 → 响应头聚合。

import { fetchUpstream, parseSubscriptionUserinfo, sha256Hex } from '../lib/fetcher.js'
import { detectTarget, generate, withSafeNames } from '../lib/generators/index.js'
import { parseNodeUri, parseUpstreamContent } from '../lib/parser.js'
import { readSettings } from '../lib/templates.js'
import { fail, text } from '../lib/util.js'

const UPSTREAM_TIMEOUT_MS = 4500
const EXTERNAL_TIMEOUT_MS = 8000

// Subconverter 的 target 取值与本项目目标平台的映射。
const EXTERNAL_TARGETS = {
  clash: 'clash',
  singbox: 'singbox',
  surge: 'surge',
  loon: 'loon',
  base64: 'v2ray'
}

export async function onRequest(context) {
  const { request, env, params } = context
  const token = String(params.token || '').trim()
  if (!token) return fail('订阅不存在或已停用', 404)

  // 第 1 步：订阅组校验。
  const group = await env.DB.prepare('SELECT * FROM groups WHERE token = ? AND enabled = 1').bind(token).first()
  if (!group) return fail('订阅不存在或已停用', 404)

  // 第 2 步：目标格式与控制参数解析。
  const requestUrl = new URL(request.url)
  const requestedTarget = requestUrl.searchParams.get('target') || 'auto'
  const forceRefresh = requestUrl.searchParams.get('refresh') === '1'
  const rawMode = requestUrl.searchParams.get('raw') === '1'
  const target = rawMode ? 'base64' : detectTarget(request.headers.get('user-agent') || '', requestedTarget)

  const collected = await collectNodes(env, group, forceRefresh)
  const traffic = collected.traffic
  const headers = buildHeaders(group, traffic)

  // 第 6 步：第三方转换模式走外部桥接；raw=1 始终使用内置引擎输出纯 Base64，避免回调死循环。
  if (group.converter_mode === 'external' && !rawMode) {
    return externalResponse(request, group, target, headers)
  }

  const structured = target !== 'base64'
  const nodes = structured ? withSafeNames(collected.nodes) : collected.nodes
  const settings = await readSettings(env)
  const result = generate(target, nodes, {
    clashTemplate: settings.clash_template || undefined,
    singboxTemplate: settings.singbox_template || undefined
  })

  return text(result.body, {
    headers: {
      ...headers,
      'Content-Type': result.contentType
    }
  })
}

// 第 3、4 步：并发拉取机场源并解析，手动单节点直接解析入库原值。
async function collectNodes(env, group, forceRefresh) {
  const itemRows = await env.DB.prepare(
    'SELECT * FROM group_items WHERE group_id = ? ORDER BY sort_order ASC, id ASC'
  ).bind(group.id).all()
  const subs = await env.DB.prepare('SELECT * FROM subscriptions').all()
  const nodes = await env.DB.prepare('SELECT * FROM nodes').all()

  const subMap = new Map((subs.results || []).map((row) => [row.id, row]))
  const nodeMap = new Map((nodes.results || []).map((row) => [row.id, row]))

  const tasks = []
  for (const item of itemRows.results || []) {
    if (item.item_type === 'sub') {
      const sub = subMap.get(item.item_id)
      if (sub && Number(sub.enabled) === 1) tasks.push({ kind: 'sub', sub })
    } else if (item.item_type === 'node') {
      const node = nodeMap.get(item.item_id)
      if (node && Number(node.enabled) === 1) tasks.push({ kind: 'node', node })
    }
  }

  const subTasks = tasks.filter((task) => task.kind === 'sub')
  const settled = await Promise.allSettled(
    subTasks.map(async (task) => {
      const cacheKey = `${task.sub.id}:${await sha256Hex(task.sub.url)}`
      const result = await fetchUpstream(task.sub.url, {
        userAgent: task.sub.user_agent || 'clash-verge/v2.0.0',
        timeoutMs: UPSTREAM_TIMEOUT_MS,
        ttlSeconds: Number(group.cache_ttl) || 1800,
        cacheKey,
        forceRefresh
      })
      if (!result.ok) return { ok: false, error: result.error || '拉取失败' }
      return {
        ok: true,
        nodes: parseUpstreamContent(result.body, result.contentType),
        userinfo: result.userinfo,
        stale: result.stale
      }
    })
  )

  const subResults = new Map()
  subTasks.forEach((task, index) => {
    const outcome = settled[index]
    subResults.set(
      task.sub.id,
      outcome.status === 'fulfilled'
        ? outcome.value
        : { ok: false, error: String((outcome.reason && outcome.reason.message) || outcome.reason) }
    )
  })

  // 第 5 步：按 group_items.sort_order 顺序汇总，保留原始名称。
  const output = []
  const traffic = { upload: 0, download: 0, total: 0, expire: 0 }

  for (const task of tasks) {
    if (task.kind === 'node') {
      const parsed = parseNodeUri(task.node.raw_uri)
      if (parsed) output.push(parsed)
      continue
    }

    const result = subResults.get(task.sub.id)
    if (!result || !result.ok) continue
    for (const node of result.nodes) output.push(node)

    const info = parseSubscriptionUserinfo(result.userinfo) || {}
    traffic.upload += Number.isFinite(info.upload) ? info.upload : Number(task.sub.upload || 0)
    traffic.download += Number.isFinite(info.download) ? info.download : Number(task.sub.download || 0)
    traffic.total += Number.isFinite(info.total) ? info.total : Number(task.sub.total || 0)

    const expire = Number.isFinite(info.expire) ? info.expire : Number(task.sub.expire || 0)
    if (expire > 0 && (traffic.expire === 0 || expire < traffic.expire)) traffic.expire = expire
  }

  return { nodes: output, traffic }
}

// 第 7 步：汇总流量与订阅文件名响应头。
function buildHeaders(group, traffic) {
  return {
    'Cache-Control': 'no-store',
    'Profile-Update-Interval': '24',
    'Subscription-Userinfo': `upload=${traffic.upload}; download=${traffic.download}; total=${traffic.total}; expire=${traffic.expire}`,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(group.name)}`
  }
}

// 第 6 步：第三方 Subconverter 桥接，服务端代理拉取外部结果并透传流量响应头。
async function externalResponse(request, group, target, headers) {
  const backend = String(group.external_backend || '').trim().replace(/\/+$/, '')
  if (!backend) return fail('该订阅组未配置第三方转换后端地址', 500)

  const origin = new URL(request.url).origin
  const sourceUrl = `${origin}/sub/${group.token}?target=base64&raw=1`
  const params = new URLSearchParams()
  params.set('target', EXTERNAL_TARGETS[target] || 'clash')
  params.set('url', sourceUrl)
  if (group.external_config) params.set('config', String(group.external_config))

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), EXTERNAL_TIMEOUT_MS)
  try {
    const response = await fetch(`${backend}/sub?${params.toString()}`, {
      method: 'GET',
      headers: { 'User-Agent': 'cf-sub-hub', Accept: '*/*' },
      signal: controller.signal
    })
    const body = await response.text()
    if (!response.ok) {
      return fail(`第三方转换后端返回 HTTP ${response.status}`, 502)
    }
    const contentType = response.headers.get('content-type') || 'text/plain; charset=utf-8'
    return text(body, { headers: { ...headers, 'Content-Type': contentType } })
  } catch (error) {
    const reason =
      error && error.name === 'AbortError'
        ? `第三方转换后端超时（${EXTERNAL_TIMEOUT_MS / 1000} 秒）`
        : (error && error.message) || '第三方转换后端连接失败'
    return fail(reason, 502)
  } finally {
    clearTimeout(timer)
  }
}
