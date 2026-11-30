// 通用 URI / Base64 输出：节点内容原样透传，不做任何改名。

import { base64Encode } from '../util.js'

export function generateBase64(nodes) {
  const lines = []
  for (const node of nodes) {
    const uri = (node.raw_uri || '').trim()
    if (uri) lines.push(uri)
  }
  return {
    body: base64Encode(lines.join('\n')),
    contentType: 'text/plain; charset=utf-8'
  }
}
