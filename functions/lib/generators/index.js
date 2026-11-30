// 生成器路由：目标客户端识别、重名安全兜底与分发。

import { generateBase64 } from './base64.js'
import { generateClash } from './clash.js'
import { generateQuanx } from './quanx.js'
import { generateSingbox } from './singbox.js'
import { generateLoon, generateSurge } from './surge_loon.js'

export const TARGETS = ['auto', 'clash', 'singbox', 'base64', 'surge', 'loon', 'quanx']
export const STRUCTURED_TARGETS = ['clash', 'singbox', 'surge', 'loon', 'quanx']

export function detectTarget(userAgent, requested) {
  const wanted = String(requested || '').toLowerCase()
  if (wanted && wanted !== 'auto' && TARGETS.includes(wanted)) return wanted

  const ua = String(userAgent || '').toLowerCase()
  if (ua.includes('clash') || ua.includes('mihomo') || ua.includes('stash')) return 'clash'
  if (
    ua.includes('sing-box') ||
    ua.includes('singbox') ||
    ua.includes('sfa') ||
    ua.includes('sfi') ||
    ua.includes('sfm') ||
    ua.includes('hiddify')
  ) {
    return 'singbox'
  }
  if (ua.includes('quantumult') || ua.includes('quanx')) return 'quanx'
  if (ua.includes('surge')) return 'surge'
  if (ua.includes('loon')) return 'loon'
  return 'base64'
}

// 结构化输出时的重名安全兜底：第二个同名节点追加 " #2"，第三个追加 " #3"。
export function assignSafeNames(names) {
  const used = new Set()
  const counters = new Map()
  return names.map((rawName) => {
    const name = String(rawName || '').trim() || 'unnamed'
    if (!used.has(name)) {
      used.add(name)
      counters.set(name, 1)
      return name
    }
    let index = (counters.get(name) || 1) + 1
    let candidate = `${name} #${index}`
    while (used.has(candidate)) {
      index += 1
      candidate = `${name} #${index}`
    }
    counters.set(name, index)
    used.add(candidate)
    return candidate
  })
}

export function withSafeNames(nodes) {
  const names = assignSafeNames(nodes.map((node) => node.name))
  return nodes.map((node, index) => ({ ...node, name: names[index] }))
}

export async function generate(target, nodes, options = {}) {
  switch (target) {
    case 'clash':
      return generateClash(nodes, options)
    case 'singbox':
      return generateSingbox(nodes, options)
    case 'quanx':
      return generateQuanx(nodes, options)
    case 'surge':
      return generateSurge(nodes, options)
    case 'loon':
      return generateLoon(nodes, options)
    default:
      return generateBase64(nodes)
  }
}

export {
  generateBase64,
  generateClash,
  generateQuanx,
  generateSingbox,
  generateLoon,
  generateSurge
}
