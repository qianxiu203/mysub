// 内置常用预设：第三方转换后端、远程 .ini 规则、以及自研引擎可直接套用的 Clash / Sing-Box 模板。
// 预设仅作为快捷填充值，所有输入框始终保持可手动编辑。

// 第三方转换后端预设（后端会做 URL 标准化，兼容带或不带尾部 /sub 与 ? 的输入）。
export const EXTERNAL_BACKEND_PRESETS = [
  { label: 'cmliu/sub-web-modify', value: 'https://subapi.cmliussss.net' },
  { label: 'url.v1.mk', value: 'https://url.v1.mk' },
  { label: 'sub.xeton.dev', value: 'https://sub.xeton.dev' },
  { label: 'api.dler.io', value: 'https://api.dler.io' }
]

// 第三方转换模式使用的远程 .ini 规则预设（ACL4SSR 系列）。
export const EXTERNAL_RULE_PRESETS = [
  {
    label: 'ACL4SSR 默认版',
    value: 'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online.ini'
  },
  {
    label: 'ACL4SSR 精简版',
    value: 'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Mini.ini'
  },
  {
    label: 'ACL4SSR 全分组版',
    value: 'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full.ini'
  },
  {
    label: 'ACL4SSR 无测速版',
    value: 'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_NoAuto.ini'
  },
  {
    label: 'ACL4SSR 全分组无测速版',
    value: 'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online_Full_NoAuto.ini'
  }
]

// Clash / Mihomo 轻量规则集骨架：基于 MetaCubeX meta-rules-dat 的 cn.mrs 远程 rule-providers。
export const CLASH_LIGHTWEIGHT_TEMPLATE = `# cf-sub-hub 轻量规则集骨架（MetaCubeX meta-rules-dat cn.mrs）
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

rule-providers:
  cn-domain:
    type: http
    behavior: classical
    format: mrs
    url: https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geosite/cn.mrs
    path: ./ruleset/cn-domain.mrs
    interval: 86400
  cn-ip:
    type: http
    behavior: ipcidr
    format: mrs
    url: https://raw.githubusercontent.com/MetaCubeX/meta-rules-dat/meta/geo/geoip/cn.mrs
    path: ./ruleset/cn-ip.mrs
    interval: 86400

rules:
  - RULE-SET,cn-domain,国内直连
  - RULE-SET,cn-ip,国内直连,no-resolve
  - MATCH,兜底匹配
`

// Sing-Box 1.12+ 轻量规则集骨架：基于 SagerNet sing-geosite / sing-geoip 的 cn.srs 远程 rule_set。
export const SINGBOX_LIGHTWEIGHT_TEMPLATE = `{
  "log": {
    "level": "info",
    "timestamp": true
  },
  "dns": {
    "servers": [
      { "tag": "dns-remote", "type": "https", "server": "1.1.1.1", "detour": "direct" },
      { "tag": "dns-local", "type": "local" }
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
    "rules": [
      { "action": "sniff" },
      { "action": "hijack-dns" },
      { "rule_set": ["geosite-cn"], "outbound": "direct" },
      { "rule_set": ["geoip-cn"], "outbound": "direct" }
    ],
    "rule_set": [
      {
        "type": "remote",
        "tag": "geosite-cn",
        "format": "binary",
        "url": "https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs",
        "download_detour": "direct"
      },
      {
        "type": "remote",
        "tag": "geoip-cn",
        "format": "binary",
        "url": "https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs",
        "download_detour": "direct"
      }
    ],
    "final": "节点选择",
    "default_domain_resolver": { "server": "dns-remote" }
  },
  "experimental": {
    "cache_file": {
      "enabled": true,
      "store_fakeip": false
    }
  }
}
`

// 设置页模板快捷预设。
export const TEMPLATE_PRESETS = [
  { key: 'clash', label: 'Clash 轻量规则集骨架（meta-rules-dat cn.mrs）', value: CLASH_LIGHTWEIGHT_TEMPLATE },
  {
    key: 'singbox',
    label: 'Sing-Box 1.12+ 轻量规则集骨架（sing-geosite/geoip cn.srs）',
    value: SINGBOX_LIGHTWEIGHT_TEMPLATE
  }
]

export function findTemplatePreset(key) {
  return TEMPLATE_PRESETS.find((item) => item.key === key) || null
}
