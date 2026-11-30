// Quantumult X（圈 X）原生输出：按 [server_remote] 规范逐行输出节点文本。
// 仅输出圈 X 支持的协议：shadowsocks / vmess / trojan / vless / anytls，其余协议静默跳过。

const SUPPORTED_PROTOCOLS = new Set(['ss', 'vmess', 'trojan', 'vless', 'anytls'])

// 节点名中的逗号与等号会破坏 QX 的键值分隔，这里做最小化替换。
function safeLabel(name) {
  return String(name || 'unnamed').replace(/[,=]/g, ' ').trim() || 'unnamed'
}

function joinFields(fields) {
  return fields.filter((field) => field !== '' && field !== undefined && field !== null).join(', ')
}

function vmessMethod(node) {
  const cipher = String((node.auth && node.auth.cipher) || '').trim()
  if (!cipher || cipher === 'auto') return 'none'
  return cipher
}

// Reality 相关字段：公钥保持 base64，短 ID 保持十六进制。
function realityFields(tls) {
  const reality = tls.reality || {}
  if (!reality.enabled) return []
  const fields = []
  if (reality.publicKey) fields.push(`reality-base64-pubkey=${reality.publicKey}`)
  if (reality.shortId) fields.push(`reality-hex-shortid=${reality.shortId}`)
  return fields
}

// 传输层映射：QX 使用 obfs 字段区分 ws / http / over-tls。
function transportFields(node) {
  const transport = node.transport || {}
  const tls = node.tls || {}
  const type = String(transport.type || 'tcp').toLowerCase()
  const fields = []

  if (type === 'ws') {
    fields.push('obfs=ws')
    if (transport.host) fields.push(`obfs-host=${transport.host}`)
    if (transport.path) fields.push(`obfs-uri=${transport.path}`)
    return fields
  }
  if (type === 'httpupgrade' || type === 'http' || type === 'h2') {
    fields.push('obfs=http')
    if (transport.host) fields.push(`obfs-host=${transport.host}`)
    if (transport.path) fields.push(`obfs-uri=${transport.path}`)
    return fields
  }
  if (tls.enabled) fields.push('obfs=over-tls')
  return fields
}

function tlsFields(node) {
  const tls = node.tls || {}
  const fields = []
  if (tls.sni) fields.push(`tls-host=${tls.sni}`)
  fields.push(`tls-verification=${tls.insecure ? 'false' : 'true'}`)
  return fields
}

export function nodeToQuanxLine(node) {
  if (!node || !SUPPORTED_PROTOCOLS.has(node.protocol)) return null

  const auth = node.auth || {}
  const tls = node.tls || {}
  const server = `${node.server}:${node.port}`
  const tag = `tag=${safeLabel(node.name)}`

  if (node.protocol === 'ss') {
    return joinFields([
      `shadowsocks=${server}`,
      `method=${auth.method || 'aes-256-gcm'}`,
      `password=${auth.password || ''}`,
      'udp-relay=true',
      'fast-open=false',
      tag
    ])
  }

  if (node.protocol === 'vmess') {
    const fields = [
      `vmess=${server}`,
      `method=${vmessMethod(node)}`,
      `password=${auth.uuid || ''}`,
      ...transportFields(node),
      ...tlsFields(node),
      'fast-open=false',
      'udp-relay=true',
      tag
    ]
    return joinFields(fields)
  }

  if (node.protocol === 'trojan') {
    return joinFields([
      `trojan=${server}`,
      `password=${auth.password || ''}`,
      'over-tls=true',
      ...tlsFields(node),
      'fast-open=false',
      'udp-relay=true',
      tag
    ])
  }

  if (node.protocol === 'vless') {
    const transportType = String((node.transport && node.transport.type) || 'tcp').toLowerCase()
    const fields = [
      `vless=${server}`,
      'method=none',
      `password=${auth.uuid || ''}`,
      ...transportFields(node),
      ...tlsFields(node),
      ...realityFields(tls)
    ]
    // vless-flow 仅适用于裸 TCP 传输。
    if (auth.flow && transportType === 'tcp') fields.push(`vless-flow=${auth.flow}`)
    fields.push('fast-open=false', 'udp-relay=true', tag)
    return joinFields(fields)
  }

  if (node.protocol === 'anytls') {
    return joinFields([
      `anytls=${server}`,
      `password=${auth.password || ''}`,
      'over-tls=true',
      ...tlsFields(node),
      'fast-open=false',
      'udp-relay=true',
      tag
    ])
  }

  return null
}

export function generateQuanx(nodes, options = {}) {
  const title = options.title || 'cf-sub-hub'
  const lines = ['[server_remote]']

  for (const node of nodes || []) {
    const line = nodeToQuanxLine(node)
    // 圈 X 不支持的协议（hysteria2 / tuic 等）静默跳过，保证整份列表可解析。
    if (!line) continue
    lines.push(line)
  }

  lines.push('', '#!name = ' + title, '#!desc = 由 cf-sub-hub 自动生成')
  return { body: `${lines.join('\n')}\n`, contentType: 'text/plain; charset=utf-8' }
}
