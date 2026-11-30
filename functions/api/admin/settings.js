// GET /api/admin/settings 读取全局配置 · PUT /api/admin/settings 保存全局配置

import {
  DEFAULT_CLASH_TEMPLATE,
  DEFAULT_SINGBOX_TEMPLATE,
  readSettings,
  writeSettings
} from '../../lib/templates.js'
import { fail, ok, readJson } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method === 'GET') {
    const stored = await readSettings(env)
    return ok({
      ...stored,
      defaults: {
        clash_template: DEFAULT_CLASH_TEMPLATE,
        singbox_template: DEFAULT_SINGBOX_TEMPLATE
      }
    })
  }
  if (request.method === 'PUT') return saveSettings(context)
  return fail('不支持的请求方法', 405)
}

async function saveSettings({ request, env }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const payload = {}
  if ('clash_template' in body) payload.clash_template = String(body.clash_template ?? '')
  if ('singbox_template' in body) payload.singbox_template = String(body.singbox_template ?? '')
  if ('default_external_backend' in body) {
    const backend = String(body.default_external_backend ?? '').trim()
    if (backend && !/^https?:\/\//i.test(backend)) {
      return fail('默认第三方后端地址必须以 http:// 或 https:// 开头', 400)
    }
    payload.default_external_backend = backend
  }

  if (!Object.keys(payload).length) return fail('没有需要保存的配置项', 400)

  await writeSettings(env, payload)
  const stored = await readSettings(env)
  return ok({
    ...stored,
    defaults: {
      clash_template: DEFAULT_CLASH_TEMPLATE,
      singbox_template: DEFAULT_SINGBOX_TEMPLATE
    }
  })
}
