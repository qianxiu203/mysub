// 订阅组读取与编排辅助：条目归一化、资源名称解析与汇总统计。

import { allRows, normalizeExternalBackend, randomToken, run, toInt } from './util.js'

export const ITEM_TYPES = ['sub', 'node']
export const CONVERTER_MODES = ['builtin', 'external']

const TOKEN_LENGTH = 32
const MAX_CACHE_TTL = 86400

// 前端提交的 items 结构较为宽松，这里统一归一化为数据库可写字段。
export function normalizeItems(input) {
  if (!Array.isArray(input)) return []
  const items = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const itemType = String(raw.item_type || raw.type || '').trim()
    const itemId = Number.parseInt(raw.item_id ?? raw.id, 10)
    if (!ITEM_TYPES.includes(itemType)) continue
    if (!Number.isInteger(itemId) || itemId <= 0) continue
    const sortOrder = Number.parseInt(raw.sort_order ?? 0, 10)
    items.push({
      item_type: itemType,
      item_id: itemId,
      sort_order: Number.isFinite(sortOrder) ? sortOrder : 0
    })
  }
  return items
}

// 校验订阅组表单字段，返回统一的字段集合或错误描述。
export function validateGroupFields(body) {
  const name = String(body.name ?? '').trim()
  if (!name) return { error: '请填写订阅组名称' }

  const converterMode = String(body.converter_mode || 'builtin').trim() || 'builtin'
  if (!CONVERTER_MODES.includes(converterMode)) return { error: '转换引擎取值非法' }

  const externalBackend = normalizeExternalBackend(body.external_backend)
  if (externalBackend && !/^https?:\/\//i.test(externalBackend)) {
    return { error: '第三方后端地址必须以 http:// 或 https:// 开头' }
  }

  const externalConfig = String(body.external_config ?? '').trim()
  if (externalConfig && !/^https?:\/\//i.test(externalConfig)) {
    return { error: '远程规则配置地址必须以 http:// 或 https:// 开头' }
  }

  const cacheTtl = Math.min(Math.max(toInt(body.cache_ttl, 1800), 0), MAX_CACHE_TTL)
  return { name, converterMode, externalBackend, externalConfig, cacheTtl }
}

export async function insertGroupItems(env, groupId, items) {
  if (!items.length) return
  const statement = env.DB.prepare(
    'INSERT INTO group_items (group_id, item_type, item_id, sort_order) VALUES (?, ?, ?, ?)'
  )
  await env.DB.batch(
    items.map((item) => statement.bind(groupId, item.item_type, item.item_id, item.sort_order))
  )
}

// token 使用 62 位字符表生成 32 位随机串，熵约 190 bit，满足 PRD 的 24 位以上要求。
export async function createUniqueToken(env) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = randomToken(TOKEN_LENGTH)
    const existing = await env.DB.prepare('SELECT id FROM groups WHERE token = ?').bind(token).first()
    if (!existing) return token
  }
  throw new Error('订阅令牌生成失败，请重试')
}

export async function createGroupRecord(env, fields, items) {
  const token = await createUniqueToken(env)
  const result = await run(
    env,
    'INSERT INTO groups (name, token, converter_mode, external_backend, external_config, cache_ttl, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)',
    fields.name,
    token,
    fields.converterMode,
    fields.externalBackend,
    fields.externalConfig,
    fields.cacheTtl,
    1
  )
  const id = Number(result.meta && result.meta.last_row_id)
  await insertGroupItems(env, id, items)
  return { id, token }
}

// 读取全部订阅组，并把关联资源解析成可直接渲染的条目列表。
export async function loadGroups(env) {
  const groups = await allRows(env, 'SELECT * FROM groups ORDER BY id ASC')
  if (!groups.length) return []

  const subs = await allRows(env, 'SELECT id, name, enabled, node_count, last_error FROM subscriptions')
  const nodes = await allRows(env, 'SELECT id, name, protocol, enabled FROM nodes')
  const itemRows = await allRows(
    env,
    'SELECT * FROM group_items ORDER BY group_id ASC, sort_order ASC, id ASC'
  )

  const subMap = new Map(subs.map((row) => [row.id, row]))
  const nodeMap = new Map(nodes.map((row) => [row.id, row]))
  const grouped = new Map()

  for (const item of itemRows) {
    if (!grouped.has(item.group_id)) grouped.set(item.group_id, [])
    const source = item.item_type === 'sub' ? subMap.get(item.item_id) : nodeMap.get(item.item_id)
    grouped.get(item.group_id).push({
      id: item.id,
      item_type: item.item_type,
      item_id: item.item_id,
      sort_order: item.sort_order,
      name: source ? source.name : '(资源已删除)',
      protocol: source && source.protocol ? source.protocol : '',
      enabled: source ? Number(source.enabled) : 0,
      missing: !source
    })
  }

  return groups.map((group) => {
    const items = grouped.get(group.id) || []
    const groupSubs = items.filter((item) => item.item_type === 'sub')
    const groupNodes = items.filter((item) => item.item_type === 'node')
    return {
      ...group,
      items,
      stats: {
        sub_count: groupSubs.length,
        node_count: groupNodes.length,
        enabled_sub_count: groupSubs.filter((item) => item.enabled && !item.missing).length,
        enabled_node_count: groupNodes.filter((item) => item.enabled && !item.missing).length
      }
    }
  })
}
