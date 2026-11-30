// 异构协议解析器：URI / Base64 / Clash YAML / Sing-Box JSON → 统一中间节点结构。

import yaml from 'js-yaml'
import { base64DecodeToString, base64Encode } from './util.js'

const SCHEME_MAP = {
  vless: 'vless',
  vmess: 'vmess',
  trojan: 'trojan',
  ss: 'ss',
  ssr: 'ssr',
  hysteria2: 'hysteria2',
  hy2: 'hysteria2',
  tuic: 'tuic',
  anytls: 'anytls'
}

const DEFAULT_PORTS = {
  vless: 443,
  vmess: 443,
  trojan: 443,
  ss: 8388,
  hysteria2: 443,
  tuic: 443,
  anytls: 443
}

export function createNode(partial = {}) {
  const protocol = partial.protocol || 'vless'
  return {
    name: partial.name || '',
    protocol,
    server: partial.server || '',
    port: partial.port || DEFAULT_PORTS[protocol] || 443,
    raw_uri: partial.raw_uri || '',
    auth: {
      uuid: '',
      password: '',
      method: '',
      flow: '',
      alterId: 0,
      cipher: 'auto',
      ...(partial.auth || {})
    },
    transport: {
      type: 'tcp',
      path: '/',
      host: '',
      serviceName: '',
      ...(partial.transport || {})
    },
    tls: {
      enabled: false,
      sni: '',
      alpn: [],
      fingerprint: '',
      insecure: false,
      reality: { enabled: false, publicKey: '', shortId: '' },
      ...(partial.tls || {})
    },
    extra: {
      obfs: '',
      obfsPassword: '',
      congestionControl: 'bbr',
      upMbps: 0,
      downMbps: 0,
      ...(partial.extra || {})
    }
  }
}

function firstValue(query, keys, fallback = '') {
  for (const key of keys) {
    const value = query.get(key)
    if (value !== null && value !== undefined && value !== '') return value
  }
  return fallback
}

function splitList(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.filter(Boolean).map(String)
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function truthy(value) {
  if (value === true) return true
  if (value === false || value === undefined || value === null) return false
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase())
}

function applyTransport(node, type, options = {}) {
  let transportType = String(type || 'tcp').toLowerCase()
  if (transportType === 'h2') transportType = 'http'
  node.transport.type = transportType
  node.transport.path = options.path !== undefined ? options.path : node.transport.path
  node.transport.host = options.host !== undefined ? options.host : node.transport.host
  node.transport.serviceName = options.serviceName !== undefined ? options.serviceName : node.transport.serviceName
}

function applyTls(node, options = {}) {
  node.tls.enabled = !!options.enabled
  node.tls.sni = options.sni || ''
  node.tls.alpn = splitList(options.alpn)
  node.tls.fingerprint = options.fingerprint || ''
  node.tls.insecure = !!options.insecure
  node.tls.reality = {
    enabled: !!options.realityEnabled,
    publicKey: options.publicKey || '',
    shortId: options.shortId || ''
  }
}

// ---------------------------------------------------------------------------
// 单条分享链接解析
// ---------------------------------------------------------------------------

export function parseNodeUri(rawUri) {
  if (!rawUri) return null
  const uri = String(rawUri).trim()
  const match = /^([a-z0-9+.-]+):\/\//i.exec(uri)
  if (!match) return null
  const scheme = match[1].toLowerCase()
  const protocol = SCHEME_MAP[scheme]
  if (!protocol || protocol === 'ssr') return null

  if (protocol === 'vmess') return parseVmessUri(uri)
  if (protocol === 'ss') return parseShadowsocksUri(uri)
  return parseUrlStyleUri(uri, protocol)
}

function parseUrlStyleUri(uri, protocol) {
  let url
  try {
    url = new URL(uri)
  } catch {
    return null
  }

  const host = url.hostname
  if (!host) return null
  const port = Number(url.port) || DEFAULT_PORTS[protocol] || 443
  const name = decodeURIComponent((url.hash || '').replace(/^#/, '')) || `${protocol}-${host}`
  const query = url.searchParams

  const node = createNode({ name, protocol, server: host, port, raw_uri: uri })

  const transportType = firstValue(query, ['type', 'network', 'net'], 'tcp')
  applyTransport(node, transportType, {
    path: firstValue(query, ['path'], '/'),
    host: firstValue(query, ['host'], ''),
    serviceName: firstValue(query, ['serviceName', 'servicename'], '')
  })

  const defaultTls = ['trojan', 'hysteria2', 'tuic', 'anytls'].includes(protocol)
  const security = firstValue(query, ['security'], '')
  const tlsEnabled = defaultTls
    ? firstValue(query, ['tls'], '1') !== '0'
    : security
      ? security !== 'none'
      : truthy(firstValue(query, ['tls'], '')) || firstValue(query, ['reality'], '') === '1'

  const publicKey = firstValue(query, ['pbk', 'public-key'], '')
  const shortId = firstValue(query, ['sid', 'short-id'], '')
  applyTls(node, {
    enabled: tlsEnabled,
    sni: firstValue(query, ['sni', 'peer'], ''),
    alpn: firstValue(query, ['alpn'], ''),
    fingerprint: firstValue(query, ['fp', 'fingerprint'], ''),
    insecure: truthy(firstValue(query, ['allowInsecure', 'allow_insecure', 'insecure', 'skip-cert-verify'], '')),
    realityEnabled: !!publicKey,
    publicKey,
    shortId
  })

  if (protocol === 'vless') {
    node.auth.uuid = decodeURIComponent(url.username || '')
    node.auth.flow = firstValue(query, ['flow'], '')
  } else if (protocol === 'trojan') {
    // 标准写法为 trojan://password@host:port，密码落在 username 位。
    node.auth.password = decodeURIComponent(url.password || url.username || '')
  } else if (protocol === 'tuic') {
    node.auth.uuid = decodeURIComponent(url.username || '')
    node.auth.password = decodeURIComponent(url.password || '')
  } else if (protocol === 'anytls') {
    node.auth.password = decodeURIComponent(url.password || url.username || '')
  } else if (protocol === 'hysteria2') {
    if (url.password) {
      node.auth.username = decodeURIComponent(url.username || '')
      node.auth.password = decodeURIComponent(url.password || '')
    } else {
      node.auth.password = decodeURIComponent(url.username || '')
    }
  }

  node.extra.obfs = firstValue(query, ['obfs'], '')
  node.extra.obfsPassword = firstValue(query, ['obfs-password', 'obfs_password'], '')
  node.extra.congestionControl = firstValue(query, ['congestion_control', 'congestion-control'], 'brr') || 'bbr'
  node.extra.upMbps = Number(firstValue(query, ['upmbps', 'up'], '0')) || 0
  node.extra.downMbps = Number(firstValue(query, ['downmbps', 'down'], '0')) || 0

  return node
}

function parseVmessUri(uri) {
  const body = uri.slice('vmess://'.length).trim()
  let payload
  try {
    payload = JSON.parse(base64DecodeToString(body))
  } catch {
    return null
  }
  if (!payload || typeof payload !== 'object') return null

  const host = payload.add || payload.address || ''
  if (!host) return null
  const node = createNode({
    name: payload.ps || payload.remark || `vmess-${host}`,
    protocol: 'vmess',
    server: host,
    port: Number(payload.port) || 443,
    raw_uri: uri
  })

  node.auth.uuid = payload.id || ''
  node.auth.alterId = Number(payload.aid) || 0
  node.auth.cipher = payload.scy || 'auto'

  const net = String(payload.net || 'tcp').toLowerCase()
  applyTransport(node, net, {
    path: payload.path || (net === 'ws' || net === 'httpupgrade' ? '/' : ''),
    host: payload.host || '',
    serviceName: payload.path || ''
  })
  if (net === 'grpc') {
    node.transport.serviceName = payload.path || node.transport.serviceName
    node.transport.path = ''
  }

  applyTls(node, {
    enabled: payload.tls === 'tls' || payload.tls === true || payload.tls === 'reality',
    sni: payload.sni || '',
    alpn: payload.alpn || '',
    fingerprint: payload.fp || '',
    insecure: truthy(payload.allowInsecure || payload['skip-cert-verify']),
    realityEnabled: payload.tls === 'reality',
    publicKey: payload.pbk || '',
    shortId: payload.sid || ''
  })

  return node
}

function parseShadowsocksUri(uri) {
  let body = uri.slice('ss://'.length)
  let name = ''
  const hashIndex = body.indexOf('#')
  if (hashIndex >= 0) {
    name = decodeURIComponent(body.slice(hashIndex + 1))
    body = body.slice(0, hashIndex)
  }
  let query = new URLSearchParams()
  const queryIndex = body.indexOf('?')
  if (queryIndex >= 0) {
    query = new URLSearchParams(body.slice(queryIndex + 1))
    body = body.slice(0, queryIndex)
  }

  let server = ''
  let port = 0
  let method = ''
  let password = ''

  const atIndex = body.lastIndexOf('@')
  if (atIndex >= 0) {
    const userInfo = body.slice(0, atIndex)
    const hostPart = body.slice(atIndex + 1)
    const colon = hostPart.lastIndexOf(':')
    server = colon >= 0 ? hostPart.slice(0, colon) : hostPart
    port = colon >= 0 ? Number(hostPart.slice(colon + 1)) : DEFAULT_PORTS.ss
    if (userInfo.includes(':')) {
      const split = userInfo.indexOf(':')
      method = decodeURIComponent(userInfo.slice(0, split))
      password = decodeURIComponent(userInfo.slice(split + 1))
    } else {
      const decoded = safeDecode(userInfo)
      if (decoded.includes(':')) {
        const split = decoded.indexOf(':')
        method = decoded.slice(0, split)
        password = decoded.slice(split + 1)
      } else {
        method = decodeURIComponent(userInfo)
      }
    }
  } else {
    const decoded = safeDecode(body)
    const at = decoded.lastIndexOf('@')
    if (at < 0) return null
    const userInfo = decoded.slice(0, at)
    const hostPart = decoded.slice(at + 1)
    const colon = hostPart.lastIndexOf(':')
    server = colon >= 0 ? hostPart.slice(0, colon) : hostPart
    port = colon >= 0 ? Number(hostPart.slice(colon + 1)) : DEFAULT_PORTS.ss
    const split = userInfo.indexOf(':')
    if (split >= 0) {
      method = userInfo.slice(0, split)
      password = userInfo.slice(split + 1)
    }
  }

  if (!server) return null

  const node = createNode({
    name: name || `${method || 'ss'}-${server}`,
    protocol: 'ss',
    server,
    port: port || DEFAULT_PORTS.ss,
    raw_uri: uri
  })
  node.auth.method = method
  node.auth.password = password
  node.auth.cipher = method || 'aes-256-gcm'
  if (query.get('plugin')) node.extra.obfs = query.get('plugin')
  return node
}

function safeDecode(value) {
  try {
    return base64DecodeToString(value)
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------------------
// 上游内容解析
// ---------------------------------------------------------------------------

export function parseUpstreamContent(text, contentType = '', depth = 0) {
  return parseUpstreamContentDetailed(text, contentType, depth).nodes
}

// 与 parseUpstreamContent 行为一致，同时返回无法解析的行数，供导入接口统计跳过条数。
export function parseUpstreamContentDetailed(text, contentType = '', depth = 0) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return { nodes: [], skipped: 0 }

  if (trimmed.startsWith('{') || trimmed.startsWith('[') || /application\/json/i.test(contentType)) {
    try {
      const parsed = JSON.parse(trimmed)
      const nodes = parseSingboxConfig(parsed)
      if (nodes.length) return { nodes, skipped: 0 }
    } catch {
      // 继续尝试其它格式。
    }
  }

  if (/^\s*proxies\s*:/m.test(trimmed)) {
    try {
      const doc = yaml.load(trimmed)
      if (doc && Array.isArray(doc.proxies)) {
        const nodes = doc.proxies.map(clashProxyToNode).filter(Boolean)
        if (nodes.length) return { nodes, skipped: Math.max(0, doc.proxies.length - nodes.length) }
      }
    } catch {
      // YAML 解析失败时回落到 URI 行解析。
    }
  }

  if (depth < 2) {
    const decoded = tryDecodeBase64Text(trimmed)
    if (decoded && decoded !== trimmed) {
      const inner = parseUpstreamContentDetailed(decoded, '', depth + 1)
      if (inner.nodes.length) return inner
    }
  }

  return parseUriLinesDetailed(trimmed)
}

export function parseUriLines(text) {
  return parseUriLinesDetailed(text).nodes
}

export function parseUriLinesDetailed(text) {
  const nodes = []
  let skipped = 0
  const lines = String(text || '').split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    if (!/^[a-z0-9+.-]+:\/\//i.test(trimmed)) {
      skipped += 1
      continue
    }
    const node = parseNodeUri(trimmed)
    if (node) nodes.push(node)
    else skipped += 1
  }
  return { nodes, skipped }
}

export function tryDecodeBase64Text(text) {
  const compact = String(text || '').replace(/\s+/g, '')
  if (!compact || compact.length < 8) return ''
  if (!/^[A-Za-z0-9+/=_-]+$/.test(compact)) return ''
  try {
    const decoded = base64DecodeToString(compact)
    if (!decoded) return ''
    const visible = decoded.replace(/[\r\n\t ]/g, '').length
    if (visible / decoded.length < 0.85) return ''
    return decoded
  } catch {
    return ''
  }
}

export function parseSingboxConfig(config) {
  const outbounds = Array.isArray(config) ? config : (config && config.outbounds) || []
  const nodes = []
  for (const outbound of outbounds) {
    if (!outbound || typeof outbound !== 'object') continue
    const node = singboxOutboundToNode(outbound)
    if (node) nodes.push(node)
  }
  return nodes
}

// ---------------------------------------------------------------------------
// Clash / Mihomo → 中间节点
// ---------------------------------------------------------------------------

const CLASH_TYPE_MAP = {
  ss: 'ss',
  shadowsocks: 'ss',
  vmess: 'vmess',
  vless: 'vless',
  trojan: 'trojan',
  hysteria2: 'hysteria2',
  tuic: 'tuic',
  anytls: 'anytls'
}

export function clashProxyToNode(proxy) {
  if (!proxy || typeof proxy !== 'object') return null
  const protocol = CLASH_TYPE_MAP[String(proxy.type || '').toLowerCase()]
  if (!protocol) return null

  const node = createNode({
    name: String(proxy.name || ''),
    protocol,
    server: String(proxy.server || ''),
    port: Number(proxy.port) || DEFAULT_PORTS[protocol]
  })

  node.auth.uuid = proxy.uuid || ''
  node.auth.password = proxy.password || ''
  node.auth.method = proxy.cipher || ''
  node.auth.cipher = proxy.cipher || 'auto'
  node.auth.flow = proxy.flow || ''
  node.auth.alterId = Number(proxy.alterId ?? proxy.alterid) || 0

  const network = String(proxy.network || 'tcp').toLowerCase()
  const wsOpts = proxy['ws-opts'] || {}
  const grpcOpts = proxy['grpc-opts'] || {}
  const h2Opts = proxy['h2-opts'] || {}
  const httpOpts = proxy['http-opts'] || {}
  applyTransport(node, network, {
    path: wsOpts.path || httpOpts.path || h2Opts.path || '/',
    host:
      (wsOpts.headers && (wsOpts.headers.Host || wsOpts.headers.host)) ||
      (httpOpts.headers && (httpOpts.headers.Host || httpOpts.headers.host)) ||
      (Array.isArray(h2Opts.host) ? h2Opts.host[0] : h2Opts.host) ||
      '',
    serviceName: grpcOpts['grpc-service-name'] || ''
  })

  const reality = proxy['reality-opts'] || {}
  applyTls(node, {
    enabled: proxy.tls === true,
    sni: proxy.servername || proxy.sni || '',
    alpn: proxy.alpn || '',
    fingerprint: proxy['client-fingerprint'] || '',
    insecure: proxy['skip-cert-verify'] === true,
    realityEnabled: !!reality['public-key'],
    publicKey: reality['public-key'] || '',
    shortId: reality['short-id'] || ''
  })

  node.extra.obfs = proxy.obfs || ''
  node.extra.obfsPassword = proxy['obfs-password'] || ''
  node.extra.congestionControl = proxy['congestion-controller'] || 'bbr'
  node.extra.upMbps = Number(proxy.up) || 0
  node.extra.downMbps = Number(proxy.down) || 0

  node.raw_uri = nodeToUri(node)
  return node
}

// ---------------------------------------------------------------------------
// Sing-Box → 中间节点
// ---------------------------------------------------------------------------

const SINGBOX_TYPE_MAP = {
  vless: 'vless',
  vmess: 'vmess',
  trojan: 'trojan',
  shadowsocks: 'ss',
  hysteria2: 'hysteria2',
  tuic: 'tuic',
  anytls: 'anytls'
}

export function singboxOutboundToNode(outbound) {
  if (!outbound || typeof outbound !== 'object') return null
  const protocol = SINGBOX_TYPE_MAP[String(outbound.type || '').toLowerCase()]
  if (!protocol) return null

  const node = createNode({
    name: String(outbound.tag || outbound.name || ''),
    protocol,
    server: String(outbound.server || ''),
    port: Number(outbound.server_port || outbound.port) || DEFAULT_PORTS[protocol]
  })

  node.auth.uuid = outbound.uuid || ''
  node.auth.password = outbound.password || ''
  node.auth.method = outbound.method || ''
  node.auth.cipher = outbound.security || 'auto'
  node.auth.flow = outbound.flow || ''
  node.auth.alterId = Number(outbound.alter_id || outbound.alterId) || 0

  const transport = outbound.transport || {}
  const transportType = String(transport.type || 'tcp').toLowerCase()
  const headers = transport.headers || {}
  const hostList = Array.isArray(transport.host) ? transport.host : transport.host ? [transport.host] : []
  applyTransport(node, transportType, {
    path: transport.path || '/',
    host: headers.Host || headers.host || hostList[0] || '',
    serviceName: transport.service_name || ''
  })

  const tls = outbound.tls || {}
  const reality = tls.reality || {}
  const utls = tls.utls || {}
  applyTls(node, {
    enabled: tls.enabled === true,
    sni: tls.server_name || '',
    alpn: tls.alpn || '',
    fingerprint: utls.fingerprint || '',
    insecure: tls.insecure === true,
    realityEnabled: reality.enabled === true,
    publicKey: reality.public_key || '',
    shortId: reality.short_id || ''
  })

  const obfs = outbound.obfs || {}
  node.extra.obfs = obfs.type || ''
  node.extra.obfsPassword = obfs.password || ''
  node.extra.congestionControl = outbound.congestion_control || 'bbr'
  node.extra.upMbps = Number(outbound.up_mbps) || 0
  node.extra.downMbps = Number(outbound.down_mbps) || 0

  node.raw_uri = nodeToUri(node)
  return node
}

// ---------------------------------------------------------------------------
// 中间节点 → 标准分享链接
// ---------------------------------------------------------------------------

function buildQuery(entries) {
  const params = new URLSearchParams()
  for (const [key, value] of entries) {
    if (value === undefined || value === null || value === '') continue
    params.set(key, String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function nodeToUri(node) {
  if (!node) return ''
  const name = encodeURIComponent(node.name || '')
  const server = node.server || ''
  const port = node.port || DEFAULT_PORTS[node.protocol] || 443
  const transport = node.transport || {}
  const tls = node.tls || {}
  const extra = node.extra || {}
  const transportType = transport.type && transport.type !== 'tcp' ? transport.type : ''

  const common = []
  if (transportType) common.push(['type', transportType])
  if (transport.path && transportType) common.push(['path', transport.path])
  if (transport.host && transportType) common.push(['host', transport.host])
  if (transport.serviceName) common.push(['serviceName', transport.serviceName])
  if (tls.enabled) {
    if (tls.sni) common.push(['sni', tls.sni])
    if (tls.alpn && tls.alpn.length) common.push(['alpn', tls.alpn.join(',')])
    if (tls.fingerprint) common.push(['fp', tls.fingerprint])
    if (tls.insecure) common.push(['allowInsecure', '1'])
  }
  if (tls.reality && tls.reality.enabled) {
    common.push(['pbk', tls.reality.publicKey])
    common.push(['sid', tls.reality.shortId])
  }

  switch (node.protocol) {
    case 'vless': {
      const query = buildQuery([['flow', node.auth.flow], ...common])
      return `vless://${node.auth.uuid}@${server}:${port}${query}#${name}`
    }
    case 'trojan': {
      const query = buildQuery(common)
      return `trojan://${encodeURIComponent(node.auth.password)}@${server}:${port}${query}#${name}`
    }
    case 'tuic': {
      const query = buildQuery([
        ['congestion_control', extra.congestionControl],
        ['udp_relay_mode', 'native'],
        ...common
      ])
      return `tuic://${node.auth.uuid}:${encodeURIComponent(node.auth.password)}@${server}:${port}${query}#${name}`
    }
    case 'anytls': {
      const query = buildQuery(common)
      return `anytls://${encodeURIComponent(node.auth.password)}@${server}:${port}${query}#${name}`
    }
    case 'hysteria2': {
      const auth = node.auth.username ? `${node.auth.username}:${node.auth.password}` : node.auth.password
      const query = buildQuery([
        ['obfs', extra.obfs],
        ['obfs-password', extra.obfsPassword],
        ['upmbps', extra.upMbps],
        ['downmbps', extra.downMbps],
        ...common
      ])
      return `hysteria2://${encodeURIComponent(auth)}@${server}:${port}${query}#${name}`
    }
    case 'ss': {
      const userInfo = `${node.auth.method}:${node.auth.password}`
      const query = buildQuery(common)
      return `ss://${base64Encode(userInfo)}@${server}:${port}${query}#${name}`
    }
    case 'vmess': {
      const payload = {
        v: '2',
        ps: node.name,
        add: server,
        port: String(port),
        id: node.auth.uuid,
        aid: String(node.auth.alterId || 0),
        scy: node.auth.cipher || 'auto',
        net: transport.type || 'tcp',
        type: 'none',
        host: transport.host || '',
        path: transport.serviceName || transport.path || '',
        tls: tls.enabled ? 'tls' : '',
        sni: tls.sni || '',
        alpn: (tls.alpn || []).join(','),
        fp: tls.fingerprint || ''
      }
      return `vmess://${base64Encode(JSON.stringify(payload))}`
    }
    default:
      return ''
  }
}

export { base64Encode }
