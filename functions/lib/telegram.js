// Telegram 订阅播报：HTML 转义、消息格式化与带超时的 sendMessage 调用。
// 本模块不会向外抛出异常，任何网络或接口问题都以返回值表达，便于在 waitUntil 中安全调用。

import { toBool } from './util.js'

export const TELEGRAM_API_BASE = 'https://api.telegram.org'
export const TELEGRAM_TIMEOUT_MS = 4000

export const NOTICE_STATUS = {
  success: '✅ 成功',
  invalid: '⚠️ 非法 Token',
  disabled: '⛔ 订阅组已停用'
}

// Telegram 的 parse_mode=HTML 只要求转义 &、<、> 三个字符。
export function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&' + 'amp;')
    .replace(/</g, '&' + 'lt;')
    .replace(/>/g, '&' + 'gt;')
}

// Token 脱敏：常规保留前 4 位与后 4 位，极短 Token 只保留前 2 位。
export function maskToken(token) {
  const value = String(token || '')
  if (!value) return '****'
  if (value.length <= 8) return `${value.slice(0, 2)}****`
  return `${value.slice(0, 4)}****${value.slice(-4)}`
}

// 北京时间（UTC+8）格式化：YYYY-MM-DD HH:mm:ss。
export function formatBeijingTime(date = new Date()) {
  const shifted = new Date(date.getTime() + 8 * 3600 * 1000)
  const pad = (value) => String(value).padStart(2, '0')
  return [
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`,
    `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`
  ].join(' ')
}

// 来源 IP：优先 CF-Connecting-IP，其次 X-Forwarded-For，本地缺省 127.0.0.1。
export function clientIp(request) {
  const headers = request && request.headers
  if (!headers) return '127.0.0.1'
  const direct = headers.get('CF-Connecting-IP')
  if (direct && direct.trim()) return direct.trim()
  const forwarded = headers.get('X-Forwarded-For')
  if (forwarded) {
    const first = String(forwarded).split(',')[0].trim()
    if (first) return first
  }
  return '127.0.0.1'
}

// 归属地与运营商：本地调试没有 request.cf 时显示 Local / Unknown。
export function describeRequest(request) {
  const headers = (request && request.headers) || null
  const cf = (request && request.cf) || null

  const geoParts = []
  if (cf) {
    if (cf.city) geoParts.push(String(cf.city))
    if (cf.region) geoParts.push(String(cf.region))
    if (cf.country) geoParts.push(String(cf.country))
  }

  const carrierParts = []
  if (cf && cf.asn) carrierParts.push(`AS${cf.asn}`)
  if (cf && cf.asOrganization) carrierParts.push(String(cf.asOrganization))

  return {
    userAgent: (headers && headers.get('user-agent')) || 'Unknown',
    ip: clientIp(request),
    geo: geoParts.length ? geoParts.join(' / ') : 'Local',
    carrier: carrierParts.length ? carrierParts.join(' ') : 'Unknown'
  }
}

// 播报内容排版：标签加粗 + 逐行明细，所有动态文本都做 HTML 转义。
export function buildNoticeMessage(details = {}) {
  const status = NOTICE_STATUS[details.status] || NOTICE_STATUS.success
  const nodeLine = details.nodeCount === undefined || details.nodeCount === null
    ? '—'
    : `${details.nodeCount} 个节点｜${details.cacheState || '实时回源'}`
  const formatLine = details.outputFormat
    ? `${details.outputFormat}｜${details.formatSource || '自动识别'}`
    : '—'

  const rows = [
    ['订阅组', details.groupName || '未知/非法订阅'],
    ['Token', maskToken(details.token)],
    ['状态', status],
    ['节点', nodeLine],
    ['格式', formatLine],
    ['User-Agent', details.userAgent || 'Unknown'],
    ['来源 IP', details.ip || '127.0.0.1'],
    ['归属地', details.geo || 'Local'],
    ['运营商', details.carrier || 'Unknown'],
    ['时间', `${formatBeijingTime(details.date ? new Date(details.date) : new Date())} (UTC+8)`]
  ]

  const lines = ['<b>🔔 订阅访问播报</b>']
  for (const [label, value] of rows) {
    lines.push(`<b>${label}</b>：${escapeHtml(value)}`)
  }
  return lines.join('\n')
}

// 读取生效配置：settings 中留空的 Token / Chat ID 回退到环境变量。
export function resolveTelegramConfig(settings, env) {
  const map = settings || {}
  const envToken = env && env.TG_BOT_TOKEN ? String(env.TG_BOT_TOKEN).trim() : ''
  const envChatId = env && env.TG_CHAT_ID ? String(env.TG_CHAT_ID).trim() : ''
  return {
    enabled: toBool(map.tg_enabled, false),
    botToken: String(map.tg_bot_token || '').trim() || envToken,
    chatId: String(map.tg_chat_id || '').trim() || envChatId,
    notifyInvalid: toBool(map.tg_notify_invalid, true)
  }
}

// raw=1 是第三方转换后端的内部回调，跳过播报避免单次更新推送两条消息。
export function shouldNotifySubscription({ rawMode = false } = {}) {
  return !rawMode
}

// 调用 Telegram Bot API sendMessage，固定 parse_mode=HTML，4 秒超时，绝不抛出异常。
export async function sendTelegramMessage({ token, chatId, text, parseMode = 'HTML' } = {}) {
  const botToken = String(token || '').trim()
  const chat = String(chatId || '').trim()
  if (!botToken) return { ok: false, error: '未配置 Telegram Bot Token' }
  if (!chat) return { ok: false, error: '未配置 Telegram Chat ID' }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS)
  try {
    const response = await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text: String(text || ''),
        parse_mode: parseMode,
        disable_web_page_preview: true
      }),
      signal: controller.signal
    })

    const raw = await response.text()
    let payload = null
    try {
      payload = JSON.parse(raw)
    } catch {
      payload = null
    }

    if (!response.ok || !payload || payload.ok !== true) {
      const reason = (payload && payload.description) || `HTTP ${response.status}`
      return { ok: false, error: `Telegram 推送失败：${reason}` }
    }
    return { ok: true, error: '' }
  } catch (error) {
    const reason =
      error && error.name === 'AbortError'
        ? `请求超时（${TELEGRAM_TIMEOUT_MS / 1000} 秒）`
        : (error && error.message) || '网络异常'
    return { ok: false, error: `Telegram 推送失败：${reason}` }
  } finally {
    clearTimeout(timer)
  }
}

// 播报入口：解析配置 → 组装消息 → 发送。所有异常都在内部消化。
export async function dispatchSubscriptionNotice(env, settings, details = {}) {
  try {
    const config = resolveTelegramConfig(settings, env)
    if (!config.enabled) return { ok: false, skipped: true, error: 'Telegram 播报未启用' }
    if (!config.botToken || !config.chatId) {
      return { ok: false, skipped: true, error: '未配置 Telegram Bot Token 或 Chat ID' }
    }
    const text = buildNoticeMessage(details)
    return await sendTelegramMessage({ token: config.botToken, chatId: config.chatId, text })
  } catch (error) {
    return { ok: false, skipped: false, error: (error && error.message) || 'Telegram 播报异常' }
  }
}
