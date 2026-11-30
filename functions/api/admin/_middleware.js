// 后台接口统一鉴权守卫。

import { verifySession } from '../../lib/auth.js'
import { fail } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env, next } = context
  const authenticated = await verifySession(request, env)
  if (!authenticated) return fail('未授权，请重新登录', 401)
  return next()
}
