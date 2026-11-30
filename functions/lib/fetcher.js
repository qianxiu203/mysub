// 并发拉取：AbortController 单源超时控制 + Cloudflare Cache API 读写 + 过期快照降级。

import { parseUpstreamContent } from './parser.js'

export const DEFAULT_TIMEOUT_MS = 4500
export const STALE_RETENTION_SECONDS = 604800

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

export async function fetchUpstream(url, options = {}) {
  const {
    userAgent = 'clash-verge/v2.0.0',
    timeoutMs = DEFAULT_TIMEOUT_MS,
    ttlSeconds = 1800,
    cacheKey,
    forceRefresh = false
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
          warning: ''
        }
      }
      stale = entry
    }
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response
    try {
      response = await fetch(url, {
        headers: {
          'User-Agent': userAgent,
          Accept: '*/*',
          'Accept-Encoding': 'gzip, deflate, br'
        },
        signal: controller.signal,
        redirect: 'follow'
      })
    } finally {
      clearTimeout(timer)
    }

    if (!response.ok) throw new Error(`上游返回 HTTP ${response.status}`)
    const body = await response.text()
    const contentType = response.headers.get('content-type') || 'text/plain; charset=utf-8'
    const userinfo = response.headers.get('subscription-userinfo') || ''

    if (cache) await writeCacheEntry(cache, cacheUrl, body, contentType, userinfo)

    return { ok: true, body, contentType, userinfo, fromCache: false, stale: false, warning: '' }
  } catch (error) {
    const reason = error && error.name === 'AbortError' ? `拉取超时（${timeoutMs}ms）` : (error && error.message) || '拉取失败'
    if (stale) {
      return {
        ok: true,
        body: stale.body,
        contentType: stale.contentType,
        userinfo: stale.userinfo,
        fromCache: true,
        stale: true,
        warning: `${reason}，已降级使用过期快照`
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
      error: reason
    }
  }
}

// 拉取单个机场源并同步状态到 D1。任一源失败不影响其余源。
export async function syncSubscription(env, sub, options = {}) {
  const cacheKey = `${sub.id}:${await sha256Hex(sub.url)}`
  const result = await fetchUpstream(sub.url, {
    userAgent: sub.user_agent || 'clash-verge/v2.0.0',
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
    return { ok: false, error: result.error || '拉取失败', nodes: [], stale: false }
  }

  const nodes = parseUpstreamContent(result.body, result.contentType)
  const userinfo = parseSubscriptionUserinfo(result.userinfo)

  await updateSubscriptionRow(env, sub.id, {
    upload: userinfo && 'upload' in userinfo ? userinfo.upload : null,
    download: userinfo && 'download' in userinfo ? userinfo.download : null,
    total: userinfo && 'total' in userinfo ? userinfo.total : null,
    expire: userinfo && 'expire' in userinfo ? userinfo.expire : null,
    node_count: nodes.length,
    last_fetch_at: Math.floor(Date.now() / 1000),
    last_error: result.stale ? result.warning : ''
  })

  return {
    ok: true,
    nodes,
    stale: result.stale,
    warning: result.warning || '',
    fromCache: result.fromCache
  }
}

const UPDATE_COLUMNS = {
  upload: 'upload',
  download: 'download',
  total: 'total',
  expire: 'expire',
  node_count: 'node_count',
  last_fetch_at: 'last_fetch_at',
  last_error: 'last_error'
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
