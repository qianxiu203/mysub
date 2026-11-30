// POST /api/admin/converter/check 第三方转换后端测活（请求 /version 判断连通性）。

import { fail, ok, readJson } from '../../../lib/util.js'

const CHECK_TIMEOUT_MS = 5000

export async function onRequest(context) {
  const { request } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const backend = String(body.backend_url ?? '').trim().replace(/\/+$/, '')
  if (!backend) return fail('请填写第三方后端地址', 400)
  if (!/^https?:\/\//i.test(backend)) return fail('后端地址必须以 http:// 或 https:// 开头', 400)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const response = await fetch(`${backend}/version`, {
      method: 'GET',
      headers: { 'User-Agent': 'cf-sub-hub', Accept: '*/*' },
      signal: controller.signal
    })
    const payload = (await response.text()).trim()
    if (!response.ok) {
      return ok({
        reachable: false,
        version: '',
        error: `后端返回 HTTP ${response.status}`
      })
    }
    return ok({
      reachable: true,
      version: payload.slice(0, 200),
      error: ''
    })
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return ok({ reachable: false, version: '', error: `测活超时（${CHECK_TIMEOUT_MS / 1000} 秒）` })
    }
    const reason = (error && error.message) || ''
    return ok({
      reachable: false,
      version: '',
      error: reason ? `无法连接后端（${reason}）` : '无法连接后端'
    })
  } finally {
    clearTimeout(timer)
  }
}
