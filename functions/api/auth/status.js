// GET /api/auth/status

import { verifySession } from '../../lib/auth.js'
import { fail, ok } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method !== 'GET') return fail('仅支持 GET 请求', 405)
  const authenticated = await verifySession(request, env)
  return ok({ authenticated })
}
