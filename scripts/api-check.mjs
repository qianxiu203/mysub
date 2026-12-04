// cf-sub-hub 本地接口端到端校验脚本。
// 用法：先启动 `npm run pages:dev`，再执行 `npm run verify:api`。
// 可用环境变量：CF_SUB_BASE（默认 http://127.0.0.1:8788）、CF_SUB_PASSWORD（默认 local-dev-password）。
import { onRequest as middlewareOnRequest, resolveRedirectUrl } from '../functions/_middleware.js'
import http from 'node:http'
import { nodeToQuanxLine } from '../functions/lib/generators/quanx.js'
import { sanitizeOutbound } from '../functions/lib/sanitizer.js'
import {
  buildNoticeMessage,
  dispatchSubscriptionNotice,
  escapeHtml,
  formatBeijingTime,
  maskToken,
  resolveTelegramConfig,
  sendTelegramMessage,
  shouldNotifySubscription
} from '../functions/lib/telegram.js'
import { normalizeExternalBackend } from '../functions/lib/util.js'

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

// 构造不带 D1 绑定的中间件上下文：命中 302 分支时若尝试查询数据库会立刻抛错。
function mockContext(pathname, env) {
  return {
    request: new Request(`https://example.com${pathname}`),
    env,
    params: {},
    next: async () => new Response('NEXT', { status: 299 })
  }
}

// 纯函数级验收：中间件重定向、Telegram 格式化、圈 X 生成器与 Sing-Box 清洗。
async function runUnitChecks() {
  // --- 任务 1：REDIRECT_URL 302 ---
  const redirectEnv = {
    ADMIN_PATH: '/admin',
    REDIRECT_URL: 'https://example.org/landing',
    ASSETS: { fetch: async () => new Response('<div id="app"></div>', { status: 200 }) }
  }
  const redirectResponse = await middlewareOnRequest(mockContext('/random-scan-path', redirectEnv))
  check('REDIRECT_URL 配置后未匹配路径返回 302', redirectResponse.status === 302, `status=${redirectResponse.status}`)
  check(
    '302 响应带 Location 头且指向配置地址',
    redirectResponse.headers.get('location') === 'https://example.org/landing',
    redirectResponse.headers.get('location') || ''
  )

  const adminResponse = await middlewareOnRequest(mockContext('/admin', redirectEnv))
  check('REDIRECT_URL 不影响 /admin 路径', adminResponse.status === 200, `status=${adminResponse.status}`)
  const subResponse = await middlewareOnRequest(mockContext('/sub/abc123', redirectEnv))
  check('REDIRECT_URL 不影响 /sub/:token 路径', subResponse.status === 299, `status=${subResponse.status}`)
  const apiResponse = await middlewareOnRequest(mockContext('/api/admin/settings', redirectEnv))
  check('REDIRECT_URL 不影响 /api/* 路径', apiResponse.status === 299, `status=${apiResponse.status}`)
  const assetResponse = await middlewareOnRequest(mockContext('/assets/index.js', redirectEnv))
  check('REDIRECT_URL 不影响 /assets/* 静态资源', assetResponse.status === 299, `status=${assetResponse.status}`)
  check(
    '非法 REDIRECT_URL 视为未配置',
    resolveRedirectUrl({ REDIRECT_URL: 'javascript:alert(1)' }) === '' &&
      resolveRedirectUrl({ REDIRECT_URL: 'ftp://example.com' }) === '' &&
      resolveRedirectUrl({}) === ''
  )

  // --- 未授权路径：302 跳转或内置伪装页，全程不抓取远程页面 ---
  const plainEnv = {
    ADMIN_PATH: '/admin',
    ASSETS: { fetch: async () => new Response('<div id="app"></div>', { status: 200 }) }
  }
  const originalFetch = globalThis.fetch
  let remoteFetchCount = 0
  globalThis.fetch = async () => {
    remoteFetchCount += 1
    throw new Error('未授权路径不应发起远程请求')
  }
  const decoyResponse = await middlewareOnRequest(mockContext('/random-scan-path', plainEnv))
  const decoyBody = await decoyResponse.text()
  const legacyDecoyResponse = await middlewareOnRequest(
    mockContext('/legacy-scan-path', { ...plainEnv, DECOY_HTML_URL: 'https://example.com/decoy' })
  )
  const legacyDecoyBody = await legacyDecoyResponse.text()
  globalThis.fetch = originalFetch

  check(
    '未配置跳转地址时未授权路径返回内置伪装页',
    decoyResponse.status === 200 && /Nothing here yet/.test(decoyBody),
    `status=${decoyResponse.status}`
  )
  check(
    '内置伪装页不含代理/订阅关键词',
    !/vless|vmess|订阅|节点|机场|proxy/i.test(decoyBody),
    decoyBody.slice(0, 40).replace(/\n/g, ' ')
  )
  check(
    '未授权路径不抓取远程页面 HTML',
    remoteFetchCount === 0,
    `fetches=${remoteFetchCount}`
  )
  check(
    '旧版 DECOY_HTML_URL 不再触发远程抓取',
    legacyDecoyResponse.status === 200 && /Nothing here yet/.test(legacyDecoyBody),
    `status=${legacyDecoyResponse.status}`
  )

  // --- 任务 2：Telegram 播报模块 ---
  // 实体串用拼接构造，避免编辑器把 & / < / > 直接解码成原字符。
  const amp = '&' + 'amp;'
  const lt = '&' + 'lt;'
  const gt = '&' + 'gt;'
  const escaped = escapeHtml('a & b < c > d')
  check(
    'HTML 转义覆盖 & < > 三个字符',
    escaped === `a ${amp} b ${lt} c ${gt} d`,
    escaped
  )
  check('Token 脱敏保留前 4 位与后 4 位', maskToken('abcdefghijklmn') === 'abcd****klmn', maskToken('abcdefghijklmn'))
  check('极短 Token 保留前 2 位', maskToken('abc') === 'ab****', maskToken('abc'))
  const beijing = formatBeijingTime(new Date('2026-12-01T00:00:00.000Z'))
  check('北京时间格式为 YYYY-MM-DD HH:mm:ss', beijing === '2026-12-01 08:00:00', beijing)

  const notice = buildNoticeMessage({
    groupName: '示例组',
    token: 'abcdefghijklmn',
    status: 'success',
    nodeCount: 48,
    cacheState: '缓存命中',
    outputFormat: 'singbox',
    formatSource: '自动识别',
    userAgent: 'Mozilla/5.0 <script> & "x"',
    ip: '1.2.3.4',
    geo: '上海 / 上海 / CN',
    carrier: 'AS13335 Cloudflare'
  })
  const requiredFields = ['订阅组', 'Token', '状态', '节点', '格式', 'User-Agent', '来源 IP', '归属地', '运营商', '时间']
  check(
    '播报消息包含全部要求字段',
    requiredFields.every((label) => notice.includes(label)),
    requiredFields.filter((label) => !notice.includes(label)).join(',')
  )
  check('播报消息含节点数与缓存状态', notice.includes('48 个节点｜缓存命中'), '')
  check('播报消息含输出格式与来源', notice.includes('singbox｜自动识别'), '')
  check(
    '播报消息对 User-Agent 做 HTML 转义',
    !notice.includes('<script>') && notice.includes(`${lt}script${gt}`) && notice.includes(amp),
    ''
  )
  check('播报消息使用 Telegram HTML 粗体标签', notice.includes('<b>订阅组</b>'), '')

  check('raw=1 时跳过播报', shouldNotifySubscription({ rawMode: true }) === false)
  check('普通请求保持播报', shouldNotifySubscription({ rawMode: false }) === true)

  const envConfig = resolveTelegramConfig({ tg_enabled: '1' }, { TG_BOT_TOKEN: 'env-token', TG_CHAT_ID: 'env-chat' })
  check(
    'settings 留空时回退读取环境变量',
    envConfig.botToken === 'env-token' && envConfig.chatId === 'env-chat',
    JSON.stringify(envConfig)
  )
  const settingConfig = resolveTelegramConfig(
    { tg_enabled: '1', tg_bot_token: 'db-token', tg_chat_id: 'db-chat' },
    { TG_BOT_TOKEN: 'env-token', TG_CHAT_ID: 'env-chat' }
  )
  check(
    'settings 已填写时优先使用数据库配置',
    settingConfig.botToken === 'db-token' && settingConfig.chatId === 'db-chat',
    JSON.stringify(settingConfig)
  )
  check('tg_notify_invalid 默认开启', resolveTelegramConfig({}, {}).notifyInvalid === true)

  const emptySend = await sendTelegramMessage({})
  check('Telegram 发送缺少凭据时返回中文失败原因', emptySend.ok === false && /未配置/.test(emptySend.error), emptySend.error)
  const skipped = await dispatchSubscriptionNotice({}, { tg_enabled: '1' }, {})
  check('播报入口缺少凭据时安全跳过且不抛异常', skipped.ok === false && skipped.skipped === true, JSON.stringify(skipped))

  // --- 任务 3：Quantumult X 生成器 ---
  const quanxVless = nodeToQuanxLine({
    protocol: 'vless',
    name: '圈X节点',
    server: 'vless.example.com',
    port: 443,
    auth: { uuid: '11111111-1111-1111-1111-111111111111', flow: 'xtls-rprx-vision' },
    tls: { enabled: true, sni: 'vless.example.com', reality: { enabled: true, publicKey: 'PUBKEY', shortId: '0123' } },
    transport: { type: 'tcp' }
  })
  check(
    '圈 X 输出 VLESS Reality 字段',
    /vless=vless\.example\.com:443/.test(quanxVless || '') &&
      /reality-base64-pubkey=PUBKEY/.test(quanxVless || '') &&
      /reality-hex-shortid=0123/.test(quanxVless || ''),
    quanxVless || ''
  )
  check('圈 X 裸 TCP 传输保留 vless-flow', /vless-flow=xtls-rprx-vision/.test(quanxVless || ''), quanxVless || '')
  const quanxWs = nodeToQuanxLine({
    protocol: 'vless',
    name: 'ws节点',
    server: 'ws.example.com',
    port: 443,
    auth: { uuid: 'u', flow: 'xtls-rprx-vision' },
    tls: { enabled: true, sni: 'ws.example.com' },
    transport: { type: 'ws', host: 'ws.example.com', path: '/ws' }
  })
  check('圈 X ws 传输不输出 vless-flow', !/vless-flow/.test(quanxWs || ''), quanxWs || '')
  check(
    '圈 X 静默跳过 hysteria2 / tuic',
    nodeToQuanxLine({ protocol: 'hysteria2', name: 'hy2', server: 'a.com', port: 443 }) === null &&
      nodeToQuanxLine({ protocol: 'tuic', name: 'tuic', server: 'a.com', port: 443 }) === null
  )

  // --- 任务 4：Sing-Box 严格清洗 ---
  const dirtyVless = sanitizeOutbound({
    type: 'vless',
    tag: '节点A',
    server: 'a.example.com',
    server_port: '443',
    uuid: 'u',
    flow: 'xtls-rprx-vision',
    network: 'ws',
    'client-fingerprint': 'chrome',
    'skip-cert-verify': true,
    servername: 'a.example.com',
    'ws-opts': { path: '/x' },
    'reality-opts': { 'public-key': 'k' },
    transport: { type: 'ws', path: '/x', headers: { Host: 'a.example.com' }, 'idle-timeout': '' },
    tls: {
      enabled: true,
      server_name: 'a.example.com',
      fingerprint: 'chrome',
      'skip-cert-verify': true,
      reality: { enabled: true, public_key: 'k', short_id: '01', 'public-key': 'x' }
    }
  })
  check(
    '清洗剔除 Clash 残留与未知字段',
    !!dirtyVless &&
      !('client-fingerprint' in dirtyVless) &&
      !('skip-cert-verify' in dirtyVless) &&
      !('servername' in dirtyVless) &&
      !('ws-opts' in dirtyVless) &&
      !('reality-opts' in dirtyVless),
    JSON.stringify(dirtyVless)
  )
  check('清洗把 server_port 强转为合法整数', !!dirtyVless && dirtyVless.server_port === 443, String(dirtyVless?.server_port))
  check('VLESS 非裸 TCP 传输删除 flow', !!dirtyVless && !('flow' in dirtyVless), '')
  check(
    '嵌套 tls 子对象按白名单裁剪',
    !!dirtyVless &&
      !!dirtyVless.tls &&
      !('fingerprint' in dirtyVless.tls) &&
      !!dirtyVless.tls.reality &&
      !('public-key' in dirtyVless.tls.reality),
    JSON.stringify(dirtyVless?.tls)
  )
  check(
    '非法端口节点被跳过',
    sanitizeOutbound({ type: 'trojan', tag: 'x', server: 'a.com', server_port: 70000, password: 'p' }) === null
  )
  const hy2 = sanitizeOutbound({
    type: 'hysteria2',
    tag: 'hy2',
    server: 'a.com',
    server_port: 443,
    password: 'p',
    up_mbps: '100 Mbps',
    down_mbps: '50',
    server_ports: ['443:8443'],
    up: 'x'
  })
  check('Hysteria2 存在 server_ports 时删除 server_port', !!hy2 && !('server_port' in hy2), JSON.stringify(hy2))
  check('Hysteria2 上下行速率提取纯整数', !!hy2 && hy2.up_mbps === 100 && hy2.down_mbps === 50, JSON.stringify(hy2))
  const tuic = sanitizeOutbound({
    type: 'tuic',
    tag: 'tuic',
    server: 'a.com',
    server_port: 443,
    uuid: 'u',
    password: 'p',
    udp_over_stream: true,
    udp_relay_mode: 'native'
  })
  check(
    'TUIC 开启 udp_over_stream 后删除 udp_relay_mode',
    !!tuic && !('udp_relay_mode' in tuic) && tuic.udp_over_stream === true,
    JSON.stringify(tuic)
  )

  // --- 任务 4：第三方后端地址标准化 ---
  check(
    '第三方后端地址标准化兼容尾部 /sub 与 ?',
    normalizeExternalBackend('https://subapi.cmliussss.net/sub?') === 'https://subapi.cmliussss.net',
    normalizeExternalBackend('https://subapi.cmliussss.net/sub?')
  )
  check(
    '第三方后端地址标准化兼容尾部斜杠',
    normalizeExternalBackend('https://url.v1.mk/') === 'https://url.v1.mk',
    normalizeExternalBackend('https://url.v1.mk/')
  )
}

async function main() {
  await runUnitChecks()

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

  // 23. 重建订阅组用于后续新功能验收
  const rebuilt = await call('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: '新功能验收组',
      converter_mode: 'builtin',
      cache_ttl: 60,
      items: nodeIds.map((id, index) => ({ item_type: 'node', item_id: id, sort_order: index }))
    })
  })
  const featureToken = rebuilt.body?.data?.token
  const featureGroupId = rebuilt.body?.data?.id
  check('重建订阅组用于新功能验收', rebuilt.status === 200 && !!featureToken, `status=${rebuilt.status}`)

  // 24. Quantumult X 输出与 UA 自动识别
  const quanx = await call(`/sub/${featureToken}?target=quanx`)
  check('quanx 输出含 [server_remote] 段', quanx.status === 200 && quanx.body.includes('[server_remote]'), `status=${quanx.status}`)
  check(
    'quanx 输出含 shadowsocks / vmess / trojan / vless 节点',
    ['shadowsocks=', 'vmess=', 'trojan=', 'vless='].every((token) => quanx.body.includes(token)),
    quanx.body.split('\n').slice(0, 4).join(' / ')
  )
  check(
    'quanx 静默跳过 hysteria2 / tuic 等不支持协议',
    !quanx.body.includes('hysteria2=') && !quanx.body.includes('tuic='),
    ''
  )
  check('quanx 输出保留节点原名', quanx.body.includes('tag=重名'), '')
  const uaQuanx = await call(`/sub/${featureToken}`, {
    headers: { 'User-Agent': 'Quantumult%20X/1.0.30 (iPhone; iOS 17.0)' }
  })
  check(
    'User-Agent 含 quantumult 时自动输出 quanx',
    uaQuanx.status === 200 && uaQuanx.body.includes('[server_remote]'),
    uaQuanx.body.slice(0, 30).replace(/\n/g, ' ')
  )

  // 25. 远程模板拉取失败回退内置默认模板
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({
      clash_template: 'https://127.0.0.1:9/template.yaml',
      singbox_template: 'https://127.0.0.1:9/template.json'
    })
  })
  const fallbackClash = await call(`/sub/${featureToken}?target=clash`)
  check(
    '远程模板不可达时 Clash 回退内置默认模板',
    fallbackClash.status === 200 && /proxies:/.test(fallbackClash.body) && /proxy-groups:/.test(fallbackClash.body),
    `status=${fallbackClash.status}`
  )
  const fallbackSingbox = await call(`/sub/${featureToken}?target=singbox`)
  let fallbackJson = null
  try {
    fallbackJson = JSON.parse(fallbackSingbox.raw)
  } catch {}
  check(
    '远程模板不可达时 Sing-Box 回退内置默认模板',
    fallbackSingbox.status === 200 && !!fallbackJson && Array.isArray(fallbackJson.outbounds),
    `status=${fallbackSingbox.status}`
  )

  // 26. Clash 第三方模板注入
  const includeAllTemplate = [
    'proxies: []',
    'proxy-groups:',
    '  - name: 全节点',
    '    type: select',
    '    include-all: true',
    'rules: []'
  ].join('\n')
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ clash_template: includeAllTemplate })
  })
  const includeAllOut = await call(`/sub/${featureToken}?target=clash`)
  check('Clash include-all 分组被完整保留', /include-all: true/.test(includeAllOut.body), '')
  check(
    'Clash 模板节点仍写入顶层 proxies',
    /type: vless/.test(includeAllOut.body) && /type: trojan/.test(includeAllOut.body),
    ''
  )

  const placeholderTemplate = [
    'proxies: []',
    'proxy-groups:',
    '  - name: 全部节点',
    '    type: select',
    '    proxies:',
    '      - __ALL_NODES__',
    'rules: []'
  ].join('\n')
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ clash_template: placeholderTemplate })
  })
  const placeholderOut = await call(`/sub/${featureToken}?target=clash`)
  check(
    'Clash __ALL_NODES__ 占位符展开为全部节点名',
    !placeholderOut.body.includes('__ALL_NODES__') && /重名/.test(placeholderOut.body),
    ''
  )

  // include-all 分组与占位符分组共存：include-all 原样保留，其余分组照常展开
  const mixedTemplate = [
    'proxies: []',
    'proxy-groups:',
    '  - name: 全节点',
    '    type: select',
    '    include-all: true',
    '  - name: 手动节点',
    '    type: select',
    '    proxies:',
    '      - __ALL_NODES__',
    'rules: []'
  ].join('\n')
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ clash_template: mixedTemplate })
  })
  const mixedOut = await call(`/sub/${featureToken}?target=clash`)
  check(
    'Clash include-all 分组与占位符共存时各自生效',
    /include-all: true/.test(mixedOut.body) &&
      !mixedOut.body.includes('__ALL_NODES__') &&
      /重名/.test(mixedOut.body),
    ''
  )

  // 27. Sing-Box 第三方模板注入
  const singboxPlaceholder = JSON.stringify({
    outbounds: [
      { type: 'selector', tag: '节点选择', outbounds: ['__ALL_NODES__', 'direct'] },
      { type: 'direct', tag: 'direct' }
    ],
    route: { rules: [{ action: 'sniff' }], final: '节点选择' }
  })
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ singbox_template: singboxPlaceholder })
  })
  const sbPlaceholderOut = await call(`/sub/${featureToken}?target=singbox`)
  let sbPlaceholderJson = null
  try {
    sbPlaceholderJson = JSON.parse(sbPlaceholderOut.raw)
  } catch {}
  const sbSelector = (sbPlaceholderJson?.outbounds || []).find((outbound) => outbound.tag === '节点选择')
  check(
    'Sing-Box __ALL_NODES__ 占位符原地展开',
    !!sbSelector && !sbSelector.outbounds.includes('__ALL_NODES__') && sbSelector.outbounds.includes('重名'),
    JSON.stringify(sbSelector?.outbounds)
  )
  check(
    'Sing-Box 聚合节点追加到 outbounds',
    (sbPlaceholderJson?.outbounds || []).some((outbound) => outbound.type === 'vless'),
    ''
  )
  check(
    'Sing-Box 出站经过白名单清洗',
    (sbPlaceholderJson?.outbounds || []).every(
      (outbound) => !('client-fingerprint' in outbound) && !('skip-cert-verify' in outbound)
    ),
    ''
  )
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ clash_template: '', singbox_template: '' })
  })

  // 28. 第三方后端地址标准化
  const backendGroup = await call('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: '第三方模式组',
      converter_mode: 'external',
      external_backend: 'https://subapi.cmliussss.net/sub?',
      cache_ttl: 60,
      items: []
    })
  })
  check(
    '第三方后端地址保存时完成标准化',
    backendGroup.body?.data?.external_backend === 'https://subapi.cmliussss.net',
    backendGroup.body?.data?.external_backend || ''
  )
  await call(`/api/admin/groups/${backendGroup.body?.data?.id}`, { method: 'DELETE' })

  // 28b. 外部转换模式下 target=quanx 映射到后端 quanx 参数
  const externalHits = []
  const fakeBackend = http.createServer((req, res) => {
    externalHits.push(req.url || '')
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('proxies: []\n')
  })
  await new Promise((resolve) => fakeBackend.listen(0, '127.0.0.1', resolve))
  const fakePort = fakeBackend.address().port
  const quanxGroup = await call('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: '圈X第三方模式组',
      converter_mode: 'external',
      external_backend: `http://127.0.0.1:${fakePort}`,
      cache_ttl: 60,
      items: []
    })
  })
  const quanxGroupToken = quanxGroup.body?.data?.token
  const quanxExternal = await call(`/sub/${quanxGroupToken}?target=quanx`)
  const externalQuery = externalHits[externalHits.length - 1] || ''
  check(
    '外部转换模式把 target=quanx 透传给第三方后端',
    quanxExternal.status === 200 && /[?&]target=quanx(&|$)/.test(externalQuery),
    externalQuery
  )
  check(
    '外部转换回调使用 raw=1 内部订阅地址',
    decodeURIComponent(externalQuery).includes('target=base64&raw=1'),
    externalQuery
  )
  await call(`/api/admin/groups/${quanxGroup.body?.data?.id}`, { method: 'DELETE' })
  await new Promise((resolve) => fakeBackend.close(resolve))

  // 28c. 上游对主 UA 返回错误时自动换 UA 兜底
  const fallbackNodeUri =
    'vless://33333333-3333-3333-3333-333333333333@fallback.example.com:443?type=ws&security=tls&sni=fallback.example.com#兜底节点'
  const upstreamHits = []
  const stubUpstream = http.createServer((req, res) => {
    const ua = String(req.headers['user-agent'] || '')
    upstreamHits.push(ua)
    if (req.url === '/always-bad') {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'SubConverter请求失败', responseBody: 'No nodes were found!' }))
      return
    }
    if (ua.includes('clash')) {
      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'SubConverter请求失败', responseBody: 'No nodes were found!' }))
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(Buffer.from(fallbackNodeUri, 'utf8').toString('base64'))
  })
  await new Promise((resolve) => stubUpstream.listen(0, '127.0.0.1', resolve))
  const stubPort = stubUpstream.address().port

  const fallbackSub = await call('/api/admin/subs', {
    method: 'POST',
    body: JSON.stringify({
      name: 'UA兜底机场',
      url: `http://127.0.0.1:${stubPort}/sub`,
      user_agent: 'clash-verge/v2.0.0'
    })
  })
  const fallbackSubData = fallbackSub.body?.data || {}
  const fallbackSubId = fallbackSubData?.subscription?.id
  check(
    '上游对主 UA 返回 400 时自动换 UA 拉取成功',
    fallbackSub.status === 200 && fallbackSubData?.subscription?.node_count === 1,
    `status=${fallbackSub.status} nodes=${fallbackSubData?.subscription?.node_count}`
  )
  check(
    '自动切换后的 UA 已写回机场源配置',
    fallbackSubData?.subscription?.user_agent === 'v2rayN/6.45',
    fallbackSubData?.subscription?.user_agent || ''
  )
  check(
    '新增响应中给出自动切换提示',
    /自动改用/.test(fallbackSubData?.notice || ''),
    fallbackSubData?.notice || ''
  )
  check(
    '兜底请求确实换用了另一个 User-Agent',
    upstreamHits.length >= 2 && upstreamHits[0].includes('clash') && upstreamHits[1].includes('v2rayN'),
    upstreamHits.join(' -> ')
  )

  const brokenSub = await call('/api/admin/subs', {
    method: 'POST',
    body: JSON.stringify({
      name: 'UA兜底失败机场',
      url: `http://127.0.0.1:${stubPort}/always-bad`,
      user_agent: 'clash-verge/v2.0.0'
    })
  })
  const brokenWarning = brokenSub.body?.data?.warning || ''
  check(
    '两种 UA 都失败时错误信息带上游原文',
    /上游原文/.test(brokenWarning) && /No nodes were found!/.test(brokenWarning),
    brokenWarning.slice(0, 120)
  )
  check(
    '两种 UA 都失败时错误信息列出两次尝试',
    /第 1 次/.test(brokenWarning) && /第 2 次/.test(brokenWarning),
    brokenWarning.slice(0, 120)
  )

  await call(`/api/admin/subs/${fallbackSubId}`, { method: 'DELETE' })
  await call(`/api/admin/subs/${brokenSub.body?.data?.subscription?.id}`, { method: 'DELETE' })
  await new Promise((resolve) => stubUpstream.close(resolve))

  // 29. Telegram 配置读写与测试通知接口
  await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({
      tg_enabled: true,
      tg_bot_token: '123456:AAE-invalid-token',
      tg_chat_id: '-1001234567890',
      tg_notify_invalid: true
    })
  })
  const tgSettings = await call('/api/admin/settings')
  check(
    'Telegram 配置写入 settings 键值表并可回读',
    tgSettings.body?.data?.tg_enabled === '1' &&
      tgSettings.body?.data?.tg_bot_token === '123456:AAE-invalid-token' &&
      tgSettings.body?.data?.tg_chat_id === '-1001234567890' &&
      tgSettings.body?.data?.tg_notify_invalid === '1',
    JSON.stringify({
      enabled: tgSettings.body?.data?.tg_enabled,
      notify: tgSettings.body?.data?.tg_notify_invalid
    })
  )
  const tgTest = await call('/api/admin/settings/tg-test', { method: 'POST', body: '{}' })
  check(
    'Telegram 测试接口返回中文结果',
    tgTest.status === 200 || /[一-龥]/.test(String(tgTest.body?.error || '')),
    `status=${tgTest.status} ${tgTest.body?.error || tgTest.body?.data?.message || ''}`
  )
  const tgDisabled = await call('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ tg_enabled: false, tg_bot_token: '', tg_chat_id: '' })
  })
  check('Telegram 播报开关可以关闭', tgDisabled.status === 200 && tgDisabled.body?.data?.tg_enabled === '0', '')

  await call(`/api/admin/groups/${featureGroupId}`, { method: 'DELETE' })

  // 31. 批量删除机场源与单节点
  const batchStub = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(Buffer.from(fallbackNodeUri, 'utf8').toString('base64'))
  })
  await new Promise((resolve) => batchStub.listen(0, '127.0.0.1', resolve))
  const batchStubPort = batchStub.address().port

  const batchSubIds = []
  for (const name of ['批量机场A', '批量机场B', '批量机场C']) {
    const createdSub = await call('/api/admin/subs', {
      method: 'POST',
      body: JSON.stringify({
        name,
        url: `http://127.0.0.1:${batchStubPort}/sub`,
        user_agent: 'clash-verge/v2.0.0'
      })
    })
    const createdId = createdSub.body?.data?.subscription?.id
    if (createdId) batchSubIds.push(createdId)
  }
  check('批量删除用例准备 3 个机场源', batchSubIds.length === 3, `count=${batchSubIds.length}`)

  // 把机场源与单节点挂进订阅组，验证批量删除会同步清理组内引用。
  const batchNodes = await call('/api/admin/nodes', {
    method: 'POST',
    body: JSON.stringify({ raw_text: nodeLines })
  })
  const batchNodeIds = (batchNodes.body?.data?.nodes || []).map((node) => node.id)
  const batchGroup = await call('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: '批量删除引用组',
      converter_mode: 'builtin',
      cache_ttl: 60,
      items: [
        ...batchSubIds.map((id, index) => ({ item_type: 'sub', item_id: id, sort_order: index })),
        ...batchNodeIds.map((id, index) => ({ item_type: 'node', item_id: id, sort_order: index }))
      ]
    })
  })
  const batchGroupId = batchGroup.body?.data?.id
  check('批量删除引用组创建成功', batchGroup.status === 200 && !!batchGroupId, `status=${batchGroup.status}`)

  const emptySubBatch = await call('/api/admin/subs/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ ids: [] })
  })
  check('机场源批量删除空列表返回 400', emptySubBatch.status === 400, `status=${emptySubBatch.status}`)

  const emptyNodeBatch = await call('/api/admin/nodes/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ ids: [] })
  })
  check('单节点批量删除空列表返回 400', emptyNodeBatch.status === 400, `status=${emptyNodeBatch.status}`)

  const removedSubIds = batchSubIds.slice(0, 2)
  const batchSubResult = await call('/api/admin/subs/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ ids: removedSubIds })
  })
  check(
    '批量删除机场源返回删除条数',
    batchSubResult.status === 200 && batchSubResult.body?.data?.deleted === 2,
    JSON.stringify(batchSubResult.body?.data)
  )
  const subsAfterBatch = await call('/api/admin/subs')
  check(
    '批量删除后机场源列表只剩 1 条用例数据',
    (subsAfterBatch.body?.data || []).filter((sub) => batchSubIds.includes(sub.id)).length === 1,
    `remaining=${(subsAfterBatch.body?.data || []).filter((sub) => batchSubIds.includes(sub.id)).length}`
  )

  const batchNodeResult = await call('/api/admin/nodes/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ ids: batchNodeIds })
  })
  check(
    '批量删除单节点返回删除条数',
    batchNodeResult.status === 200 && batchNodeResult.body?.data?.deleted === batchNodeIds.length,
    JSON.stringify(batchNodeResult.body?.data)
  )
  const nodesAfterBatch = await call('/api/admin/nodes')
  check(
    '批量删除后单节点列表不再包含这些节点',
    !batchNodeIds.some((id) => (nodesAfterBatch.body?.data || []).some((node) => node.id === id)),
    `remaining=${(nodesAfterBatch.body?.data || []).length}`
  )

  const groupsAfterBatch = await call('/api/admin/groups')
  const batchGroupAfter = (groupsAfterBatch.body?.data || []).find((group) => group.id === batchGroupId)
  check(
    '批量删除后订阅组内的引用被清理',
    !(batchGroupAfter?.items || []).some(
      (item) =>
        (item.item_type === 'sub' && removedSubIds.includes(item.item_id)) ||
        (item.item_type === 'node' && batchNodeIds.includes(item.item_id))
    ),
    JSON.stringify((batchGroupAfter?.items || []).map((item) => item.item_id))
  )

  const missingBatch = await call('/api/admin/subs/batch-delete', {
    method: 'POST',
    body: JSON.stringify({ ids: [999999] })
  })
  check(
    '批量删除不存在的 ID 返回删除 0 条',
    missingBatch.status === 200 && missingBatch.body?.data?.deleted === 0,
    JSON.stringify(missingBatch.body?.data)
  )

  await call(`/api/admin/groups/${batchGroupId}`, { method: 'DELETE' })
  await call(`/api/admin/subs/${batchSubIds[2]}`, { method: 'DELETE' })
  await new Promise((resolve) => batchStub.close(resolve))

  // 清理本脚本导入的单节点，避免污染后续浏览器验收的空态前置条件。
  for (const nodeId of nodeIds) {
    await call(`/api/admin/nodes/${nodeId}`, { method: 'DELETE' })
  }
  const nodeListAfter = await call('/api/admin/nodes')
  const remainingNodes = nodeListAfter.body?.data || []
  check(
    '验收结束后清理导入的单节点',
    !remainingNodes.some((node) => nodeIds.includes(node.id)),
    `remaining=${remainingNodes.length}`
  )

  // 30. 退出登录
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
