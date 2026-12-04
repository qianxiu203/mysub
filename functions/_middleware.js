// 全局中间件：静态资源与接口放行，后台路径返回 SPA，其余路径 302 重定向或返回内置伪装页。

import { adminPath } from './lib/auth.js'
import { decoyResponse } from './lib/decoy.js'

const PASSTHROUGH = ['/assets/', '/api/', '/sub/']
const PASSTHROUGH_EXACT = ['/favicon.ico', '/robots.txt']

// 仅接受 http/https 绝对地址，其余写法一律视为未配置。
export function resolveRedirectUrl(env) {
  const raw = env && env.REDIRECT_URL
  if (!raw) return ''
  const value = String(raw).trim()
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.toString()
  } catch {
    return ''
  }
}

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

  // 未匹配路径不抓取任何远程页面：配置了跳转地址就 302 临时重定向，
  // 未配置则返回内置伪装页；两条分支都不触碰 D1，避免扫描请求消耗读取额度。
  const redirectUrl = resolveRedirectUrl(env)
  if (redirectUrl) return Response.redirect(redirectUrl, 302)

  return decoyResponse()
}
