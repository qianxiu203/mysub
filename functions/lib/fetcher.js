// 并发拉取：AbortController 单源超时控制 + Cloudflare Cache API 读写 + 过期快照降级。

import { parseUpstreamContent } from './parser.js'

export const DEFAULT_TIMEOUT_MS = 4500
export const STALE_RETENTION_SECONDS = 604800

// 主 UA 失败后的兜底 UA 链：只取第一个与主 UA 不同的候选，保证单次拉取最多请求两次。
export const DEFAULT_USER_AGENT = 'clash-verge/v2.0.0'
export const FALLBACK_USER_AGENTS = ['v2rayN/6.45', 'clash-verge/v2.0.0']

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)))
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export function parseSubscriptionUserinfo(value) {
  if (!value) return null
  const result = {}
  for (const part of String(value).split(';')) {
    const [rawKey, rawValue] = part.split('=')
    if (!rawKey) continue
    const key = rawKey.trim().toLowerCase()
    const num = Number.parseInt(String(rawValue || '').trim(), 10)
    if (Number.isFinite(num)) result[key] = num
  }
  if (!['upload', 'download', 'total', 'expire'].some((key) => key in result)) return null
  return result
}

function cacheUrlFor(key) {
  return `https://cf-sub-hub.internal/fetch/${key}`
}

async function readCacheEntry(cache, cacheUrl) {
  try {
    const cached = await cache.match(cacheUrl)
    if (!cached) return null
    const fetchedAt = Number(cached.headers.get('x-fetched-at') || 0)
    return {
      body: await cached.text(),
      contentType: cached.headers.get('content-type') || 'text/plain; charset=utf-8',
      userinfo: cached.headers.get('x-sub-userinfo') || '',
      fetchedAt
    }
  } catch {
    return null
  }
}

async function writeCacheEntry(cache, cacheUrl, body, contentType, userinfo) {
  try {
    const stored = new Response(body, {
      status: 200,
      headers: {
        'content-type': contentType || 'text/plain; charset=utf-8',
        'cache-control': `public, max-age=${STALE_RETENTION_SECONDS}`,
        'x-fetched-at': String(Date.now()),
        'x-sub-userinfo': userinfo || ''
      }
    })
    await cache.put(cacheUrl, stored)
  } catch {
    // 缓存写入失败不影响本次响应。
  }
}

// 读取上游错误正文，让「上游返回 HTTP 400」这类提示带上真实原因。
async function readUpstreamErrorDetail(response) {
  try {
    const compact = String(await response.text() || '').replace(/\s+/g, ' ').trim()
    if (!compact) return ''
    return compact.length > 200 ? `${compact.slice(0, 200)}…` : compact
  } catch {
    return ''
  }
}

// 单次上游请求。HTTP 状态错误标记为可重试，超时与网络异常不重试。
async function requestUpstream(url, userAgent, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': userAgent,
        Accept: '*/*',
        'Accept-Encoding': 'gzip, deflate, br'
      },
      signal: controller.signal,
      redirect: 'follow'
    })

    if (!response.ok) {
      const detail = await readUpstreamErrorDetail(response)
      const error = new Error(`上游返回 HTTP ${response.status}${detail ? `（上游原文：${detail}）` : ''}`)
      error.userAgent = userAgent
      error.status = response.status
      // 自有标记，避免与运行时错误对象自带的 retryable 字段混淆。
      error.canRetryWithUserAgent = true
      throw error
    }

    return {
      body: await response.text(),
      contentType: response.headers.get('content-type') || 'text/plain; charset=utf-8',
      userinfo: response.headers.get('subscription-userinfo') || ''
    }
  } finally {
    clearTimeout(timer)
  }
}

function formatFailures(failures) {
  if (!failures.length) return '拉取失败'
  if (failures.length === 1) return failures[0].message
  return failures
    .map((failure, index) => `第 ${index + 1} 次（UA: ${failure.userAgent}）${failure.message}`)
    .join('；')
}

export async function fetchUpstream(url, options = {}) {
  const {
    userAgent = DEFAULT_USER_AGENT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ttlSeconds = 1800,
    cacheKey,
    forceRefresh = false,
    fallbackUserAgents = FALLBACK_USER_AGENTS
  } = options

  const cache = typeof caches !== 'undefined' ? caches.default : null
  const cacheUrl = cacheUrlFor(cacheKey || (await sha256Hex(url)))
  let stale = null

  if (cache) {
    const entry = await readCacheEntry(cache, cacheUrl)
    if (entry) {
      const age = Date.now() - (entry.fetchedAt || 0)
      if (!forceRefresh && age <= ttlSeconds * 1000) {
        return {
          ok: true,
          body: entry.body,
          contentType: entry.contentType,
          userinfo: entry.userinfo,
          fromCache: true,
          stale: false,
          warning: '',
          userAgentUsed: userAgent,
          fallbackUsed: false
        }
      }
      stale = entry
    }
  }

  const primaryUserAgent = String(userAgent || DEFAULT_USER_AGENT)
  const attempts = [primaryUserAgent]
  const fallbackUserAgent = (fallbackUserAgents || [])
    .map((candidate) => String(candidate || '').trim())
    .find((candidate) => candidate && candidate !== primaryUserAgent)
  if (fallbackUserAgent) attempts.push(fallbackUserAgent)

  const failures = []
  for (const attemptUserAgent of attempts) {
    try {
      const result = await requestUpstream(url, attemptUserAgent, timeoutMs)
      if (cache) await writeCacheEntry(cache, cacheUrl, result.body, result.contentType, result.userinfo)

      return {
        ok: true,
        body: result.body,
        contentType: result.contentType,
        userinfo: result.userinfo,
        fromCache: false,
        stale: false,
        warning: '',
        userAgentUsed: attemptUserAgent,
        fallbackUsed: attemptUserAgent !== primaryUserAgent
      }
    } catch (error) {
      const aborted = !!error && error.name === 'AbortError'
      failures.push({
        userAgent: attemptUserAgent,
        message: aborted
          ? `拉取超时（${timeoutMs}ms）`
          : (error && error.message) || '拉取失败'
      })
      // 超时或网络异常说明上游本身不可用，换 UA 同样无解，直接收尾。
      if (aborted || !error || error.canRetryWithUserAgent !== true) break
    }
  }

  const reason = formatFailures(failures)
  if (stale) {
    return {
      ok: true,
      body: stale.body,
      contentType: stale.contentType,
      userinfo: stale.userinfo,
      fromCache: true,
      stale: true,
      warning: `${reason}，已降级使用过期快照`,
      userAgentUsed: primaryUserAgent,
      fallbackUsed: false
    }
  }
  return {
    ok: false,
    body: '',
    contentType: '',
    userinfo: '',
    fromCache: false,
    stale: false,
    warning: '',
    error: reason,
    userAgentUsed: primaryUserAgent,
    fallbackUsed: false
  }
}

// 拉取单个机场源并同步状态到 D1。任一源失败不影响其余源。
export async function syncSubscription(env, sub, options = {}) {
  const cacheKey = `${sub.id}:${await sha256Hex(sub.url)}`
  const configuredUserAgent = sub.user_agent || DEFAULT_USER_AGENT
  const result = await fetchUpstream(sub.url, {
    userAgent: configuredUserAgent,
    timeoutMs: options.timeoutMs || DEFAULT_TIMEOUT_MS,
    ttlSeconds: options.ttlSeconds || 1800,
    cacheKey,
    forceRefresh: !!options.forceRefresh
  })

  if (!result.ok) {
    await updateSubscriptionRow(env, sub.id, {
      last_error: result.error || '拉取失败',
      last_fetch_at: Math.floor(Date.now() / 1000)
    })
    return { ok: false, error: result.error || '拉取失败', nodes: [], stale: false, notice: '' }
  }

  const nodes = parseUpstreamContent(result.body, result.contentType)
  const userinfo = parseSubscriptionUserinfo(result.userinfo)

  // 兜底 UA 生效后写回配置，后续拉取直接用可用的 UA，不再重复试错。
  const switchedUserAgent = result.fallbackUsed && result.userAgentUsed ? result.userAgentUsed : ''
  const notice = switchedUserAgent
    ? `上游对 User-Agent「${configuredUserAgent}」返回异常，已自动改用「${switchedUserAgent}」拉取成功`
    : ''

  await updateSubscriptionRow(env, sub.id, {
    upload: userinfo && 'upload' in userinfo ? userinfo.upload : null,
    download: userinfo && 'download' in userinfo ? userinfo.download : null,
    total: userinfo && 'total' in userinfo ? userinfo.total : null,
    expire: userinfo && 'expire' in userinfo ? userinfo.expire : null,
    node_count: nodes.length,
    last_fetch_at: Math.floor(Date.now() / 1000),
    last_error: result.stale ? result.warning : '',
    ...(switchedUserAgent ? { user_agent: switchedUserAgent } : {})
  })

  return {
    ok: true,
    nodes,
    stale: result.stale,
    warning: result.warning || '',
    fromCache: result.fromCache,
    notice,
    userAgent: switchedUserAgent || configuredUserAgent
  }
}

const UPDATE_COLUMNS = {
  upload: 'upload',
  download: 'download',
  total: 'total',
  expire: 'expire',
  node_count: 'node_count',
  last_fetch_at: 'last_fetch_at',
  last_error: 'last_error',
  user_agent: 'user_agent'
}

export async function updateSubscriptionRow(env, id, fields) {
  const assignments = []
  const values = []
  for (const [key, column] of Object.entries(UPDATE_COLUMNS)) {
    if (!(key in fields)) continue
    const value = fields[key]
    if (value === null || value === undefined) continue
    assignments.push(`${column} = ?`)
    values.push(value)
  }
  if (!assignments.length) return
  values.push(id)
  await env.DB.prepare(`UPDATE subscriptions SET ${assignments.join(', ')} WHERE id = ?`).bind(...values).run()
}
