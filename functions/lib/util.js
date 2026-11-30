// 通用响应与数据库辅助函数。

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
}

export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    status: init.status || 200,
    headers: { ...JSON_HEADERS, ...(init.headers || {}) }
  })
}

export function ok(data) {
  return json({ ok: true, data: data === undefined ? null : data })
}

export function fail(error, status = 400) {
  return json({ ok: false, error: String(error || '请求处理失败') }, { status })
}

export function text(body, init = {}) {
  return new Response(body, {
    status: init.status || 200,
    headers: init.headers || {}
  })
}

export async function readJson(request) {
  try {
    const raw = await request.text()
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function db(env) {
  const database = env && env.DB
  if (!database) throw new Error('D1 数据库绑定 DB 未配置')
  return database
}

export async function firstRow(env, sql, ...params) {
  const stmt = env.DB.prepare(sql)
  const row = await stmt.bind(...params).first()
  return row || null
}

export async function allRows(env, sql, ...params) {
  const stmt = env.DB.prepare(sql)
  const result = await stmt.bind(...params).all()
  return result.results || []
}

export async function run(env, sql, ...params) {
  const stmt = env.DB.prepare(sql)
  return stmt.bind(...params).run()
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000)
}

export function randomToken(length = 32) {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let out = ''
  for (const byte of bytes) out += alphabet[byte % alphabet.length]
  return out
}

export function base64Encode(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function base64DecodeToString(value) {
  const normalized = value.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!normalized) return ''
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const text = String(value).toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(text)) return true
  if (['0', 'false', 'no', 'off'].includes(text)) return false
  return fallback
}

export function toInt(value, fallback = 0) {
  const num = Number.parseInt(value, 10)
  return Number.isFinite(num) ? num : fallback
}

// 第三方转换后端地址标准化：兼容用户输入带或不带尾部 /sub 与 ? 的情况。
// 标准化后得到的是后端根地址，请求时统一拼接 /sub?xxx。
export function normalizeExternalBackend(value) {
  let raw = String(value || '').trim()
  if (!raw) return ''
  raw = raw.replace(/\s+/g, '')
  raw = raw.split('#')[0].split('?')[0]
  raw = raw.replace(/\/+$/, '')
  raw = raw.replace(/\/sub$/i, '')
  raw = raw.replace(/\/+$/, '')
  return raw
}
