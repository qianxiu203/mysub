// cf-sub-hub 本地接口端到端校验脚本。
// 用法：先启动 `npm run pages:dev`，再执行 `npm run verify:api`。
// 可用环境变量：CF_SUB_BASE（默认 http://127.0.0.1:8788）、CF_SUB_PASSWORD（默认 local-dev-password）。
const BASE = process.env.CF_SUB_BASE || 'http://127.0.0.1:8788'
const PASSWORD = process.env.CF_SUB_PASSWORD || 'local-dev-password'

let cookie = ''
const results = []

function check(name, condition, detail = '') {
  results.push({ name, pass: !!condition, detail })
  const mark = condition ? 'PASS' : 'FAIL'
  console.log(`${mark} | ${name}${detail ? ` | ${detail}` : ''}`)
}

async function call(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (cookie) headers.Cookie = cookie
  const response = await fetch(`${BASE}${path}`, { ...options, headers })
  const setCookie = response.headers.get('set-cookie')
  if (setCookie && setCookie.startsWith('cfsub_session=')) {
    cookie = setCookie.split(';')[0]
  }
  const contentType = response.headers.get('content-type') || ''
  const raw = await response.text()
  let body = raw
  if (contentType.includes('json')) {
    try {
      body = JSON.parse(raw)
    } catch {
      body = raw
    }
  }
  return { status: response.status, headers: response.headers, body, raw }
}

function decodeBase64Body(response) {
  return Buffer.from(String(response.raw || '').trim(), 'base64').toString('utf8')
}

const vmessJson = JSON.stringify({
  v: '2',
  ps: 'VMess节点',
  add: 'vm.example.com',
  port: '443',
  id: '22222222-2222-2222-2222-222222222222',
  aid: '0',
  net: 'ws',
  path: '/vm',
  host: 'vm.example.com',
  tls: 'tls',
  sni: 'vm.example.com'
})
const vmessUri = `vmess://${Buffer.from(vmessJson).toString('base64')}`

const nodeLines = [
  'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=ws&security=tls&sni=example.com&path=%2Fws#%E9%87%8D%E5%90%8D',
  'trojan://pass123@example2.com:443?sni=example2.com#%E9%87%8D%E5%90%8D',
  'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ@example3.com:8388#SS%E8%8A%82%E7%82%B9',
  vmessUri,
  'hysteria2://passwd@h.example.com:443?sni=h.example.com&insecure=1#HY2%E8%8A%82%E7%82%B9',
  'not-a-valid-uri'
].join('\n')

const base64Batch = Buffer.from(
  ['tuic://uuid-tuic:pass-tuic@tuic.example.com:443?sni=tuic.example.com#TUIC节点'].join('\n'),
  'utf8'
).toString('base64')

async function main() {
  // 1. 伪装页
  const root = await call('/')
  check('伪装页返回 200 且不暴露代理关键词', root.status === 200 && !/vless|vmess|订阅|proxy/i.test(root.body), `status=${root.status}`)

  // 2. 管理路径可访问
  const admin = await call('/admin')
  check('管理路径返回 SPA 页面', admin.status === 200 && /<div id="app">/.test(admin.body), `status=${admin.status}`)

  // 3. 未登录访问后台接口
  const unauthorized = await call('/api/admin/groups')
  check('未登录访问后台接口返回 401', unauthorized.status === 401, `status=${unauthorized.status}`)

  // 4. 错误密码
  const wrong = await call('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password: 'wrong-password' })
  })
  check('错误密码返回 401', wrong.status === 401 && wrong.body.ok === false, `status=${wrong.status}`)

  // 5. 正确密码登录
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password: PASSWORD })
  })
  check('正确密码登录成功并下发 Cookie', login.status === 200 && login.body.ok === true && !!cookie, `status=${login.status}`)

  // 6. 登录状态
  const status = await call('/api/auth/status')
  check('登录状态返回 authenticated=true', status.body?.data?.authenticated === true)

  // 7. 批量导入单节点
  const imported = await call('/api/admin/nodes', {
    method: 'POST',
    body: JSON.stringify({ raw_text: nodeLines })
  })
  check(
    '批量粘贴导入解析出 5 条有效节点并跳过 1 条',
    imported.body?.data?.imported === 5 && imported.body?.data?.skipped === 1,
    JSON.stringify({ imported: imported.body?.data?.imported, skipped: imported.body?.data?.skipped })
  )
  const nodeIds = (imported.body?.data?.nodes || []).map((node) => node.id)

  // 8. Base64 文本导入
  const importedB64 = await call('/api/admin/nodes', {
    method: 'POST',
    body: JSON.stringify({ raw_text: base64Batch })
  })
  check('Base64 文本导入成功', importedB64.body?.data?.imported === 1, `imported=${importedB64.body?.data?.imported}`)
  nodeIds.push(...(importedB64.body?.data?.nodes || []).map((node) => node.id))

  // 9. 创建订阅组
  const created = await call('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: '验收测试组',
      converter_mode: 'builtin',
      cache_ttl: 60,
      items: nodeIds.map((id, index) => ({ item_type: 'node', item_id: id, sort_order: index }))
    })
  })
  const group = created.body?.data
  check('创建订阅组返回 token（≥24 位）', created.status === 200 && !!group?.token && group.token.length >= 24, `token=${group?.token}`)
  check('订阅组统计包含机场与单节点数量', group?.stats?.node_count === nodeIds.length, JSON.stringify(group?.stats))

  // 10. Base64 原样输出
  const b64 = await call(`/sub/${group.token}?target=base64`)
  const raw = decodeBase64Body(b64)
  const rawLines = raw.split('\n').filter(Boolean)
  check('base64 输出可解码且包含全部节点 URI', rawLines.length === nodeIds.length, `lines=${rawLines.length}`)
  check('base64 输出保持原名（重名节点未改名）', (raw.match(/#%E9%87%8D%E5%90%8D/g) || []).length === 2, `重名出现 ${(raw.match(/#%E9%87%8D%E5%90%8D/g) || []).length} 次`)
  check('base64 响应附带汇总流量头', /upload=\d+; download=\d+; total=\d+; expire=\d+/.test(b64.headers.get('subscription-userinfo') || ''), b64.headers.get('subscription-userinfo') || '')
  check('base64 响应附带 Content-Disposition', (b64.headers.get('content-disposition') || '').includes('filename*=UTF-8'), b64.headers.get('content-disposition') || '')

  // 11. Clash 输出与重名兜底
  const clash = await call(`/sub/${group.token}?target=clash`)
  check('clash 输出为 YAML 且含 proxies 段', clash.status === 200 && /proxies:/.test(clash.body) && /proxy-groups:/.test(clash.body))
  check('clash 输出对重名节点追加 " #2"', /name: ['"]?重名 #2['"]?/.test(clash.body), '重名 #2')
  check('clash 输出含 VLESS / Trojan / SS / VMess / Hysteria2 节点', ['vless', 'trojan', 'ss', 'vmess', 'hysteria2'].every((p) => clash.body.includes(`type: ${p}`)))
  check('clash 输出保留 Trojan 密码', /password: pass123/.test(clash.body), 'trojan password')

  // 12. Sing-Box 输出
  const singbox = await call(`/sub/${group.token}?target=singbox`)
  let sbJson = null
  try {
    sbJson = JSON.parse(singbox.raw)
  } catch {}
  check('singbox 输出为合法 JSON', !!sbJson, `status=${singbox.status}`)
  check('singbox 输出无 block/dns 出站', !!sbJson && !JSON.stringify(sbJson.outbounds || []).includes('"type":"block"') && !JSON.stringify(sbJson.outbounds || []).includes('"type":"dns"'))
  check('singbox 规则未使用废弃的 geosite/geoip 字段', !!sbJson && !JSON.stringify(sbJson.route?.rules || []).includes('"geosite"') && !JSON.stringify(sbJson.route?.rules || []).includes('"geoip"'))
  check('singbox 使用远程 rule_set', !!sbJson && Array.isArray(sbJson.route?.rule_set) && sbJson.route.rule_set.length > 0)
  check('singbox 对重名节点追加 " #2"', !!sbJson && JSON.stringify(sbJson.outbounds || []).includes('重名 #2'))
  check('singbox 保留 Trojan 密码', !!sbJson && JSON.stringify(sbJson.outbounds || []).includes('"password":"pass123"'))

  // 13. Surge / Loon 输出
  const surge = await call(`/sub/${group.token}?target=surge`)
  check('surge 输出含 [Proxy] 与节点行', surge.status === 200 && /\[Proxy\]/.test(surge.body) && /重名/.test(surge.body))
  const loon = await call(`/sub/${group.token}?target=loon`)
  check('loon 输出含 [Proxy] 与节点行', loon.status === 200 && /\[Proxy\]/.test(loon.body) && /重名/.test(loon.body))

  // 14. UA 自动识别
  const uaClash = await call(`/sub/${group.token}`, { headers: { 'User-Agent': 'clash-verge/v2.0.0' } })
  check('User-Agent 含 clash 时自动输出 clash', /proxies:/.test(uaClash.body))
  const uaSing = await call(`/sub/${group.token}`, { headers: { 'User-Agent': 'SFA/1.0 SFI/1.0' } })
  check('User-Agent 含 sfa 时自动输出 singbox', /"outbounds"/.test(uaSing.raw))
  const uaDefault = await call(`/sub/${group.token}`, { headers: { 'User-Agent': 'v2rayN/6.0' } })
  check('User-Agent 为 v2rayN 时自动输出 base64', /^[A-Za-z0-9+/=]+$/.test(uaDefault.raw.trim()))

  // 15. raw=1 强制内置 base64
  const rawMode = await call(`/sub/${group.token}?target=clash&raw=1`)
  check('raw=1 时强制输出内置 base64', /^[A-Za-z0-9+/=]+$/.test(rawMode.raw.trim()))

  // 16. 停用订阅组
  await call(`/api/admin/groups/${group.id}`, { method: 'PUT', body: JSON.stringify({ enabled: false }) })
  const disabled = await call(`/sub/${group.token}`)
  check('订阅组停用后 /sub 返回 404', disabled.status === 404, `status=${disabled.status}`)
  await call(`/api/admin/groups/${group.id}`, { method: 'PUT', body: JSON.stringify({ enabled: true }) })

  // 17. 重置 Token
  const reset = await call(`/api/admin/groups/${group.id}/reset-token`, { method: 'POST' })
  const oldTokenHit = await call(`/sub/${group.token}`)
  const newTokenHit = await call(`/sub/${reset.body?.data?.token}`)
  check('重置 Token 后旧链接失效', oldTokenHit.status === 404, `old=${oldTokenHit.status}`)
  check('重置 Token 后新链接可用', newTokenHit.status === 200, `new=${newTokenHit.status}`)

  // 18. 防 1101：加入不可达机场源
  const badSub = await call('/api/admin/subs', {
    method: 'POST',
    body: JSON.stringify({ name: '不可达机场', url: 'https://10.255.255.1/sub', user_agent: 'clash-verge/v2.0.0' })
  })
  check('不可达机场源创建成功（记录错误但不阻断）', badSub.status === 200, `status=${badSub.status}`)
  const badSubId = badSub.body?.data?.subscription?.id
  await call(`/api/admin/groups/${group.id}`, {
    method: 'PUT',
    body: JSON.stringify({ items: [...(group.items || []).map((i) => ({ item_type: i.item_type, item_id: i.item_id })), { item_type: 'sub', item_id: badSubId }] })
  })
  const started = Date.now()
  const tolerant = await call(`/sub/${reset.body?.data?.token}`)
  const elapsed = Date.now() - started
  const tolerantText = tolerant.headers.get('content-type')?.includes('json')
    ? tolerant.raw
    : decodeBase64Body(tolerant)
  check('混入不可达机场后仍正常返回其余节点', tolerant.status === 200 && /%E9%87%8D%E5%90%8D|重名/.test(tolerantText), `status=${tolerant.status} elapsed=${elapsed}ms`)
  check('不可达机场未拖垮整体响应时间', elapsed < 8000, `${elapsed}ms`)
  const badSubRow = await call('/api/admin/subs')
  const badRow = (badSubRow.body?.data || []).find((s) => s.id === badSubId)
  check('不可达机场的 last_error 已记录', !!badRow?.last_error, badRow?.last_error || '')

  // 19. 设置读写
  const settings = await call('/api/admin/settings')
  check('读取设置返回内置默认模板', settings.status === 200 && !!settings.body?.data?.defaults?.clash_template)
  const saved = await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ clash_template: 'proxies:\n{{PROXIES}}\n', singbox_template: '', default_external_backend: '' })
  })
  check('保存设置成功', saved.status === 200 && saved.body?.data?.clash_template.includes('{{PROXIES}}'))
  const clashCustom = await call(`/sub/${reset.body?.data?.token}?target=clash`)
  check('自定义 Clash 模板生效', /proxies:/.test(clashCustom.body) && /proxy-groups/.test(clashCustom.body))
  await call('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ clash_template: '' }) })

  // 20. 转换器测活
  const checkBackend = await call('/api/admin/converter/check', {
    method: 'POST',
    body: JSON.stringify({ backend_url: 'https://127.0.0.1:9' })
  })
  check('测活对不可达后端返回 reachable=false', checkBackend.status === 200 && checkBackend.body?.data?.reachable === false, JSON.stringify(checkBackend.body?.data))

  // 21. 删除机场源时清理组内引用
  await call(`/api/admin/subs/${badSubId}`, { method: 'DELETE' })
  const afterDelete = await call('/api/admin/groups')
  const groupAfter = (afterDelete.body?.data || []).find((g) => g.id === group.id)
  check('删除机场源后组内引用被清理', !(groupAfter?.items || []).some((i) => i.item_type === 'sub' && i.item_id === badSubId))

  // 22. 删除订阅组
  const deleted = await call(`/api/admin/groups/${group.id}`, { method: 'DELETE' })
  check('删除订阅组成功', deleted.status === 200)
  const groupList = await call('/api/admin/groups')
  check('删除后列表不再包含该组', !(groupList.body?.data || []).some((g) => g.id === group.id))

  // 23. 退出登录
  const logout = await call('/api/auth/logout', { method: 'POST' })
  const afterLogout = await call('/api/admin/groups')
  check('退出登录后后台接口恢复 401', logout.status === 200 && afterLogout.status === 401, `status=${afterLogout.status}`)

  const failed = results.filter((r) => !r.pass)
  console.log(`\n=== ${results.length - failed.length}/${results.length} 项通过 ===`)
  if (failed.length) {
    console.log('失败项：')
    failed.forEach((f) => console.log(` - ${f.name} ${f.detail}`))
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error('脚本异常：', error)
  process.exitCode = 1
})
