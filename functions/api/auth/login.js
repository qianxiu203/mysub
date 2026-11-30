// POST /api/auth/login

import { constantTimeEqual, createSessionValue, sessionCookieHeader } from '../../lib/auth.js'
import { fail, ok, readJson } from '../../lib/util.js'

const BRUTE_FORCE_DELAY_MS = 800

export async function onRequest(context) {
  const { request, env } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const password = String(body.password ?? '')
  const expected = String(env.ADMIN_PASSWORD ?? '')
  if (!expected) return fail('服务端尚未配置 ADMIN_PASSWORD', 500)

  if (!constantTimeEqual(password, expected)) {
    await new Promise((resolve) => setTimeout(resolve, BRUTE_FORCE_DELAY_MS))
    return fail('密码错误', 401)
  }

  const value = await createSessionValue(env)
  const response = ok({ authenticated: true })
  response.headers.append('Set-Cookie', sessionCookieHeader(request, value))
  return response
}
