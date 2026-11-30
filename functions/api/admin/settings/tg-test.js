// POST /api/admin/settings/tg-test 发送一条 Telegram 测试通知，返回中文成功或失败原因。

import { readSettings } from '../../../lib/templates.js'
import {
  buildNoticeMessage,
  resolveTelegramConfig,
  sendTelegramMessage
} from '../../../lib/telegram.js'
import { fail, ok, readJson } from '../../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method !== 'POST') return fail('仅支持 POST 请求', 405)

  const settings = await readSettings(env)
  const config = resolveTelegramConfig(settings, env)

  // 允许直接测试表单里尚未保存的凭据，方便用户即时验证。
  const body = (await readJson(request)) || {}
  const botToken = String(body.bot_token ?? '').trim() || config.botToken
  const chatId = String(body.chat_id ?? '').trim() || config.chatId

  if (!botToken) {
    return fail('未配置 Telegram Bot Token，请在设置中填写或配置 TG_BOT_TOKEN 环境变量', 400)
  }
  if (!chatId) {
    return fail('未配置 Telegram Chat ID,请在设置中填写或配置 TG_CHAT_ID 环境变量', 400)
  }

  const text = buildNoticeMessage({
    groupName: '测试通知（cf-sub-hub）',
    token: 'test-notify',
    status: 'success',
    nodeCount: 0,
    cacheState: '连通性检测',
    outputFormat: 'telegram',
    formatSource: '手动触发',
    userAgent: request.headers.get('user-agent') || 'Unknown',
    ip: '127.0.0.1',
    geo: 'Local',
    carrier: 'Unknown'
  })

  const result = await sendTelegramMessage({
    token: botToken,
    chatId,
    text
  })

  if (!result.ok) return fail(result.error, 502)
  return ok({ sent: true, message: '测试通知已发送,请在 Telegram 中查收' })
}
