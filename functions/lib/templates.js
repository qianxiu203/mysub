// 内置 Clash 与 Sing-Box 1.12+ 分流模板，以及 settings 键的读写。

export const SETTING_KEYS = ['clash_template', 'singbox_template', 'default_external_backend']

export const DEFAULT_CLASH_RULES = ['GEOIP,CN,国内直连', 'MATCH,兜底匹配']

export const DEFAULT_CLASH_TEMPLATE = `# 由 cf-sub-hub 自动生成
mixed-port: 7890
allow-lan: false
mode: rule
log-level: info
ipv6: false
unified-delay: true
tcp-concurrent: true

proxies:
{{PROXIES}}

proxy-groups:
  - name: 节点选择
    type: select
    proxies:
      - DIRECT
{{PROXY_NAMES}}
  - name: 国内直连
    type: select
    proxies:
      - DIRECT
      - 节点选择
  - name: 兜底匹配
    type: select
    proxies:
      - 节点选择
      - DIRECT

rules:
{{RULES}}
`

export const DEFAULT_SINGBOX_RULES = [
  { action: 'sniff' },
  { action: 'hijack-dns' },
  { rule_set: ['geosite-cn'], outbound: 'direct' },
  { rule_set: ['geoip-cn'], outbound: 'direct' }
]

export const DEFAULT_SINGBOX_RULE_SET = [
  {
    type: 'remote',
    tag: 'geosite-cn',
    format: 'binary',
    url: 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs',
    download_detour: 'direct'
  },
  {
    type: 'remote',
    tag: 'geoip-cn',
    format: 'binary',
    url: 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
    download_detour: 'direct'
  }
]

export const DEFAULT_SINGBOX_TEMPLATE = `{
  "log": {
    "level": "info",
    "timestamp": true
  },
  "dns": {
    "servers": [
      { "tag": "dns-remote", "address": "https://1.1.1.1/dns-query" },
      { "tag": "dns-local", "address": "local" }
    ],
    "strategy": "ipv4_only"
  },
  "inbounds": [
    {
      "type": "tun",
      "tag": "tun-in",
      "address": ["172.19.0.1/30"],
      "auto_route": true,
      "strict_route": true,
      "sniff": true,
      "sniff_override_destination": false
    }
  ],
  "outbounds": {{OUTBOUNDS}},
  "route": {
    "rules": {{RULES}},
    "rule_set": {{RULE_SET}},
    "final": {{FINAL}}
  },
  "experimental": {
    "cache_file": {
      "enabled": true,
      "store_fakeip": false
    }
  }
}
`

export const DEFAULT_EXTERNAL_BACKEND = ''

export async function readSettings(env) {
  const rows = await env.DB.prepare('SELECT key, value FROM settings').all()
  const map = {}
  for (const row of rows.results || []) map[row.key] = row.value
  return {
    clash_template: map.clash_template || '',
    singbox_template: map.singbox_template || '',
    default_external_backend: map.default_external_backend || ''
  }
}

export async function writeSettings(env, payload) {
  const entries = []
  for (const key of SETTING_KEYS) {
    if (!(key in payload)) continue
    const value = payload[key] === undefined || payload[key] === null ? '' : String(payload[key])
    entries.push([key, value])
  }
  if (!entries.length) return
  const statement = env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, unixepoch())
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = unixepoch()`
  )
  const batch = entries.map(([key, value]) => statement.bind(key, value))
  await env.DB.batch(batch)
}
