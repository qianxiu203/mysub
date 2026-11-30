// 全局中间件：静态资源与接口放行，后台路径返回 SPA，其余路径返回伪装页。

import { adminPath } from './lib/auth.js'
import { decoyResponse } from './lib/decoy.js'

const PASSTHROUGH = ['/assets/', '/api/', '/sub/']
const PASSTHROUGH_EXACT = ['/favicon.ico', '/robots.txt']

export async function onRequest(context) {
  const { request, env, next } = context
  const pathname = new URL(request.url).pathname

  if (PASSTHROUGH_EXACT.includes(pathname)) return next()
  for (const prefix of PASSTHROUGH) {
    if (pathname.startsWith(prefix)) return next()
  }

  const admin = adminPath(env)
  if (pathname === admin || pathname.startsWith(`${admin}/`)) {
    const assetUrl = new URL('/index.html', request.url)
    return env.ASSETS.fetch(assetUrl)
  }

  return decoyResponse(request, env)
}
