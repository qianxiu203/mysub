// POST /api/auth/logout

import { clearSessionCookieHeader } from '../../lib/auth.js'
import { fail, ok } from '../../lib/util.js'

export async function onRequest(context) {
  const { request } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const response = ok({ authenticated: false })
  response.headers.append('Set-Cookie', clearSessionCookieHeader(request))
  return response
}
