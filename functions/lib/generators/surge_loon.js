// Surge / Loon 输出。

// Surge / Loon 的节点行以逗号分隔字段，名称中的逗号与等号会破坏格式，这里做最小化替换。
function safeLabel(name) {
  return String(name || 'unnamed').replace(/[,=]/g, ' ').trim() || 'unnamed'
}

function surgeLine(node) {
  const transport = node.transport || {}
  const tls = node.tls || {}
  const label = safeLabel(node.name)
  const fields = []

  if (node.protocol === 'ss') {
    fields.push('ss', node.server, String(node.port))
    fields.push(`encrypt-method=${node.auth.method || 'aes-256-gcm'}`)
    fields.push(`password=${node.auth.password || ''}`)
    fields.push('udp-relay=true')
    return `${label} = ${fields.join(', ')}`
  }

  if (node.protocol === 'vless') {
    fields.push('vless', node.server, String(node.port))
    fields.push(`username=${node.auth.uuid || ''}`)
    if (tls.sni) fields.push(`sni=${tls.sni}`)
    if (tls.insecure) fields.push('skip-cert-verify=true')
    if (transport.type === 'ws') {
      fields.push('ws=true', `ws-path=${transport.path || '/'}`)
      if (transport.host) fields.push(`ws-headers=Host:${transport.host}`)
    }
    return `${label} = ${fields.join(', ')}`
  }

  if (node.protocol === 'vmess') {
    fields.push('vmess', node.server, String(node.port))
    fields.push(`username=${node.auth.uuid || ''}`)
    fields.push('vmess-aead=true')
    if (tls.enabled) {
      fields.push('tls=true')
      if (tls.sni) fields.push(`sni=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    if (transport.type === 'ws') {
      fields.push('ws=true', `ws-path=${transport.path || '/'}`)
      if (transport.host) fields.push(`ws-headers=Host:${transport.host}`)
    }
    return `${label} = ${fields.join(', ')}`
  }

  if (node.protocol === 'trojan') {
    fields.push('trojan', node.server, String(node.port))
    fields.push(`password=${node.auth.password || ''}`)
    if (tls.sni) fields.push(`sni=${tls.sni}`)
    if (tls.insecure) fields.push('skip-cert-verify=true')
    if (transport.type === 'ws') {
      fields.push('ws=true', `ws-path=${transport.path || '/'}`)
      if (transport.host) fields.push(`ws-headers=Host:${transport.host}`)
    }
    return `${label} = ${fields.join(', ')}`
  }

  if (node.protocol === 'hysteria2') {
    fields.push('hysteria2', node.server, String(node.port))
    fields.push(`password=${node.auth.password || ''}`)
    if (node.extra.downMbps) fields.push(`download-bandwidth=${node.extra.downMbps}`)
    if (tls.sni) fields.push(`sni=${tls.sni}`)
    if (tls.insecure) fields.push('skip-cert-verify=true')
    return `${label} = ${fields.join(', ')}`
  }

  if (node.protocol === 'tuic') {
    fields.push('tuic', node.server, String(node.port))
    fields.push(`uuid=${node.auth.uuid || ''}`)
    fields.push(`password=${node.auth.password || ''}`)
    if (tls.sni) fields.push(`sni=${tls.sni}`)
    if (tls.insecure) fields.push('skip-cert-verify=true')
    return `${label} = ${fields.join(', ')}`
  }

  return null
}

function loonLine(node) {
  const transport = node.transport || {}
  const tls = node.tls || {}
  const label = safeLabel(node.name)
  const fields = []
  const transportType = transport.type === 'ws' ? 'ws' : 'tcp'

  if (node.protocol === 'ss') {
    fields.push('shadowsocks', node.server, String(node.port))
    fields.push(node.auth.method || 'aes-256-gcm')
    fields.push(node.auth.password || '')
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'vless') {
    fields.push('vless', node.server, String(node.port))
    fields.push(`username=${node.auth.uuid || ''}`)
    fields.push(`transport=${transportType}`)
    if (transportType === 'ws') {
      fields.push(`path=${transport.path || '/'}`)
      if (transport.host) fields.push(`host=${transport.host}`)
    }
    if (tls.enabled) {
      fields.push('over-tls=true')
      if (tls.sni) fields.push(`tls-name=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'vmess') {
    fields.push('vmess', node.server, String(node.port))
    fields.push(`username=${node.auth.uuid || ''}`)
    fields.push(`transport=${transportType}`)
    if (transportType === 'ws') {
      fields.push(`path=${transport.path || '/'}`)
      if (transport.host) fields.push(`host=${transport.host}`)
    }
    if (tls.enabled) {
      fields.push('over-tls=true')
      if (tls.sni) fields.push(`tls-name=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'trojan') {
    fields.push('trojan', node.server, String(node.port))
    fields.push(`password=${node.auth.password || ''}`)
    fields.push(`transport=${transportType}`)
    if (transportType === 'ws') {
      fields.push(`path=${transport.path || '/'}`)
      if (transport.host) fields.push(`host=${transport.host}`)
    }
    if (tls.enabled) {
      fields.push('over-tls=true')
      if (tls.sni) fields.push(`tls-name=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'hysteria2') {
    fields.push('hysteria2', node.server, String(node.port))
    fields.push(`password=${node.auth.password || ''}`)
    if (tls.sni) fields.push(`sni=${tls.sni}`)
    if (tls.insecure) fields.push('skip-cert-verify=true')
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'tuic') {
    fields.push('tuic', node.server, String(node.port))
    fields.push(`uuid=${node.auth.uuid || ''}`)
    fields.push(`password=${node.auth.password || ''}`)
    if (tls.enabled) {
      fields.push('over-tls=true')
      if (tls.sni) fields.push(`tls-name=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    return `${label} = ${fields.join(',')}`
  }

  if (node.protocol === 'anytls') {
    fields.push('anytls', node.server, String(node.port))
    fields.push(`password=${node.auth.password || ''}`)
    if (tls.enabled) {
      fields.push('over-tls=true')
      if (tls.sni) fields.push(`tls-name=${tls.sni}`)
      if (tls.insecure) fields.push('skip-cert-verify=true')
    }
    return `${label} = ${fields.join(',')}`
  }

  return null
}

function commonHeader(title) {
  return [
    `#!name = ${title}`,
    '#!desc = 由 cf-sub-hub 自动生成',
    '',
    '[General]',
    'skip-proxy = 127.0.0.1, 192.168.0.0/16, 10.0.0.0/8, 172.16.0.0/12, localhost, *.local',
    'exclude-simple-hostnames = true',
    'ipv6 = false',
    'internet-test-url = http://www.gstatic.com/generate_204',
    'proxy-test-url = http://www.gstatic.com/generate_204',
    'test-timeout = 5',
    '',
    '[Proxy]',
    'DIRECT = direct'
  ]
}

function groupSection(labels, separator) {
  return [
    '',
    '[Proxy Group]',
    `节点选择 = select${separator}${labels.length ? labels.join(separator) : 'DIRECT'}`,
    `国内直连 = select${separator}DIRECT${separator}节点选择`,
    `兜底匹配 = select${separator}节点选择${separator}DIRECT`,
    '',
    '[Rule]',
    'GEOIP,CN,国内直连',
    'FINAL,兜底匹配'
  ]
}

export function generateSurge(nodes, options = {}) {
  const title = options.title || 'cf-sub-hub'
  const lines = commonHeader(title)
  const labels = []
  for (const node of nodes) {
    const line = surgeLine(node)
    if (!line) continue
    lines.push(line)
    labels.push(safeLabel(node.name))
  }
  lines.push(...groupSection(labels, ', '))
  return { body: `${lines.join('\n')}\n`, contentType: 'text/plain; charset=utf-8' }
}

export function generateLoon(nodes, options = {}) {
  const title = options.title || 'cf-sub-hub'
  const lines = commonHeader(title)
  const labels = []
  for (const node of nodes) {
    const line = loonLine(node)
    if (!line) continue
    lines.push(line)
    labels.push(safeLabel(node.name))
  }
  lines.push(...groupSection(labels, ','))
  return { body: `${lines.join('\n')}\n`, contentType: 'text/plain; charset=utf-8' }
}
