// GET /api/admin/nodes 列表 · POST /api/admin/nodes 批量粘贴导入单节点

import { parseUpstreamContentDetailed, parseUriLinesDetailed } from '../../lib/parser.js'
import { allRows, fail, ok, readJson } from '../../lib/util.js'

export async function onRequest(context) {
  const { request, env } = context
  if (request.method === 'GET') {
    const rows = await allRows(env, 'SELECT * FROM nodes ORDER BY id ASC')
    return ok(rows)
  }
  if (request.method === 'POST') return importNodes(context)
  return fail('不支持的请求方法', 405)
}

async function importNodes({ request, env }) {
  const body = await readJson(request)
  if (!body) return fail('请求体解析失败', 400)

  const rawText = String(body.raw_text ?? '').trim()
  if (!rawText) return fail('请粘贴需要导入的节点内容', 400)

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const uriLines = lines.filter((line) => /^[a-z0-9+.-]+:\/\//i.test(line))
  let nodes = []
  let skipped = 0

  if (uriLines.length) {
    // 逐行解析 URI：能识别的协议行入库，其余行计入跳过。
    const parsed = parseUriLinesDetailed(rawText)
    nodes = parsed.nodes
    skipped = parsed.skipped
  } else {
    // 整段按上游内容解析（Base64 文本 / Clash YAML / Sing-Box JSON）。
    const parsed = parseUpstreamContentDetailed(rawText, '')
    nodes = parsed.nodes
    skipped = parsed.skipped
  }

  if (!nodes.length) return fail('未能解析出任何有效节点', 400)

  const statement = env.DB.prepare(
    'INSERT INTO nodes (name, protocol, raw_uri, enabled) VALUES (?, ?, ?, 1)'
  )
  const batch = nodes.map((node) =>
    statement.bind(node.name || node.protocol, node.protocol, node.raw_uri)
  )
  await env.DB.batch(batch)

  const created = await allRows(env, 'SELECT * FROM nodes ORDER BY id DESC LIMIT ?', nodes.length)
  return ok({ imported: nodes.length, skipped, nodes: created.reverse() })
}
