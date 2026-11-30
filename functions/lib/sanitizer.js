// Sing-Box 出站严格清洗：按协议白名单裁剪字段，剔除未知字段与 Clash 残留字段。
// sing-box 1.12+ 的出站结构与 Clash 差异很大，直接透传会产生大量被忽略的脏字段，
// 这里统一做字段白名单 + 数值强转 + 内核互斥字段消解。

// 各协议的顶层字段白名单。未列出的字段一律剔除，包括
// client-fingerprint / skip-cert-verify / servername / ws-opts / reality-opts /
// alterId / cipher / up / down / congestion-controller / udp-relay-mode 等 Clash 残留。
const TOP_LEVEL_FIELDS = {
  vless: [
    'type', 'tag', 'server', 'server_port', 'uuid', 'flow', 'network',
    'packet_encoding', 'tls', 'transport', 'multiplex'
  ],
  vmess: [
    'type', 'tag', 'server', 'server_port', 'uuid', 'security', 'alter_id',
    'global_padding', 'authenticated_length', 'network', 'packet_encoding',
    'tls', 'transport', 'multiplex'
  ],
  trojan: [
    'type', 'tag', 'server', 'server_port', 'password', 'network',
    'packet_encoding', 'tls', 'transport', 'multiplex'
  ],
  shadowsocks: [
    'type', 'tag', 'server', 'server_port', 'method', 'password', 'plugin',
    'plugin_opts', 'network', 'udp_over_tcp', 'multiplex'
  ],
  hysteria2: [
    'type', 'tag', 'server', 'server_port', 'server_ports', 'password', 'obfs',
    'up_mbps', 'down_mbps', 'network', 'tls'
  ],
  tuic: [
    'type', 'tag', 'server', 'server_port', 'uuid', 'password',
    'congestion_control', 'udp_relay_mode', 'udp_over_stream',
    'zero_rtt_handshake', 'heartbeat', 'network', 'tls'
  ],
  anytls: [
    'type', 'tag', 'server', 'server_port', 'password',
    'idle_session_check_interval', 'idle_session_timeout', 'min_idle_session', 'tls'
  ]
}

const TLS_FIELDS = ['enabled', 'server_name', 'insecure', 'alpn', 'utls', 'reality', 'certificate']
const UTLS_FIELDS = ['enabled', 'fingerprint']
const REALITY_FIELDS = ['enabled', 'public_key', 'short_id']
const TRANSPORT_FIELDS = [
  'type', 'host', 'path', 'service_name', 'method', 'headers',
  'idle_timeout', 'ping_timeout', 'permit_without_stream'
]

// 非裸 TCP 传输：使用这些传输方式时 VLESS 的 flow 字段必须删除。
const NON_BARE_TCP_TRANSPORTS = new Set(['ws', 'grpc', 'httpupgrade', 'http', 'h2', 'xhttp'])

function isEmptyValue(value) {
  if (value === undefined || value === null) return true
  if (typeof value === 'string') return value.trim() === ''
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

// 只保留白名单字段，并剔除空值。
function pickWhitelist(source, fields) {
  const out = {}
  for (const field of fields) {
    if (!source || !(field in source)) continue
    const value = source[field]
    if (isEmptyValue(value)) continue
    out[field] = value
  }
  return out
}

// server_port 强转为 1-65535 的合法整数，非法返回 null。
export function toValidPort(value) {
  const num = Number.parseInt(String(value ?? '').trim(), 10)
  if (!Number.isFinite(num)) return null
  if (num < 1 || num > 65535) return null
  return num
}

// 上下行速率提取纯整数，例如 "100 Mbps" → 100。
export function toMbps(value) {
  const digits = String(value ?? '').replace(/[^\d]/g, '')
  if (!digits) return null
  const num = Number.parseInt(digits, 10)
  if (!Number.isFinite(num) || num <= 0) return null
  return num
}

function sanitizeAlpn(value) {
  if (!Array.isArray(value)) return []
  return value.map((item) => String(item || '').trim()).filter(Boolean)
}

function sanitizeTls(value) {
  if (!value || typeof value !== 'object') return undefined
  const tls = pickWhitelist(value, TLS_FIELDS)
  if (Array.isArray(value.alpn)) {
    const alpn = sanitizeAlpn(value.alpn)
    if (alpn.length) tls.alpn = alpn
    else delete tls.alpn
  }
  if (value.utls && typeof value.utls === 'object') {
    const utls = pickWhitelist(value.utls, UTLS_FIELDS)
    if (Object.keys(utls).length) tls.utls = utls
  }
  if (value.reality && typeof value.reality === 'object') {
    const reality = pickWhitelist(value.reality, REALITY_FIELDS)
    if (Object.keys(reality).length) tls.reality = reality
  }
  return Object.keys(tls).length ? tls : undefined
}

function sanitizeTransport(value) {
  if (!value || typeof value !== 'object') return undefined
  const transport = pickWhitelist(value, TRANSPORT_FIELDS)
  if (value.headers && typeof value.headers === 'object') {
    const headers = {}
    for (const [key, item] of Object.entries(value.headers)) {
      if (isEmptyValue(item)) continue
      headers[key] = item
    }
    if (Object.keys(headers).length) transport.headers = headers
  }
  return Object.keys(transport).length ? transport : undefined
}

// 清洗单个 sing-box 出站，非法节点返回 null。
export function sanitizeOutbound(outbound) {
  if (!outbound || typeof outbound !== 'object') return null

  const type = String(outbound.type || '').toLowerCase()
  const allowed = TOP_LEVEL_FIELDS[type]
  if (!allowed) return null

  const out = pickWhitelist(outbound, allowed)
  out.type = type
  if (typeof outbound.tag === 'string') out.tag = outbound.tag.trim()
  if (typeof outbound.server === 'string') out.server = outbound.server.trim()

  const tls = sanitizeTls(outbound.tls)
  if (tls) out.tls = tls
  else delete out.tls

  const transport = sanitizeTransport(outbound.transport)
  if (transport) out.transport = transport
  else delete out.transport

  // Hysteria2 使用 server_ports 端口范围时不再输出单个 server_port。
  if (type === 'hysteria2') {
    if (out.server_ports) {
      delete out.server_port
    } else {
      const port = toValidPort(out.server_port)
      if (port === null) return null
      out.server_port = port
    }
    if ('up_mbps' in out) {
      const up = toMbps(out.up_mbps)
      if (up === null) delete out.up_mbps
      else out.up_mbps = up
    }
    if ('down_mbps' in out) {
      const down = toMbps(out.down_mbps)
      if (down === null) delete out.down_mbps
      else out.down_mbps = down
    }
  } else {
    const port = toValidPort(out.server_port)
    if (port === null) return null
    out.server_port = port
  }

  // TUIC 开启 udp_over_stream 后与 udp_relay_mode 互斥。
  if (type === 'tuic' && out.udp_over_stream === true) {
    delete out.udp_relay_mode
  }

  // VLESS 使用 ws / grpc / httpupgrade 等非裸 TCP 传输时 flow 必须删除。
  if (type === 'vless' && out.flow) {
    const transportType = String((out.transport && out.transport.type) || 'tcp').toLowerCase()
    if (NON_BARE_TCP_TRANSPORTS.has(transportType)) delete out.flow
  }

  return out
}

// 批量清洗，非法节点直接丢弃。
export function sanitizeOutbounds(outbounds) {
  const out = []
  for (const outbound of Array.isArray(outbounds) ? outbounds : []) {
    const sanitized = sanitizeOutbound(outbound)
    if (sanitized) out.push(sanitized)
  }
  return out
}
