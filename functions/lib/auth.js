// 鉴权：常量时间密码比对 + HMAC-SHA256 签名 Cookie。

export const SESSION_COOKIE = 'cfsub_session'
export const SESSION_TTL_SECONDS = 604800

const encoder = new TextEncoder()

function toBase64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export async function deriveSecret(env) {
  const explicit = env && env.AUTH_SECRET
  if (explicit && String(explicit).length > 0) return String(explicit)
  const password = (env && env.ADMIN_PASSWORD) || ''
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${password}:cf-sub-hub`))
  return toHex(new Uint8Array(digest))
}

function toHex(bytes) {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

async function hmacSign(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return new Uint8Array(signature)
}

// 常量时间比较，避免密码长度或前缀差异被计时攻击利用。
export function constantTimeEqual(a, b) {
  const left = encoder.encode(String(a ?? ''))
  const right = encoder.encode(String(b ?? ''))
  let diff = left.length ^ right.length
  const length = Math.max(left.length, right.length)
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i] || 0) ^ (right[i] || 0)
  }
  return diff === 0
}

export function parseCookies(request) {
  const raw = request.headers.get('Cookie') || ''
  const jar = {}
  for (const part of raw.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!key) continue
    try {
      jar[key] = decodeURIComponent(value)
    } catch {
      jar[key] = value
    }
  }
  return jar
}

export async function createSessionValue(env) {
  const secret = await deriveSecret(env)
  const issuedAt = Math.floor(Date.now() / 1000)
  const payload = JSON.stringify({ iat: issuedAt, exp: issuedAt + SESSION_TTL_SECONDS })
  const payloadPart = toBase64Url(encoder.encode(payload))
  const signature = await hmacSign(secret, payloadPart)
  return `${payloadPart}.${toBase64Url(signature)}`
}

export function sessionCookieHeader(request, value) {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`
  ]
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

export function clearSessionCookieHeader(request) {
  const isHttps = new URL(request.url).protocol === 'https:'
  const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=0']
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

export async function verifySession(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE]
  if (!token) return false
  const dot = token.indexOf('.')
  if (dot <= 0) return false
  const payloadPart = token.slice(0, dot)
  const signaturePart = token.slice(dot + 1)
  const secret = await deriveSecret(env)
  const expected = await hmacSign(secret, payloadPart)
  let provided
  try {
    provided = fromBase64Url(signaturePart)
  } catch {
    return false
  }
  if (provided.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i += 1) diff |= expected[i] ^ provided[i]
  if (diff !== 0) return false
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadPart)))
    if (!payload || typeof payload.exp !== 'number') return false
    if (payload.exp * 1000 < Date.now()) return false
    return true
  } catch {
    return false
  }
}

export function adminPath(env) {
  const raw = (env && env.ADMIN_PATH) || '/admin'
  let path = String(raw).trim()
  if (!path.startsWith('/')) path = `/${path}`
  path = path.replace(/\/+$/, '')
  return path || '/admin'
}
