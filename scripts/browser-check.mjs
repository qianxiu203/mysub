// cf-sub-hub 浏览器端到端验收：真实点击、输入、提交、导航，覆盖四个管理视图。
// 用法：先启动 `npm run pages:dev`，再执行 `npm run verify:browser`（首次需 `npx playwright install chromium`）。
// 可用环境变量：CF_SUB_BASE（默认 http://127.0.0.1:8788）、CF_SUB_PASSWORD（默认 local-dev-password）。
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.CF_SUB_BASE || 'http://127.0.0.1:8788'
const ADMIN = `${BASE}/admin`
const PASSWORD = process.env.CF_SUB_PASSWORD || 'local-dev-password'
const SHOT_DIR = path.join(process.cwd(), '.verify-shots')

fs.mkdirSync(SHOT_DIR, { recursive: true })

const results = []
function check(name, condition, detail = '') {
  results.push({ name, pass: !!condition, detail })
  console.log(`${condition ? 'PASS' : 'FAIL'} | ${name}${detail ? ` | ${detail}` : ''}`)
}

const nodeLines = [
  'vless://11111111-1111-1111-1111-111111111111@example.com:443?type=ws&security=tls&sni=example.com&path=%2Fws#%E9%87%8D%E5%90%8D',
  'trojan://pass123@example2.com:443?sni=example2.com#%E9%87%8D%E5%90%8D',
  'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ@example3.com:8388#SS%E8%8A%82%E7%82%B9',
  'hysteria2://passwd@h.example.com:443?sni=h.example.com&insecure=1#HY2%E8%8A%82%E7%82%B9',
  'not-a-valid-uri'
].join('\n')

async function shot(page, name) {
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`), fullPage: true })
}

// 弹窗内的按钮通过可见文案定位，避免与页面其它同名按钮混淆。
function modalButton(page, label) {
  return page.locator('.fixed.inset-0 button', { hasText: label }).last()
}

// 设置页各段共用一个展开状态；展开某段前先判断它是否已经展开。
async function openSection(page, title) {
  // 分段标题按钮是 article 的直接子元素，段内的其它按钮位于更深层级。
  const header = page.locator('main article > button', { hasText: title }).first()
  const label = await header.innerText()
  if (!label.includes('收起')) {
    await header.click()
    await page.waitForTimeout(600)
  }
  return header
}

async function copyLink(page) {
  await page.locator('main button:has-text("复制链接")').first().click()
  await page.waitForTimeout(800)
  return page.evaluate(() => navigator.clipboard.readText())
}

function tokenOf(link) {
  const match = String(link || '').match(/\/sub\/([A-Za-z0-9_-]+)/)
  return match ? match[1] : ''
}

async function main() {
  const browser = await chromium.launch()
  try {
    await run(browser)
  } finally {
    await browser.close()
  }

  const failed = results.filter((r) => !r.pass)
  console.log(`\n=== ${results.length - failed.length}/${results.length} 项通过 ===`)
  if (failed.length) {
    console.log('失败项：')
    failed.forEach((f) => console.log(` - ${f.name} ${f.detail}`))
    process.exitCode = 1
  }
}

async function run(browser) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE })
  const page = await context.newPage()

  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))
  // 删除、重置 Token 等操作统一走页面自绘的确认弹窗，这里只兜底拦截意外的原生弹窗。
  page.on('dialog', async (dialog) => {
    await dialog.accept()
  })

  // --- 伪装页 ---
  await page.goto(BASE, { waitUntil: 'networkidle' })
  const rootText = await page.locator('body').innerText()
  check('伪装页不出现订阅/节点等关键词', !/vless|vmess|订阅|节点|机场|proxy/i.test(rootText), rootText.slice(0, 40).replace(/\n/g, ' '))
  await shot(page, '01-decoy')

  // --- 登录页 ---
  await page.goto(ADMIN, { waitUntil: 'networkidle' })
  check('管理页显示密码输入框', (await page.locator('input[type="password"]').count()) > 0)
  await shot(page, '02-login')

  // --- 错误密码 ---
  await page.fill('input[type="password"]', 'wrong-password')
  await page.click('button[type="submit"]')
  await page.waitForTimeout(1500)
  const loginBody = await page.locator('body').innerText()
  check('错误密码给出错误提示', /密码错误|不正确|失败/.test(loginBody), loginBody.replace(/\n/g, ' ').slice(0, 80))

  // --- 正确密码 ---
  await page.fill('input[type="password"]', PASSWORD)
  await page.click('button[type="submit"]')
  await page.waitForSelector('header nav button', { timeout: 10000 })
  await page.waitForTimeout(600)
  check('登录后进入订阅组页', (await page.locator('h1', { hasText: '订阅组' }).count()) > 0)
  const desktopHeader = await page.locator('header.fixed').boundingBox()
  const desktopTitleBox = await page.locator('main h1').first().boundingBox()
  check(
    '桌面端首屏内容不被导航遮挡',
    desktopTitleBox && desktopHeader && desktopTitleBox.y >= desktopHeader.height,
    desktopTitleBox
      ? `titleTop=${Math.round(desktopTitleBox.y)} headerH=${Math.round(desktopHeader.height)}`
      : 'no box'
  )

  // --- 刷新保持登录态 ---
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(1000)
  check('刷新后保持登录态', (await page.locator('input[type="password"]').count()) === 0)
  const emptyGroups = await page.locator('main').innerText()
  check('空态提示订阅组尚未创建', /还没有订阅组/.test(emptyGroups), emptyGroups.replace(/\n/g, ' ').slice(0, 60))
  await shot(page, '03-groups-empty')

  // --- 单节点页批量导入 ---
  await page.click('header nav button:has-text("单节点")')
  await page.waitForTimeout(700)
  const emptyNodes = await page.locator('main').innerText()
  check('空态提示单节点为空', /节点池为空/.test(emptyNodes), emptyNodes.replace(/\n/g, ' ').slice(0, 60))
  await page.click('main button:has-text("批量粘贴导入")')
  await page.waitForSelector('textarea', { timeout: 5000 })
  await page.locator('textarea').fill(nodeLines)
  await shot(page, '04-node-import-modal')
  await modalButton(page, '开始导入').click()
  await page.waitForTimeout(1800)
  const nodesBody = await page.locator('main').innerText()
  check('导入后单节点列表出现节点', nodesBody.includes('重名') && nodesBody.includes('SS节点'), nodesBody.slice(0, 60).replace(/\n/g, ' '))
  check('导入后提示成功与跳过条数', /导入完成/.test(await page.locator('body').innerText()))
  await shot(page, '05-nodes')

  // --- 单节点搜索与协议筛选 ---
  check('单节点页提供搜索框', (await page.locator('[data-test="search-input"]').count()) > 0)
  await page.locator('[data-test="search-input"]').fill('SS节点')
  await page.waitForTimeout(400)
  const searchedNodes = await page.locator('main').innerText()
  check(
    '单节点搜索按名称过滤',
    searchedNodes.includes('SS节点') && !searchedNodes.includes('重名'),
    searchedNodes.replace(/\n/g, ' ').slice(0, 80)
  )
  await page.locator('[data-test="search-input"]').fill('')
  await page.waitForTimeout(400)
  await page.locator('[data-test="protocol-trojan"]').click()
  await page.waitForTimeout(400)
  const trojanNodes = await page.locator('main').innerText()
  check(
    '单节点协议筛选只保留对应协议',
    /trojan/i.test(trojanNodes) && !trojanNodes.includes('SS节点'),
    trojanNodes.replace(/\n/g, ' ').slice(0, 80)
  )
  await page.locator('[data-test="protocol-all"]').click()
  await page.waitForTimeout(400)
  check('单节点协议筛选可恢复全部', (await page.locator('[data-test="select-node"]').count()) === 4)

  // 记录本轮导入的节点，脚本结束时清理，保证浏览器验收可重复运行。
  const importedNodeIds = await page.request
    .get(`${BASE}/api/admin/nodes`)
    .then((response) => response.json())
    .then((payload) => (payload.data || []).map((node) => node.id))
  check('导入后节点池可回读', importedNodeIds.length === 4, `count=${importedNodeIds.length}`)

  // --- 编辑单个节点 ---
  await page.locator('[data-test="edit-node"]').first().click()
  await page.waitForSelector('h2:has-text("编辑单节点")', { timeout: 5000 })
  const nameInput = page.locator('.fixed.inset-0 input.field:not([type])').first()
  await nameInput.fill('重命名节点')
  await modalButton(page, '保存').click()
  await page.waitForTimeout(1200)
  check('节点改名后列表同步更新', (await page.locator('main').innerText()).includes('重命名节点'))
  await shot(page, '06-node-renamed')

  // --- 节点启停 ---
  const toggle = page.locator('main [role="switch"]').first()
  const beforeToggle = await toggle.getAttribute('aria-checked')
  await toggle.click()
  await page.waitForTimeout(1200)
  const afterToggle = await page.locator('main [role="switch"]').first().getAttribute('aria-checked')
  check('节点启停开关状态可切换', beforeToggle !== afterToggle, `${beforeToggle} -> ${afterToggle}`)

  // --- 单节点批量删除 ---
  await page.locator('[data-test="select-node"]').first().check()
  await page.locator('[data-test="select-node"]').nth(1).check()
  await page.waitForTimeout(400)
  const nodeSelectionCount = await page.locator('[data-test="selection-count"]').innerText()
  check('单节点多选后显示已选数量', /已选 2 \//.test(nodeSelectionCount), nodeSelectionCount)
  await page.locator('[data-test="select-all"]').check()
  await page.waitForTimeout(400)
  const nodeAllSelected = await page.locator('[data-test="selection-count"]').innerText()
  check('单节点全选后显示全部数量', /已选 4 \//.test(nodeAllSelected), nodeAllSelected)
  await page.locator('[data-test="clear-selection"]').click()
  await page.waitForTimeout(300)
  await page.locator('[data-test="select-node"]').first().check()
  await page.locator('[data-test="select-node"]').nth(1).check()
  await page.waitForTimeout(300)
  await page.locator('[data-test="batch-delete"]').click()
  await page.waitForSelector('[data-test="confirm-modal"]', { timeout: 5000 })
  await page.locator('[data-test="confirm-modal-ok"]').click()
  await page.waitForTimeout(1800)
  const nodesAfterBatch = await page.locator('main').innerText()
  check(
    '单节点批量删除后只保留未选中的节点',
    !nodesAfterBatch.includes('重命名节点') && nodesAfterBatch.includes('SS节点'),
    nodesAfterBatch.replace(/\n/g, ' ').slice(0, 80)
  )
  const nodePoolAfterBatch = await page.request
    .get(`${BASE}/api/admin/nodes`)
    .then((response) => response.json())
    .then((payload) => payload.data || [])
  check('单节点批量删除后接口返回的节点数同步减少', nodePoolAfterBatch.length === 2, `count=${nodePoolAfterBatch.length}`)
  await shot(page, '05b-nodes-batch-delete')

  // --- 机场源页 ---
  await page.click('header nav button:has-text("机场源")')
  await page.waitForTimeout(700)
  const emptySubs = await page.locator('main').innerText()
  check('空态提示机场源为空', /还没有机场源/.test(emptySubs), emptySubs.replace(/\n/g, ' ').slice(0, 60))
  await shot(page, '07-subs-empty')
  await page.click('main button:has-text("添加机场源")')
  await page.waitForTimeout(600)
  const subModalInputs = page.locator('.fixed.inset-0 input.field:not([type])')
  const subInputCount = await subModalInputs.count()
  check('机场源弹窗含名称/链接/User-Agent 输入', subInputCount >= 3, `inputs=${subInputCount}`)
  if (subInputCount >= 3) {
    await subModalInputs.nth(0).fill('测试机场')
    await subModalInputs.nth(1).fill('https://10.255.255.1/sub')
    await modalButton(page, '保存').click()
    await page.waitForTimeout(9000)
  }
  const subsBody = await page.locator('main').innerText()
  check('不可达机场源已创建并显示错误提示', subsBody.includes('测试机场') && /超时|失败|错误/.test(subsBody), subsBody.slice(0, 90).replace(/\n/g, ' '))
  await shot(page, '08-subs-with-error')

  // 记录本轮创建的机场源，脚本结束时清理，保证浏览器验收可重复运行。
  const testSubIds = await page.request
    .get(`${BASE}/api/admin/subs`)
    .then((response) => response.json())
    .then((payload) => (payload.data || []).filter((sub) => sub.name === '测试机场').map((sub) => sub.id))
  check('机场源创建后可回读', testSubIds.length === 1, `count=${testSubIds.length}`)

  // --- 订阅组页创建分组 ---
  await page.click('header nav button:has-text("订阅组")')
  await page.waitForTimeout(700)
  await page.click('main button:has-text("新建订阅组")')
  await page.waitForSelector('h2:has-text("新建订阅组")', { timeout: 5000 })
  await page.locator('.fixed.inset-0 input.field:not([type])').first().fill('浏览器验收组')
  await shot(page, '09-group-editor')
  const editorBody = await page.locator('.fixed.inset-0').innerText()
  check('订阅组编辑器含高级选项与合并顺序', /高级选项/.test(editorBody) && /机场订阅源/.test(editorBody) && /手动单节点/.test(editorBody))
  const checkboxes = page.locator('.fixed.inset-0 input[type="checkbox"]')
  const cbCount = await checkboxes.count()
  check('订阅组编辑器列出可勾选的源', cbCount >= 2, `checkboxes=${cbCount}`)
  if (cbCount >= 2) {
    await checkboxes.nth(0).check()
    await checkboxes.nth(1).check()
  }
  await modalButton(page, '保存').click()
  await page.waitForTimeout(1800)
  const groupsBody = await page.locator('main').innerText()
  check('订阅组卡片创建成功', groupsBody.includes('浏览器验收组'), groupsBody.slice(0, 70).replace(/\n/g, ' '))
  check('订阅组卡片显示源统计', /含 \d+ 个机场 · \d+ 个单节点/.test(groupsBody))
  await shot(page, '10-groups-created')

  // --- 订阅组搜索 ---
  await page.locator('[data-test="search-input"]').fill('浏览器验收组')
  await page.waitForTimeout(400)
  const searchedGroups = await page.locator('main').innerText()
  check('订阅组搜索按名称过滤', searchedGroups.includes('浏览器验收组'), searchedGroups.replace(/\n/g, ' ').slice(0, 80))
  await page.locator('[data-test="search-input"]').fill('不存在的订阅组')
  await page.waitForTimeout(400)
  check(
    '订阅组搜索无结果时给出空态提示',
    /没有匹配/.test(await page.locator('main').innerText())
  )
  await page.locator('[data-test="search-input"]').fill('')
  await page.waitForTimeout(400)

  // --- 高级选项展开与转换引擎切换 ---
  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  await page.locator('main button:has-text("编辑订阅组")').click()
  await page.waitForTimeout(600)
  const advanced = page.locator('.fixed.inset-0 summary').first()
  await advanced.click()
  await page.waitForTimeout(500)
  const advBody = await page.locator('.fixed.inset-0').innerText()
  check('高级选项可展开并显示转换引擎选项', /自研内置引擎/.test(advBody) && /第三方转换后端/.test(advBody))
  check('高级选项含远程规则配置输入', /远程规则|规则配置/.test(advBody))
  await shot(page, '10b-group-advanced')

  // 订阅组弹窗内的第三方后端 / 远程规则快捷预设
  const backendPreset = page.locator('.fixed.inset-0 [data-test="backend-preset"]')
  const backendPresetOptions = await backendPreset.locator('option').allTextContents()
  check('订阅组第三方后端预设含 4 个常用后端', backendPresetOptions.length === 5, backendPresetOptions.join('/'))
  await backendPreset.selectOption('https://subapi.cmliussss.net')
  await page.waitForTimeout(300)
  const backendPresetValue = await page.locator('.fixed.inset-0 [data-test="backend-input"]').inputValue()
  check('订阅组第三方后端快捷预设可一键填入', backendPresetValue === 'https://subapi.cmliussss.net', backendPresetValue)

  const rulePreset = page.locator('.fixed.inset-0 [data-test="rule-preset"]')
  const rulePresetOptions = await rulePreset.locator('option').allTextContents()
  check('订阅组远程规则预设含 5 个 ACL4SSR 规则', rulePresetOptions.length === 6, rulePresetOptions.join('/'))
  const acl4ssrUrl =
    'https://raw.githubusercontent.com/ACL4SSR/ACL4SSR/master/Clash/config/ACL4SSR_Online.ini'
  await rulePreset.selectOption(acl4ssrUrl)
  await page.waitForTimeout(300)
  const rulePresetValue = await page.locator('.fixed.inset-0 [data-test="rule-input"]').inputValue()
  check('订阅组远程规则快捷预设可一键填入', rulePresetValue === acl4ssrUrl, rulePresetValue)
  await shot(page, '10c-group-presets')

  await modalButton(page, '取消').click()
  await page.waitForTimeout(500)

  // --- 订阅组卡片操作菜单可直接关闭 ---
  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  check(
    '操作菜单展开后提供关闭入口',
    (await page.locator('[data-test="close-group-menu"]').count()) > 0
  )
  await page.locator('[data-test="close-group-menu"]').click()
  await page.waitForTimeout(400)
  check('点击关闭菜单后菜单收起', (await page.locator('[data-test="close-group-menu"]').count()) === 0)

  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  await page.locator('main h1').click()
  await page.waitForTimeout(400)
  check('点击菜单外部后菜单收起', (await page.locator('[data-test="close-group-menu"]').count()) === 0)

  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  check('按 Esc 后菜单收起', (await page.locator('[data-test="close-group-menu"]').count()) === 0)

  // --- 机场源批量删除 ---
  await page.click('header nav button:has-text("机场源")')
  await page.waitForTimeout(800)
  await page.click('main button:has-text("添加机场源")')
  await page.waitForTimeout(600)
  const batchSubInputs = page.locator('.fixed.inset-0 input.field:not([type])')
  await batchSubInputs.nth(0).fill('批量删除机场')
  await batchSubInputs.nth(1).fill('http://127.0.0.1:9/sub')
  await modalButton(page, '保存').click()
  await page.waitForTimeout(4000)
  const subsBeforeBatch = await page.locator('main').innerText()
  check(
    '批量删除用例准备两个机场源',
    subsBeforeBatch.includes('测试机场') && subsBeforeBatch.includes('批量删除机场'),
    subsBeforeBatch.replace(/\n/g, ' ').slice(0, 80)
  )
  await page.locator('[data-test="select-sub"]').first().check()
  await page.locator('[data-test="select-sub"]').nth(1).check()
  await page.waitForTimeout(400)
  const subSelectionCount = await page.locator('[data-test="selection-count"]').innerText()
  check('机场源多选后显示已选数量', /已选 2 \//.test(subSelectionCount), subSelectionCount)
  await page.locator('[data-test="batch-delete"]').click()
  await page.waitForSelector('[data-test="confirm-modal"]', { timeout: 5000 })
  await page.locator('[data-test="confirm-modal-ok"]').click()
  await page.waitForTimeout(2000)
  const subsAfterBatch = await page.locator('main').innerText()
  check(
    '机场源批量删除后列表不再显示已删机场',
    !subsAfterBatch.includes('测试机场') && !subsAfterBatch.includes('批量删除机场'),
    subsAfterBatch.replace(/\n/g, ' ').slice(0, 80)
  )
  await shot(page, '10d-subs-batch-delete')

  await page.click('header nav button:has-text("订阅组")')
  await page.waitForTimeout(900)
  const groupStatsAfterBatch = await page.locator('main').innerText()
  check(
    '机场源批量删除后订阅组统计同步更新',
    /含 0 个机场/.test(groupStatsAfterBatch),
    groupStatsAfterBatch.replace(/\n/g, ' ').slice(0, 80)
  )

  // --- 格式切换 ---
  const formatSelect = page.locator('main [data-test="format-select"]').first()
  const formatOptions = await formatSelect.locator('option').allTextContents()
  check('格式下拉框包含 Quantumult X 选项', formatOptions.includes('Quantumult X'), formatOptions.join('/'))
  await formatSelect.selectOption('clash')
  await page.waitForTimeout(500)
  const clashLink = await copyLink(page)
  check('格式切换影响订阅链接参数', /target=clash/.test(clashLink), clashLink.slice(-40))
  await formatSelect.selectOption('quanx')
  await page.waitForTimeout(400)
  const quanxLink = await copyLink(page)
  check('选择 Quantumult X 后订阅链接带 target=quanx', /target=quanx/.test(quanxLink), quanxLink.slice(-40))
  const copyBody = await page.locator('body').innerText()
  check('复制链接给出反馈提示', /已复制|复制成功/.test(copyBody))
  await shot(page, '11-groups-after-copy')
  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  check('操作菜单提供导入 Clash 入口', (await page.locator('[data-test="import-clash"]').count()) > 0)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)

  // --- 二维码 ---
  await page.locator('[data-test="qr-button"]').first().click()
  await page.waitForTimeout(1200)
  const qrImg = await page.locator('img[src^="data:image/png;base64"]').count()
  check('二维码弹窗渲染出二维码图片', qrImg > 0, `imgs=${qrImg}`)
  await shot(page, '12-qrcode')
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  check('二维码弹窗可用 Escape 关闭', (await page.locator('.fixed.inset-0').count()) === 0)

  // --- 订阅组启停 ---
  const groupToggle = page.locator('main [role="switch"]').first()
  const groupToggleBefore = await groupToggle.getAttribute('aria-checked')
  await groupToggle.click()
  await page.waitForTimeout(1200)
  const groupToggleAfter = await page.locator('main [role="switch"]').first().getAttribute('aria-checked')
  check('订阅组启停开关可切换', groupToggleBefore !== groupToggleAfter, `${groupToggleBefore} -> ${groupToggleAfter}`)
  await page.locator('main [role="switch"]').first().click()
  await page.waitForTimeout(1000)

  // --- 重置 Token：旧链接失效、新链接生效 ---
  await page.locator('main select').first().selectOption('auto')
  await page.waitForTimeout(400)
  const oldLink = await copyLink(page)
  const oldToken = tokenOf(oldLink)
  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  await page.locator('main button:has-text("重置 Token")').click()
  await page.waitForSelector('[data-test="confirm-modal"]', { timeout: 5000 })
  await page.locator('[data-test="confirm-modal-ok"]').click()
  await page.waitForTimeout(1500)
  const newLink = await copyLink(page)
  const newToken = tokenOf(newLink)
  check('重置 Token 后订阅链接变化', oldToken.length > 0 && oldToken !== newToken, `${oldToken} -> ${newToken}`)
  const oldTokenResponse = await page.request.get(`${BASE}/sub/${oldToken}`)
  const newTokenResponse = await page.request.get(`${BASE}/sub/${newToken}`)
  check('重置前 Token 失效', oldTokenResponse.status() === 404, `status=${oldTokenResponse.status()}`)
  check('重置后 Token 可访问', newTokenResponse.status() === 200, `status=${newTokenResponse.status()}`)

  // --- 设置页 ---
  await page.click('header nav button:has-text("设置")')
  await page.waitForTimeout(900)
  const settingsBody = await page.locator('main').innerText()
  check(
    '设置页展示四项配置',
    /第三方转换后端/.test(settingsBody) &&
      /Clash/.test(settingsBody) &&
      /Sing-Box/.test(settingsBody) &&
      /Telegram 订阅播报/.test(settingsBody),
    settingsBody.slice(0, 80).replace(/\n/g, ' ')
  )
  await shot(page, '13-settings')

  // 展开第三方后端段（默认已展开）
  await openSection(page, '第三方转换后端')
  const settingsBackendPreset = page.locator('[data-test="settings-backend-preset"]')
  const settingsBackendOptions = await settingsBackendPreset.locator('option').allTextContents()
  check('设置页第三方后端预设含 4 个常用后端', settingsBackendOptions.length === 5, settingsBackendOptions.join('/'))
  await settingsBackendPreset.selectOption('https://url.v1.mk')
  await page.waitForTimeout(300)
  const settingsPresetBackend = await page.locator('[data-test="settings-backend-input"]').inputValue()
  check('设置页第三方后端快捷预设可一键填入', settingsPresetBackend === 'https://url.v1.mk', settingsPresetBackend)

  const backendInput = page.locator('main article input.field:not([type])').first()
  await backendInput.fill('https://127.0.0.1:9')
  await page.locator('main button:has-text("测活")').first().click()
  await page.waitForTimeout(4000)
  const healthMessage = await page.locator('main article p.text-warn').first().innerText().catch(() => '')
  check('测活对不可达后端给出反馈', healthMessage.trim().length > 0, healthMessage.trim().slice(0, 60))
  await shot(page, '14-settings-health')

  // --- 未保存修改检测 ---
  check('设置改动后出现未保存标记', (await page.locator('[data-test="dirty-badge"]').count()) > 0)
  check('设置改动后底部弹出保存条', (await page.locator('[data-test="save-prompt"]').count()) > 0)
  const savePromptText = await page.locator('[data-test="save-prompt"]').innerText()
  check('保存条提示包含未保存说明', /尚未保存/.test(savePromptText), savePromptText.replace(/\n/g, ' ').slice(0, 40))

  // 未保存时切换页面应弹出确认框；取消后仍停留在设置页。
  await page.click('header nav button:has-text("订阅组")')
  await page.waitForTimeout(900)
  check('未保存时切换页面弹出确认弹窗', (await page.locator('[data-test="confirm-modal"]').count()) > 0)
  check(
    '未保存时切换页面被拦截',
    (await page.locator('h1', { hasText: '设置' }).count()) > 0,
    (await page.locator('main h1').innerText()).trim()
  )
  await page.locator('[data-test="confirm-modal-cancel"]').click()
  await page.waitForTimeout(500)
  check('取消离开后仍停留在设置页', (await page.locator('h1', { hasText: '设置' }).count()) > 0)

  // 通过底部保存条提交，保存后提示消失。
  await page.locator('[data-test="save-prompt-button"]').click()
  await page.waitForTimeout(1800)
  check('保存成功后未保存标记消失', (await page.locator('[data-test="dirty-badge"]').count()) === 0)
  check('保存成功后底部保存条消失', (await page.locator('[data-test="save-prompt"]').count()) === 0)
  await shot(page, '14b-settings-saved')

  // --- 分区保存：只提交改动所在的那一段 ---
  await openSection(page, 'Clash')
  await page.locator('[data-test="template-preset-clash"]').selectOption('clash')
  await page.waitForTimeout(400)
  check('分区改动后对应分区出现脏标记', (await page.locator('[data-test="section-dirty-dot"]').count()) > 0)
  await page.locator('[data-test="save-section"]').click()
  await page.waitForTimeout(1500)
  check('分区保存后分区脏标记消失', (await page.locator('[data-test="section-dirty-dot"]').count()) === 0)
  check('分区保存后全局未保存标记消失', (await page.locator('[data-test="dirty-badge"]').count()) === 0)
  await shot(page, '14c-settings-section-saved')

  // 展开 Clash 模板段并保存
  await openSection(page, 'Clash')
  const templateBody = await page.locator('main').innerText()
  check('Clash 模板段展示占位符说明', /PROXIES/.test(templateBody))
  check('模板段展示 __ALL_NODES__ 与远程 URL 提示', /__ALL_NODES__/.test(templateBody) && /远程/.test(templateBody))

  // 快捷预设：一键填入内置轻量规则集骨架
  await page.locator('[data-test="template-preset-clash"]').selectOption('clash')
  await page.waitForTimeout(400)
  const clashPresetText = await page.locator('main article textarea').first().inputValue()
  check(
    '设置页 Clash 快捷预设可一键填入轻量规则集',
    /rule-providers/.test(clashPresetText) && /cn\.mrs/.test(clashPresetText),
    clashPresetText.replace(/\n/g, ' ').slice(0, 60)
  )

  await openSection(page, 'Sing-Box')
  await page.locator('[data-test="template-preset-singbox"]').selectOption('singbox')
  await page.waitForTimeout(400)
  const singboxPresetText = await page.locator('main article textarea').first().inputValue()
  check(
    '设置页 Sing-Box 快捷预设可一键填入轻量规则集',
    /rule_set/.test(singboxPresetText) && /cache_file/.test(singboxPresetText) && /cn\.srs/.test(singboxPresetText),
    singboxPresetText.replace(/\n/g, ' ').slice(0, 60)
  )

  const customTemplate = 'mixed-port: 7899\nmode: rule\nproxies: []\nproxy-groups: []\nrules: []\n'
  await openSection(page, 'Clash')
  const templateArea = page.locator('main article textarea').first()
  await templateArea.fill(customTemplate)
  await shot(page, '15-settings-template')
  await page.locator('main button:has-text("保存设置")').click()
  await page.waitForTimeout(1500)
  check('设置保存给出成功提示', /已保存/.test(await page.locator('body').innerText()))

  // 刷新后回读设置，验证写入与读取一致
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  await page.click('header nav button:has-text("设置")')
  await page.waitForTimeout(1200)
  await openSection(page, '第三方转换后端')
  const savedBackend = await page.locator('main article input.field:not([type])').first().inputValue()
  check('设置刷新后保持后端地址', savedBackend === 'https://127.0.0.1:9', savedBackend)
  await openSection(page, 'Clash')
  const savedTemplate = await page.locator('main article textarea').first().inputValue()
  check('设置刷新后保持模板内容', savedTemplate.includes('mixed-port: 7899'), savedTemplate.replace(/\n/g, ' ').slice(0, 50))

  // 自定义模板应作用到生成的订阅内容
  const clashOut = await page.request.get(`${BASE}/sub/${newToken}?target=clash`)
  const clashText = await clashOut.text()
  check('自定义模板作用到订阅输出', clashText.includes('mixed-port: 7899'), clashText.split('\n').slice(0, 3).join(' '))

  // 恢复内置默认
  await page.locator('main article button:has-text("恢复内置默认")').first().click()
  await page.waitForSelector('[data-test="confirm-modal"]', { timeout: 5000 })
  await page.locator('[data-test="confirm-modal-ok"]').click()
  await page.waitForTimeout(700)
  const restored = await page.locator('main article textarea').first().inputValue()
  check('恢复内置默认回填默认模板', restored.includes('{{PROXIES}}'), restored.replace(/\n/g, ' ').slice(0, 50))

  // --- Telegram 订阅播报配置区 ---
  await openSection(page, 'Telegram')
  const tgEnabledSwitch = page.locator('[data-test="tg-enabled-switch"] [role="switch"]')
  const tgEnabledBefore = await tgEnabledSwitch.getAttribute('aria-checked')
  await tgEnabledSwitch.click()
  await page.waitForTimeout(400)
  const tgEnabledAfter = await tgEnabledSwitch.getAttribute('aria-checked')
  check('Telegram 播报开关可切换', tgEnabledBefore !== tgEnabledAfter, `${tgEnabledBefore} -> ${tgEnabledAfter}`)

  const tgInvalidSwitch = page.locator('[data-test="tg-notify-invalid-switch"] [role="switch"]')
  const tgInvalidBefore = await tgInvalidSwitch.getAttribute('aria-checked')
  await tgInvalidSwitch.click()
  await page.waitForTimeout(400)
  const tgInvalidAfter = await tgInvalidSwitch.getAttribute('aria-checked')
  check('无效 Token 播报开关可切换', tgInvalidBefore !== tgInvalidAfter, `${tgInvalidBefore} -> ${tgInvalidAfter}`)

  const tgTokenInput = page.locator('[data-test="tg-token-input"]')
  await tgTokenInput.fill('123456789:AAExxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx')
  const tgTokenType = await tgTokenInput.getAttribute('type')
  await page.locator('[data-test="tg-token-toggle"]').click()
  await page.waitForTimeout(300)
  const tgTokenShownType = await tgTokenInput.getAttribute('type')
  check('Telegram Bot Token 默认遮罩且可切换显示', tgTokenType === 'password' && tgTokenShownType === 'text', `${tgTokenType} -> ${tgTokenShownType}`)

  await page.locator('[data-test="tg-chat-id-input"]').fill('-1001234567890')
  await shot(page, '15b-settings-telegram')

  // 发送测试通知：用占位凭据触发失败路径，验证按钮实时返回中文原因
  await page.locator('[data-test="tg-test-button"]').click()
  await page.waitForSelector('[data-test="tg-test-result"]', { timeout: 20000 })
  await page.waitForTimeout(500)
  const tgTestMessage = await page.locator('[data-test="tg-test-result"]').innerText()
  check('Telegram 测试通知按钮实时返回中文结果', /[一-龥]/.test(tgTestMessage), tgTestMessage.slice(0, 80))
  await shot(page, '15c-settings-tg-test')

  // 还原设置，避免污染后续本地数据
  await openSection(page, '第三方转换后端')
  await page.locator('main article input.field:not([type])').first().fill('')
  await openSection(page, 'Clash')
  await page.locator('main article textarea').first().fill('')
  await openSection(page, 'Sing-Box')
  await page.locator('main article textarea').first().fill('')
  await openSection(page, 'Telegram')
  await tgEnabledSwitch.click()
  await page.waitForTimeout(300)
  const tgInvalidRestore = await page.locator('[data-test="tg-notify-invalid-switch"] [role="switch"]').getAttribute('aria-checked')
  if (tgInvalidRestore !== 'true') {
    await page.locator('[data-test="tg-notify-invalid-switch"] [role="switch"]').click()
    await page.waitForTimeout(300)
  }
  await page.locator('[data-test="tg-token-input"]').fill('')
  await page.locator('[data-test="tg-chat-id-input"]').fill('')
  await page.locator('main button:has-text("保存设置")').click()
  await page.waitForTimeout(1200)

  // --- 主题切换 ---
  const themeButton = page.locator('header button[aria-label*="模式"]')
  const themeLabelBefore = await themeButton.getAttribute('aria-label')
  await themeButton.click()
  await page.waitForTimeout(800)
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  const themeLabelAfter = await page.locator('header button[aria-label*="模式"]').getAttribute('aria-label')
  check('主题切换生效', isDark && themeLabelBefore !== themeLabelAfter, `${themeLabelBefore} -> ${themeLabelAfter}, dark=${isDark}`)
  await shot(page, '16-dark-theme')

  // --- 移动端视口 ---
  const state = await context.storageState()
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN', storageState: state })
  const mobilePage = await mobile.newPage()
  const mobileErrors = []
  mobilePage.on('pageerror', (err) => mobileErrors.push(err.message))
  await mobilePage.goto(ADMIN, { waitUntil: 'networkidle' })
  await mobilePage.waitForTimeout(1500)
  const mobileGroups = await mobilePage.locator('body').innerText()
  check('移动端登录态保持并渲染订阅组', mobileGroups.includes('浏览器验收组') || mobileGroups.includes('订阅组'))
  const overflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('移动端订阅组页无横向溢出', overflow <= 2, `overflow=${overflow}px`)
  const mobileHeader = await mobilePage.locator('header.fixed').boundingBox()
  check(
    '移动端导航栏保持单行高度',
    mobileHeader && mobileHeader.height <= 80,
    mobileHeader ? `h=${Math.round(mobileHeader.height)}` : 'no box'
  )
  const mobileTitleBox = await mobilePage.locator('main h1').first().boundingBox()
  check(
    '移动端首屏内容不被导航遮挡',
    mobileTitleBox && mobileHeader && mobileTitleBox.y >= mobileHeader.height,
    mobileTitleBox
      ? `titleTop=${Math.round(mobileTitleBox.y)} headerH=${Math.round(mobileHeader.height)}`
      : 'no box'
  )
  await shot(mobilePage, '17-mobile-groups')
  await mobilePage.click('header nav button:has-text("单节点")')
  await mobilePage.waitForTimeout(900)
  const mobileOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('移动端单节点页无横向溢出', mobileOverflow <= 2, `overflow=${mobileOverflow}px`)
  await shot(mobilePage, '18-mobile-nodes')
  await mobilePage.click('header nav button:has-text("机场源")')
  await mobilePage.waitForTimeout(900)
  const mobileSubsOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('移动端机场源页无横向溢出', mobileSubsOverflow <= 2, `overflow=${mobileSubsOverflow}px`)
  await shot(mobilePage, '18b-mobile-subs')
  await mobilePage.click('header nav button:has-text("设置")')
  await mobilePage.waitForTimeout(900)
  const mobileSettingsOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  check('移动端设置页无横向溢出', mobileSettingsOverflow <= 2, `overflow=${mobileSettingsOverflow}px`)
  await shot(mobilePage, '19-mobile-settings')

  // 移动端 Telegram 配置区：展开后仍不横向溢出
  await openSection(mobilePage, 'Telegram')
  await mobilePage.waitForTimeout(400)
  const mobileTgOverflow = await mobilePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const mobileTgVisible = await mobilePage.locator('[data-test="tg-token-input"]').isVisible()
  check('移动端 Telegram 配置区可见且无横向溢出', mobileTgVisible && mobileTgOverflow <= 2, `overflow=${mobileTgOverflow}px`)
  await shot(mobilePage, '19b-mobile-settings-telegram')

  // 移动端弹窗尺寸
  await mobilePage.click('header nav button:has-text("订阅组")')
  await mobilePage.waitForTimeout(900)
  await mobilePage.click('main button:has-text("新建订阅组")')
  await mobilePage.waitForTimeout(700)
  const modalBox = await mobilePage.locator('.fixed.inset-0 > div').first().boundingBox()
  check('移动端弹窗宽度不超出视口', modalBox && modalBox.width <= 390, modalBox ? `w=${Math.round(modalBox.width)}` : 'no box')
  await shot(mobilePage, '20-mobile-modal')
  await mobilePage.keyboard.press('Escape')
  await mobilePage.waitForTimeout(500)
  check('移动端弹窗可用 Escape 关闭', (await mobilePage.locator('.fixed.inset-0').count()) === 0)
  check('移动端无未捕获异常', mobileErrors.length === 0, mobileErrors.join(' | ').slice(0, 200))
  await mobile.close()

  // --- 删除订阅组 ---
  await page.click('header nav button:has-text("订阅组")')
  await page.waitForTimeout(900)
  await page.locator('[data-test="group-menu-trigger"]').first().click()
  await page.waitForTimeout(400)
  await page.locator('main button:has-text("删除订阅组")').click()
  await page.waitForSelector('[data-test="confirm-modal"]', { timeout: 5000 })
  await page.locator('[data-test="confirm-modal-input"]').fill('浏览器验收组')
  await page.locator('[data-test="confirm-modal-ok"]').click()
  await page.waitForTimeout(1500)
  const afterDelete = await page.locator('main').innerText()
  check('删除订阅组后卡片消失', !afterDelete.includes('浏览器验收组'), afterDelete.replace(/\n/g, ' ').slice(0, 60))
  await shot(page, '21-after-delete')

  // 清理本轮导入的节点，保持本地数据干净
  for (const nodeId of importedNodeIds) {
    await page.request.delete(`${BASE}/api/admin/nodes/${nodeId}`)
  }
  const nodePool = await page.request.get(`${BASE}/api/admin/nodes`).then((response) => response.json())
  check('验收结束后节点池已清理', (nodePool.data || []).length === 0, `remaining=${(nodePool.data || []).length}`)

  // 清理本轮创建的机场源，保持本地数据干净
  for (const subId of testSubIds) {
    await page.request.delete(`${BASE}/api/admin/subs/${subId}`)
  }
  const subPool = await page.request.get(`${BASE}/api/admin/subs`).then((response) => response.json())
  check('验收结束后机场源列表已清理', (subPool.data || []).length === 0, `remaining=${(subPool.data || []).length}`)

  // --- 控制台错误 ---
  check('浏览器无未捕获异常', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200))
  // 浏览器会把任何 4xx/5xx 响应记为控制台 error；故意输错密码的 401 与失败路径测试通知的 502 属于预期。
  const expectedErrors = consoleErrors.filter((text) => /status of 401/.test(text))
  const expectedTgErrors = consoleErrors.filter((text) => /status of 502/.test(text))
  const unexpectedErrors = consoleErrors.filter(
    (text) => !/status of 401/.test(text) && !/status of 502/.test(text)
  )
  check('浏览器控制台无意外 error 日志', unexpectedErrors.length === 0, unexpectedErrors.join(' | ').slice(0, 200))
  check('控制台 401 仅来自故意输错密码', expectedErrors.length === 1, `count=${expectedErrors.length}`)
  check('控制台 502 仅来自故意失败的测试通知', expectedTgErrors.length === 1, `count=${expectedTgErrors.length}`)
}

main().catch((error) => {
  console.error('脚本异常：', error)
  process.exitCode = 1
})
