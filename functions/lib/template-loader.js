// 远程模板拉取：4.5 秒超时 + Cache API 缓存。
// 拉取失败时返回 ok=false，由调用方回退到内置默认模板，保证订阅不会 500。

export const TEMPLATE_TIMEOUT_MS = 4500
export const TEMPLATE_CACHE_TTL_SECONDS = 86400

export function isRemoteTemplate(value) {
  return /^https?:\/\//i.test(String(value || '').trim())
}

function cacheUrlFor(url) {
  return `https://cf-sub-hub.internal/template/${url}`
}

export async function fetchRemoteTemplate(url) {
  const target = String(url || '').trim()
  if (!isRemoteTemplate(target)) return { ok: false, body: '', error: '不是远程模板地址' }

  const cache = typeof caches !== 'undefined' ? caches.default : null
  const cacheUrl = cacheUrlFor(target)

  if (cache) {
    try {
      const cached = await cache.match(cacheUrl)
      if (cached) {
        const fetchedAt = Number(cached.headers.get('x-fetched-at') || 0)
        if (Date.now() - fetchedAt <= TEMPLATE_CACHE_TTL_SECONDS * 1000) {
          return { ok: true, body: await cached.text(), error: '' }
        }
      }
    } catch {
      // 缓存读取失败时直接回源。
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TEMPLATE_TIMEOUT_MS)
  try {
    const response = await fetch(target, {
      headers: { 'User-Agent': 'cf-sub-hub', Accept: '*/*' },
      signal: controller.signal,
      redirect: 'follow'
    })
    if (!response.ok) {
      return { ok: false, body: '', error: `远程模板返回 HTTP ${response.status}` }
    }
    const body = await response.text()

    if (cache) {
      try {
        await cache.put(
          cacheUrl,
          new Response(body, {
            status: 200,
            headers: {
              'content-type': response.headers.get('content-type') || 'text/plain; charset=utf-8',
              'cache-control': `public, max-age=${TEMPLATE_CACHE_TTL_SECONDS}`,
              'x-fetched-at': String(Date.now())
            }
          })
        )
      } catch {
        // 缓存写入失败不影响本次响应。
      }
    }

    return { ok: true, body, error: '' }
  } catch (error) {
    const reason =
      error && error.name === 'AbortError'
        ? `拉取超时（${TEMPLATE_TIMEOUT_MS}ms）`
        : (error && error.message) || '拉取失败'
    return { ok: false, body: '', error: reason }
  } finally {
    clearTimeout(timer)
  }
}
