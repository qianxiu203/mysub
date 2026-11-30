// Sing-Box 1.12+ JSON 输出：使用新版 route action 与远程 .srs 规则集。

import { DEFAULT_SINGBOX_RULES, DEFAULT_SINGBOX_RULE_SET, DEFAULT_SINGBOX_TEMPLATE } from '../templates.js'

function singboxTls(node) {
  const tls = node.tls || {}
  if (!tls.enabled) return undefined
  const out = { enabled: true }
  if (tls.sni) out.server_name = tls.sni
  if (Array.isArray(tls.alpn) && tls.alpn.length) out.alpn = tls.alpn
  if (tls.insecure) out.insecure = true
  if (tls.reality && tls.reality.enabled) {
    out.reality = {
      enabled: true,
      public_key: tls.reality.publicKey || '',
      short_id: tls.reality.shortId || ''
    }
  }
  if (tls.fingerprint) out.utls = { enabled: true, fingerprint: tls.fingerprint }
  return out
}

function singboxTransport(node) {
  const transport = node.transport || {}
  const type = String(transport.type || 'tcp').toLowerCase()
  if (type === 'tcp') return undefined
  if (type === 'ws') {
    const out = { type: 'ws', path: transport.path || '/' }
    if (transport.host) out.headers = { Host: transport.host }
    return out
  }
  if (type === 'httpupgrade') {
    const out = { type: 'httpupgrade', path: transport.path || '/' }
    if (transport.host) out.host = transport.host
    return out
  }
  if (type === 'grpc') {
    return { type: 'grpc', service_name: transport.serviceName || '' }
  }
  if (type === 'http' || type === 'xhttp' || type === 'h2') {
    const out = { type: 'http', path: transport.path || '/' }
    if (transport.host) out.host = [transport.host]
    return out
  }
  return undefined
}

export function nodeToSingboxOutbound(node) {
  const tls = singboxTls(node)
  const transport = singboxTransport(node)
  const extra = node.extra || {}

  switch (node.protocol) {
    case 'vless': {
      const out = {
        type: 'vless',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        uuid: node.auth.uuid || ''
      }
      if (node.auth.flow) out.flow = node.auth.flow
      if (tls) out.tls = tls
      if (transport) out.transport = transport
      return out
    }
    case 'vmess': {
      const out = {
        type: 'vmess',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        uuid: node.auth.uuid || '',
        security: node.auth.cipher || 'auto',
        alter_id: node.auth.alterId || 0
      }
      if (tls) out.tls = tls
      if (transport) out.transport = transport
      return out
    }
    case 'trojan': {
      const out = {
        type: 'trojan',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        password: node.auth.password || ''
      }
      if (tls) out.tls = tls
      if (transport) out.transport = transport
      return out
    }
    case 'ss': {
      return {
        type: 'shadowsocks',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        method: node.auth.method || 'aes-256-gcm',
        password: node.auth.password || ''
      }
    }
    case 'hysteria2': {
      const out = {
        type: 'hysteria2',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        password: node.auth.password || ''
      }
      if (extra.obfs) out.obfs = { type: extra.obfs, password: extra.obfsPassword || '' }
      if (extra.upMbps) out.up_mbps = extra.upMbps
      if (extra.downMbps) out.down_mbps = extra.downMbps
      if (tls) out.tls = tls
      return out
    }
    case 'tuic': {
      const out = {
        type: 'tuic',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        uuid: node.auth.uuid || '',
        password: node.auth.password || '',
        congestion_control: extra.congestionControl || 'bbr',
        udp_relay_mode: 'native'
      }
      if (tls) out.tls = tls
      return out
    }
    case 'anytls': {
      const out = {
        type: 'anytls',
        tag: node.name,
        server: node.server,
        server_port: node.port,
        password: node.auth.password || ''
      }
      if (tls) out.tls = tls
      return out
    }
    default:
      return null
  }
}

// 1.12 规范：移除已废弃的 geosite/geoip 规则字段以及 block/dns 出站类型。
function sanitize(config) {
  if (!config || typeof config !== 'object') return config
  if (Array.isArray(config.outbounds)) {
    config.outbounds = config.outbounds.filter(
      (outbound) => outbound && !['block', 'dns'].includes(String(outbound.type || '').toLowerCase())
    )
  }
  const route = config.route
  if (route && Array.isArray(route.rules)) {
    route.rules = route.rules.filter((rule) => {
      if (!rule || typeof rule !== 'object') return true
      return !('geosite' in rule) && !('geoip' in rule)
    })
  }
  return config
}

export function generateSingbox(nodes, options = {}) {
  const names = nodes.map((node) => node.name)
  const proxyOutbounds = nodes.map(nodeToSingboxOutbound).filter(Boolean)
  const outbounds = [
    {
      type: 'selector',
      tag: '节点选择',
      outbounds: [...names, 'direct'],
      default: names.length ? names[0] : 'direct'
    },
    { type: 'selector', tag: '国内直连', outbounds: ['direct', '节点选择'] },
    { type: 'selector', tag: '兜底匹配', outbounds: ['节点选择', 'direct'] },
    { type: 'direct', tag: 'direct' },
    ...proxyOutbounds
  ]

  const rules = Array.isArray(options.singboxRules) && options.singboxRules.length ? options.singboxRules : DEFAULT_SINGBOX_RULES
  const ruleSet = Array.isArray(options.singboxRuleSet) && options.singboxRuleSet.length ? options.singboxRuleSet : DEFAULT_SINGBOX_RULE_SET

  const custom = typeof options.singboxTemplate === 'string' ? options.singboxTemplate.trim() : ''
  const render = (source) =>
    source
      .replace(/\{\{OUTBOUNDS\}\}/g, JSON.stringify(outbounds))
      .replace(/\{\{RULES\}\}/g, JSON.stringify(rules))
      .replace(/\{\{RULE_SET\}\}/g, JSON.stringify(ruleSet))
      .replace(/\{\{FINAL\}\}/g, JSON.stringify('节点选择'))

  let config = null
  try {
    config = JSON.parse(render(custom || DEFAULT_SINGBOX_TEMPLATE))
  } catch {
    config = null
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    try {
      config = JSON.parse(render(DEFAULT_SINGBOX_TEMPLATE))
    } catch {
      config = null
    }
  }
  if (!config) config = { outbounds, route: { rules, rule_set: ruleSet, final: '节点选择' } }

  if (!Array.isArray(config.outbounds)) config.outbounds = outbounds
  if (!config.route || typeof config.route !== 'object') config.route = {}
  if (!Array.isArray(config.route.rules)) config.route.rules = rules
  if (!Array.isArray(config.route.rule_set)) config.route.rule_set = ruleSet
  if (!config.route.final) config.route.final = '节点选择'

  sanitize(config)

  return {
    body: `${JSON.stringify(config, null, 2)}\n`,
    contentType: 'application/json; charset=utf-8'
  }
}
