// Clash / Mihomo YAML 输出。

import yaml from 'js-yaml'
import { DEFAULT_CLASH_RULES, DEFAULT_CLASH_TEMPLATE } from '../templates.js'
import { fetchRemoteTemplate, isRemoteTemplate } from '../template-loader.js'

// 模板中可用的聚合节点占位符。
export const ALL_NODES_PLACEHOLDER = '__ALL_NODES__'

function clean(value) {
  if (Array.isArray(value)) {
    return value.map(clean).filter((item) => item !== undefined)
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      const cleaned = clean(item)
      if (cleaned === undefined || cleaned === null) continue
      if (Array.isArray(cleaned) && cleaned.length === 0) continue
      if (!Array.isArray(cleaned) && typeof cleaned === 'object' && Object.keys(cleaned).length === 0) continue
      out[key] = cleaned
    }
    return out
  }
  if (value === undefined || value === null) return undefined
  if (typeof value === 'number' && !Number.isFinite(value)) return undefined
  return value
}

function applyTls(proxy, node, sniKey) {
  const tls = node.tls || {}
  if (!tls.enabled) return
  proxy.tls = true
  if (tls.sni) proxy[sniKey] = tls.sni
  if (Array.isArray(tls.alpn) && tls.alpn.length) proxy.alpn = tls.alpn
  if (tls.fingerprint) proxy['client-fingerprint'] = tls.fingerprint
  if (tls.insecure) proxy['skip-cert-verify'] = true
  if (tls.reality && tls.reality.enabled) {
    proxy['reality-opts'] = {
      'public-key': tls.reality.publicKey || '',
      'short-id': tls.reality.shortId || ''
    }
  }
}

function applyTransport(proxy, node) {
  const transport = node.transport || {}
  let type = String(transport.type || 'tcp').toLowerCase()
  if (type === 'xhttp') type = 'h2'
  if (type === 'http') type = 'h2'
  proxy.network = type
  if (type === 'ws') {
    proxy['ws-opts'] = { path: transport.path || '/' }
    if (transport.host) proxy['ws-opts'].headers = { Host: transport.host }
  } else if (type === 'httpupgrade') {
    proxy['ws-opts'] = { path: transport.path || '/', 'v2ray-http-upgrade': true }
    if (transport.host) proxy['ws-opts'].headers = { Host: transport.host }
  } else if (type === 'grpc') {
    proxy['grpc-opts'] = { 'grpc-service-name': transport.serviceName || '' }
  } else if (type === 'h2') {
    proxy['h2-opts'] = { path: transport.path || '/' }
    if (transport.host) proxy['h2-opts'].host = [transport.host]
  }
}

export function nodeToClashProxy(node) {
  const proxy = { name: node.name, type: node.protocol, server: node.server, port: node.port }
  const extra = node.extra || {}

  switch (node.protocol) {
    case 'ss':
      proxy.cipher = node.auth.method || 'aes-256-gcm'
      proxy.password = node.auth.password || ''
      proxy.udp = true
      break
    case 'vless':
      proxy.uuid = node.auth.uuid || ''
      if (node.auth.flow) proxy.flow = node.auth.flow
      applyTls(proxy, node, 'servername')
      applyTransport(proxy, node)
      break
    case 'vmess':
      proxy.uuid = node.auth.uuid || ''
      proxy.alterId = node.auth.alterId || 0
      proxy.cipher = node.auth.cipher || 'auto'
      applyTls(proxy, node, 'servername')
      applyTransport(proxy, node)
      break
    case 'trojan':
      proxy.password = node.auth.password || ''
      proxy.udp = true
      applyTls(proxy, node, 'sni')
      applyTransport(proxy, node)
      break
    case 'hysteria2':
      proxy.password = node.auth.password || ''
      if (extra.obfs) {
        proxy.obfs = extra.obfs
        proxy['obfs-password'] = extra.obfsPassword || ''
      }
      if (extra.upMbps) proxy.up = extra.upMbps
      if (extra.downMbps) proxy.down = extra.downMbps
      applyTls(proxy, node, 'sni')
      break
    case 'tuic':
      proxy.uuid = node.auth.uuid || ''
      proxy.password = node.auth.password || ''
      proxy['congestion-controller'] = extra.congestionControl || 'bbr'
      proxy['udp-relay-mode'] = 'native'
      applyTls(proxy, node, 'sni')
      break
    case 'anytls':
      proxy.password = node.auth.password || ''
      proxy.udp = true
      applyTls(proxy, node, 'sni')
      break
    default:
      break
  }

  return clean(proxy)
}

// 把模板里的 __ALL_NODES__ 占位符原地展开为全部聚合节点名。
function expandProxyGroup(group, names) {
  if (!group || !Array.isArray(group.proxies)) return false
  if (!group.proxies.includes(ALL_NODES_PLACEHOLDER)) return false
  group.proxies = group.proxies.flatMap((item) =>
    item === ALL_NODES_PLACEHOLDER ? [...names] : [item]
  )
  return true
}

// 第三方模板的分组注入规则：
// 1. 使用 Mihomo include-all: true 的分组完整保留，不做任何展开；
// 2. 含 __ALL_NODES__ 占位符的分组原地展开；
// 3. 主选择组 proxies 为空时自动填入全部聚合节点名。
function ensureProxyGroups(groups, names, defaults) {
  if (!Array.isArray(groups) || !groups.length) return defaults
  const hasIncludeAll = groups.some((group) => group && group['include-all'] === true)

  let expanded = false
  for (const group of groups) {
    // include-all 分组完整保留，其余分组里的占位符照常展开。
    if (group && group['include-all'] === true) continue
    expanded = expandProxyGroup(group, names) || expanded
  }
  if (hasIncludeAll || expanded) return groups

  const selector = groups.find((group) => group && group.name === '节点选择')
  if (selector && Array.isArray(selector.proxies)) {
    if (!selector.proxies.length) {
      selector.proxies = [...names]
      return groups
    }
    const missing = names.filter((name) => !selector.proxies.includes(name))
    if (missing.length) selector.proxies = [...selector.proxies, ...missing]
    return groups
  }
  return [defaults[0], ...groups]
}

// 模板既支持粘贴原文，也支持单行远程 URL；拉取失败时回退内置默认模板。
async function resolveTemplateSource(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  if (!isRemoteTemplate(raw)) return raw
  const remote = await fetchRemoteTemplate(raw)
  return remote.ok ? remote.body : ''
}

export async function generateClash(nodes, options = {}) {
  const names = nodes.map((node) => node.name)
  const proxies = nodes.map(nodeToClashProxy).filter((proxy) => proxy && proxy.name)
  const rules = Array.isArray(options.clashRules) && options.clashRules.length ? options.clashRules : DEFAULT_CLASH_RULES
  const defaultGroups = [
    { name: '节点选择', type: 'select', proxies: ['DIRECT', ...names] },
    { name: '国内直连', type: 'select', proxies: ['DIRECT', '节点选择'] },
    { name: '兜底匹配', type: 'select', proxies: ['节点选择', 'DIRECT'] }
  ]

  const proxiesYaml = yaml.dump(proxies, { lineWidth: -1, noRefs: true }).trimEnd()
  const namesYaml = names.length ? names.map((name) => `      - ${JSON.stringify(name)}`).join('\n') : '      - DIRECT'
  const rulesYaml = rules.map((rule) => `  - ${JSON.stringify(String(rule))}`).join('\n')

  const custom = await resolveTemplateSource(options.clashTemplate)
  const render = (source) =>
    source
      .replace(/\{\{PROXIES\}\}/g, proxiesYaml)
      .replace(/\{\{PROXY_NAMES\}\}/g, namesYaml)
      .replace(/\{\{RULES\}\}/g, rulesYaml)

  let config = null
  try {
    config = yaml.load(render(custom || DEFAULT_CLASH_TEMPLATE))
  } catch {
    config = null
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    try {
      config = yaml.load(render(DEFAULT_CLASH_TEMPLATE))
    } catch {
      config = {}
    }
  }

  config.proxies = proxies
  config['proxy-groups'] = ensureProxyGroups(config['proxy-groups'], names, defaultGroups)
  if (!Array.isArray(config.rules)) config.rules = rules

  return {
    body: yaml.dump(config, { lineWidth: -1, noRefs: true }),
    contentType: 'text/yaml; charset=utf-8'
  }
}
