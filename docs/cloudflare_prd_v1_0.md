# Cloudflare 个人节点聚合平台 — 产品需求与技术规格文档 (PRD v1.0)

## 1. 项目概述与核心原则

### 1.1 项目定位
一款可部署在 **Cloudflare Pages + D1** 上的个人专属节点聚合与全平台订阅分发平台。用户可在 Web 管理后台统一维护多个第三方机场订阅地址及零散的手动单节点，按需自由编排为多个独立“订阅组”，对外生成固定订阅组短链供全平台客户端拉取。后续增删机场或调整节点时，客户端无需更换订阅链接，直接刷新即可生效。

### 1.2 核心设计原则
1. **节点原样透传（零加工）：** 不对导入节点进行关键词过滤、强行加前缀或内容改写，导入什么节点就输出什么节点。仅在输出结构化配置（Clash / Sing-Box / Surge / Loon）且检测到两个节点名称**完全重名**时，静默为后续重名项追加序号（如 ` #2`、` #3`）防止客户端内核报错崩溃；Base64 输出保持 100% 一字不改。
2. **隐私优先，兼顾灵活：** 默认使用内置自研转换引擎，节点全程在个人 Cloudflare 边缘节点内流转，不经过任何第三方服务器；同时允许按订阅组按需切换为第三方/自建 Subconverter 转换后端。
3. **边缘高可用（防 HTTP 1101）：** 多机场并发拉取具备单源独立超时控制与边缘缓存降级机制，任一机场超时、失效或被风控，绝不拖垮整个订阅组的正常下发。
4. **隐蔽抗扫描：** 根路径 `/` 及任意未授权路径统一 302 跳转到指定地址（未配置跳转地址时返回内置无害伪装页），平台不抓取远程页面 HTML；管理后台挂载在可自定义的隐藏路径下，通过环境变量密码 + 签名 Cookie 鉴权。

---

## 2. 技术栈与目录结构规范

### 2.1 技术选型
| 层级 | 技术方案 | 说明 |
| :--- | :--- | :--- |
| **托管与计算** | Cloudflare Pages + Pages Functions | 前后端同仓库托管，支持 Git 自动构建部署 |
| **持久化存储** | Cloudflare D1 (SQLite) | 强一致性存储机场源、单节点池、订阅组映射与系统模板 |
| **边缘缓存** | Cloudflare Cache API | 缓存上游机场拉取结果，降低延迟并防止机场风控 |
| **前端框架** | Vue 3 + Vite + Tailwind CSS | 模块化组件开发，构建产物输出至 `dist/` |
| **鉴权与加密** | Web Crypto API (HMAC-SHA256) | Cloudflare Workers 原生内置，零额外加密依赖 |
| **轻量工具库** | `js-yaml`（YAML 解析与生成）、`qrcode`（前端二维码渲染） | 保持打包体积精简 |

### 2.2 推荐项目目录结构
```text
cf-sub-hub/
├── wrangler.toml                     # Cloudflare 本地模拟与线上 D1 绑定配置
├── package.json
├── vite.config.js
├── .dev.vars.example                 # 本地开发环境变量示例（.dev.vars 需加入 .gitignore）
├── migrations/
│   └── 0001_init.sql                 # D1 初始化建表与索引脚本
├── functions/                        # Cloudflare Pages Functions (后端 API 与引擎)
│   ├── _middleware.js                # 全局拦截：根路径伪装回落、ADMIN_PATH 加载 SPA
│   ├── api/
│   │   ├── auth/
│   │   │   ├── login.js              # POST 登录校验并签发 Cookie
│   │   │   ├── logout.js             # POST 退出登录清除 Cookie
│   │   │   └── status.js             # GET 查询当前登录态
│   │   └── admin/
│   │       ├── _middleware.js        # 后台接口统一 Cookie 签名校验守卫
│   │       ├── subs.js               # GET 列表 / POST 新增机场订阅源
│   │       ├── subs/[id].js          # PUT 更新 / DELETE 删除指定机场
│   │       ├── subs/[id]/fetch.js    # POST 立即测试拉取单机场流量与节点数
│   │       ├── nodes.js              # GET 列表 / POST 批量粘贴导入单节点
│   │       ├── nodes/[id].js         # PUT 更新 / DELETE 删除指定单节点
│   │       ├── groups.js             # GET 列表 / POST 新建订阅组
│   │       ├── groups/[id].js        # PUT 更新订阅组与绑定项 / DELETE 删除
│   │       ├── groups/[id]/reset-token.js # POST 重置订阅组 Token
│   │       ├── converter/check.js    # POST 检测第三方 Subconverter 连通性与版本
│   │       └── settings.js           # GET / PUT 系统设置与自定义规则模板
│   ├── sub/
│   │   └── [token].js                # GET 对外统一订阅入口（核心聚合与转换流水线）
│   └── lib/                          # 后端核心业务模块
│       ├── auth.js                   # 常量时间密码比对、HMAC-SHA256 Cookie 签发/校验
│       ├── decoy.js                  # 内置静态伪装页响应（不抓取远程页面）
│       ├── fetcher.js                # 并发拉取、AbortController 超时控制、Cache API 读写
│       ├── parser.js                 # 异构协议解析器（URI / Base64 / Clash YAML / Sing-Box JSON）
│       ├── templates.js              # 内置 Clash 与 Sing-Box 1.12+ 轻量默认分流模板
│       └── generators/
│           ├── index.js              # 目标客户端识别、重名安全兜底与生成器路由
│           ├── base64.js             # 通用 URI / Base64 输出
│           ├── clash.js              # Clash / Mihomo YAML 输出
│           ├── singbox.js            # Sing-Box 1.12+ JSON 输出
│           └── surge_loon.js         # Surge / Loon 输出
└── src/                              # 前端源码 (Vue 3 + Tailwind CSS)
    ├── main.js
    ├── App.vue
    ├── api/client.js                 # 统一 fetch 封装与 401 自动回退登录态
    ├── views/
    │   ├── LoginView.vue             # 极简密码登录卡片
    │   ├── GroupsView.vue            # 订阅组卡片总览（默认首页）
    │   ├── SubsView.vue              # 机场订阅源管理页
    │   ├── NodesView.vue             # 手动单节点池管理页
    │   └── SettingsView.vue          # 自定义分流模板与偏好设置页
    └── components/
        ├── NavBar.vue                # 顶部磨砂导航栏 + 明暗主题切换
        ├── GroupCard.vue             # 订阅组卡片（格式切换、一键复制、扫码、一键导入）
        ├── GroupEditorModal.vue      # 订阅组新建/编辑弹窗（勾选源、排序、折叠高级选项）
        ├── NodeImportModal.vue       # 单节点批量粘贴导入弹窗
        ├── QrCodeModal.vue           # 订阅链接二维码弹窗
        └── ToastNotice.vue           # 顶部轻量消息提示组件
```

---

## 3. 环境变量与安全鉴权规范

### 3.1 环境变量清单
| 变量名 | 必填 | 默认值 | 用途说明 |
| :--- | :---: | :--- | :--- |
| `ADMIN_PASSWORD` | 是 | 无 | 后台管理员登录密码 |
| `ADMIN_PATH` | 否 | `/admin` | 自定义后台隐藏入口路径（生产环境建议设为随机串，如 `/hub-9x3k`） |
| `AUTH_SECRET` | 否 | 自动派生 | Cookie HMAC 签名密钥；未填写时自动取 `SHA-256(ADMIN_PASSWORD + ":cf-sub-hub")` |
| `REDIRECT_URL` | 否 | 内置伪装页 | 根路径与非法路径访问时的 302 跳转目标（必须是 http/https 绝对地址）；留空则返回内置无害静态页 |

### 3.2 路由隐蔽与防爆破规则
1. **静态资源与接口放行：** `functions/_middleware.js` 直接放行 `/assets/*`、`/favicon.ico`、`/api/*`、`/sub/*`。
2. **后台路径动态映射：** 当访问路径匹配 `ADMIN_PATH`（或其子路径）时，后端通过 `env.ASSETS.fetch(new URL('/index.html', request.url))` 返回前端 SPA 页面。前端视图切换采用纯组件状态管理，不绑定固定 URL 前缀，确保随时修改 `ADMIN_PATH` 无需重新打包前端。
3. **未授权路径伪装：** 访问根路径 `/` 或任意未匹配路径时，若配置了 `REDIRECT_URL` 则直接 302 临时重定向到该地址，未配置时返回内置伪装页；平台不抓取远程页面 HTML，伪装页源码与 HTTP 响应头中不得暴露任何代理、订阅、节点相关词汇。
4. **登录校验与会话安全：**
   * 服务端使用常量时间比对验证 `ADMIN_PASSWORD`；密码错误时强制延迟 **800ms** 再返回 `401` 防止暴力穷举。
   * 验证通过后下发签名 Cookie（结构：`base64url(payload).base64url(signature)`，有效期 7 天）。
   * Cookie 属性设为 `HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`。线上 HTTPS 环境自动附加 `Secure` 属性；本地 `http://localhost` 调试环境自动省略 `Secure` 确保正常写入。
   * `/api/admin/*` 全部接口由 `functions/api/admin/_middleware.js` 统一校验，未认证一律返回 `401`。

---

## 4. 数据库 Schema 设计 (Cloudflare D1)

文件位置：`migrations/0001_init.sql`

```sql
-- 1. 机场订阅源表
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                          -- 后台展示备注名（不影响节点原始名称）
  url TEXT NOT NULL,                           -- 机场订阅链接
  user_agent TEXT NOT NULL DEFAULT 'clash-verge/v2.0.0',
  enabled INTEGER NOT NULL DEFAULT 1,          -- 1 启用 / 0 停用
  upload INTEGER NOT NULL DEFAULT 0,           -- 已用上传流量 (bytes)
  download INTEGER NOT NULL DEFAULT 0,         -- 已用下载流量 (bytes)
  total INTEGER NOT NULL DEFAULT 0,            -- 总流量配额 (bytes)
  expire INTEGER NOT NULL DEFAULT 0,           -- 到期 Unix 时间戳 (seconds，0 表示无限期或未知)
  node_count INTEGER NOT NULL DEFAULT 0,       -- 最近一次成功拉取的节点数量
  last_fetch_at INTEGER NOT NULL DEFAULT 0,    -- 最近拉取时间戳 (seconds)
  last_error TEXT NOT NULL DEFAULT '',         -- 最近拉取错误信息（成功时清空）
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 2. 手动单节点池表
CREATE TABLE IF NOT EXISTS nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                          -- 自动解析自 URI 的原始节点备注名
  protocol TEXT NOT NULL,                      -- vless / vmess / trojan / ss / hy2 / tuic / anytls 等
  raw_uri TEXT NOT NULL,                       -- 完整原始节点分享链接
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 3. 订阅组表
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                          -- 订阅组名称
  token TEXT NOT NULL UNIQUE,                  -- 24位以上随机高强度 Token
  converter_mode TEXT NOT NULL DEFAULT 'builtin', -- 'builtin' (自研) | 'external' (第三方)
  external_backend TEXT NOT NULL DEFAULT '',   -- 第三方/自建 Subconverter 接口地址
  external_config TEXT NOT NULL DEFAULT '',    -- 第三方远程规则配置 URL
  cache_ttl INTEGER NOT NULL DEFAULT 1800,     -- 上游边缘缓存秒数，默认 30 分钟
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- 4. 订阅组与资源的多对多映射表
CREATE TABLE IF NOT EXISTS group_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL,
  item_type TEXT NOT NULL,                     -- 'sub' | 'node'
  item_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,       -- 控制节点聚合先后顺序
  FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_group_items_group ON group_items(group_id, sort_order);

-- 5. 全局配置表（保存自定义规则模板、默认外部转换后端等）
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
```

---

## 5. 核心功能模块与引擎规格

### 5.1 后台业务模块需求

#### A. 机场订阅源管理
* **基础管理：** 新增、编辑、删除、快捷启停开关。
* **自定义请求 UA：** 支持按机场单独填写拉取时的 `User-Agent`（适配部分机场仅对特定 UA 返回完整节点的问题）。
* **一键同步/测通：** 点击刷新后由后端实时拉取该订阅，解析响应头 `Subscription-Userinfo` 与节点总数更新至 D1，并主动清除对应边缘缓存。若请求超时或返回异常状态码，将简明原因存入 `last_error` 便于排障。

#### B. 手动单节点池管理
* **批量粘贴导入：** 提供多行输入框，支持一次性粘贴多条标准分享链接（`vless://`、`vmess://`、`trojan://`、`ss://`、`hysteria2://`、`hy2://`、`tuic://`、`anytls://`），或直接粘贴整段 Base64 编码订阅文本由后端自动解码拆分。
* **原样入库：** 仅提取 `protocol` 与原始 `#备注名` 用于界面展示，绝不修改 `raw_uri` 内容。
* **日常维护：** 支持查看/编辑原始链接、单个启停、单删与批量删除。

#### C. 订阅组编排
* **可视化勾选与排序：** 弹窗内分别列出所有“机场订阅源”与“手动单节点”，支持自由勾选组合并调整合并顺序（`sort_order`）。
* **Token 安全管理：** 新建时自动生成至少 24 位加密安全随机字符串作为 `token`；支持一键“重置 Token”，旧订阅链接立即失效。
* **低频高级选项（折叠区）：**
  * 转换引擎切换：`自研内置引擎（默认）` / `第三方转换后端`。
  * 外部后端地址与远程规则 URL：附带“测活按钮”，通过后端接口请求目标后端 `/version` 判断连通性与内核版本。
  * 缓存时长（`cache_ttl`）：默认 1800 秒，可按组调整。

### 5.2 核心订阅聚合与全平台转换流水线（`GET /sub/:token`）

收到客户端订阅拉取请求时，严格按以下 7 步执行：

1. **订阅组校验：** 查询 `token` 对应且 `enabled = 1` 的订阅组；不存在或已停用直接返回 `404`。
2. **目标格式与控制参数解析：**
   * 查询参数支持：`?target=auto|clash|singbox|base64|surge|loon`、`?refresh=1`（强制跳过缓存）、`?raw=1`（强制走内置引擎输出纯 Base64 节点列表，供第三方转换模式回调防死循环）。
   * 当 `target` 为空或 `auto` 时，自动匹配请求头 `User-Agent`（忽略大小写）：
     * 含 `clash` / `mihomo` / `stash` → `clash`
     * 含 `sing-box` / `sfa` / `sfi` / `sfm` / `hiddify` → `singbox`
     * 含 `surge` → `surge`
     * 含 `loon` → `loon`
     * 其他（`v2rayn` / `shadowrocket` / 常规浏览器等）→ `base64`
3. **并发拉取与防 1101 容错（`fetcher.js`）：**
   * 查询组内已启用的机场源与单节点。
   * 机场源优先命中 Cloudflare Cache API（缓存键需包含 `sub_id` 与 `url` 哈希）。
   * 未命中或带 `?refresh=1` 时，对多个机场源采用 `Promise.allSettled` 并发拉取，每个请求强制绑定 `AbortController`（单源超时阈值 **4.5 秒**）。
   * 任一机场超时或返回非 2xx 时，优先降级读取该源过期缓存快照；若无快照则静默跳过，保障其余有效机场和单节点正常下发。
4. **异构上游解析（`parser.js`）：**
   * 自动检测上游响应体类型：明文 URI 行列表、Base64 编码文本、Clash YAML（解析 `proxies`）、Sing-Box JSON（解析有效代理 `outbounds`）。
   * 统一转换为内部标准化中间节点对象（见 5.3 节），同时保留原始 URI 以便 Base64 原样输出。
5. **原样合并与重名安全兜底：**
   * 按 `group_items.sort_order` 顺序汇总所有节点，保持原始名称。
   * 输出 `base64`（或携带 `raw=1`）时：直接将节点 URI 换行拼接并做 Base64 编码，**不做任何改名**。
   * 输出 `clash` / `singbox` / `surge` / `loon` 时：维护已用名称集合，仅当检测到完全重名时，给当前重复节点名末尾静默追加 ` #2`、` #3` 避免客户端报错。
6. **全平台生成与第三方桥接：**
   * **第三方转换模式（`converter_mode === 'external'` 且无 `raw=1`）：** 由服务端构造纯节点聚合源 URL（`${origin}/sub/${token}?target=base64&raw=1`），拼装标准 Subconverter 查询参数（`target`、`url`、`config`）后由服务端代理拉取（超时 8 秒）并返回结果，同时继续附带本平台的汇总流量响应头。
   * **自研 Base64：** 输出标准 Base64 编码的 URI 列表（适配 v2rayN、Shadowrocket 等）。
   * **自研 Clash / Mihomo：** 输出标准 YAML，完整支持 VLESS Reality、Hysteria2、TUIC、VMess、Trojan、SS 等 Mihomo 字段；套用 `settings` 中的自定义 Clash 模板，未配置时使用内置轻量通用分流模板（包含 `节点选择`、`国内直连`、`兜底匹配`）。
   * **自研 Sing-Box（严格适配 1.12+ 规范）：** 输出标准 JSON；使用新版 `route.rules` 动作字段（如 `action: "sniff"`、`action: "hijack-dns"`、`action: "reject"`）以及远程二进制规则集 `rule_set`（`.srs`），**禁止使用 1.12 已废弃的本地 `geosite`/`geoip` 规则字段及 `block`/`dns` 出站类型**；支持后台自定义 JSON 骨架覆盖。
   * **自研 Surge / Loon：** 输出对应客户端格式的节点段与基础托管分组头。
7. **响应头聚合输出：**
   * 累加组内所有启用机场的 `upload`、`download`、`total`，取最早的有效非零 `expire`，生成标准响应头：`Subscription-Userinfo: upload=...; download=...; total=...; expire=...`。
   * 附加 `Content-Disposition: attachment; filename*=UTF-8''{urlencode(订阅组名)}` 与 `Profile-Update-Interval: 24`。

### 5.3 统一中间节点数据契约（供解析器与各生成器对齐）
所有上游源解析后均应归一化为以下结构，确保任意来源都能无损转换为全平台格式：

```json
{
  "name": "原始节点名称",
  "protocol": "vless | vmess | trojan | ss | hysteria2 | tuic | anytls",
  "server": "example.com",
  "port": 443,
  "raw_uri": "原始分享链接（若上游为 YAML/JSON 则反推生成标准 URI）",
  "auth": {
    "uuid": "...",
    "password": "...",
    "method": "...",
    "flow": "xtls-rprx-vision",
    "alterId": 0,
    "cipher": "auto"
  },
  "transport": {
    "type": "tcp | ws | grpc | httpupgrade | xhttp",
    "path": "/",
    "host": "",
    "serviceName": ""
  },
  "tls": {
    "enabled": true,
    "sni": "example.com",
    "alpn": ["h2", "http/1.1"],
    "fingerprint": "chrome",
    "insecure": false,
    "reality": {
      "enabled": false,
      "publicKey": "",
      "shortId": ""
    }
  },
  "extra": {
    "obfs": "",
    "obfsPassword": "",
    "congestionControl": "bbr",
    "upMbps": 0,
    "downMbps": 0
  }
}
```

---

## 6. REST API 接口契约

所有 `/api/*` 响应统一返回 JSON：`{ "ok": true, "data": ... }` 或 `{ "ok": false, "error": "错误描述" }`。

| 方法与路径 | 鉴权 | 请求体 / 查询参数 | 返回说明 |
| :--- | :---: | :--- | :--- |
| `POST /api/auth/login` | 无 | `{ "password": "..." }` | 校验成功返回 `{ "ok": true }` 并写 Cookie |
| `POST /api/auth/logout` | Cookie | 无 | 清除会话 Cookie |
| `GET /api/auth/status` | 无 | 无 | `{ "ok": true, "data": { "authenticated": true/false } }` |
| `GET /api/admin/subs` | Cookie | 无 | 返回全部机场源列表（含流量、到期、节点数、报错） |
| `POST /api/admin/subs` | Cookie | `{ "name", "url", "user_agent" }` | 创建机场源（支持创建后自动触发首次拉取） |
| `PUT /api/admin/subs/:id` | Cookie | `{ "name", "url", "user_agent", "enabled" }` | 更新机场配置 |
| `DELETE /api/admin/subs/:id` | Cookie | 无 | 删除机场源并级联清理订阅组关联项 |
| `POST /api/admin/subs/:id/fetch` | Cookie | 无 | 立即回源拉取，更新 D1 流量与节点数并返回最新状态 |
| `GET /api/admin/nodes` | Cookie | 无 | 返回全部手动单节点列表 |
| `POST /api/admin/nodes` | Cookie | `{ "raw_text": "多行URI或Base64文本" }` | 批量解析入库，返回 `{ "imported", "skipped", "nodes" }` |
| `PUT /api/admin/nodes/:id` | Cookie | `{ "name", "raw_uri", "enabled" }` | 更新单节点 |
| `DELETE /api/admin/nodes/:id` | Cookie | 无 | 删除单节点并级联清理订阅组关联项 |
| `GET /api/admin/groups` | Cookie | 无 | 返回全部订阅组（附带包含的 `items` 数组与汇总统计） |
| `POST /api/admin/groups` | Cookie | `{ "name", "converter_mode", "external_backend", "external_config", "cache_ttl", "items": [{ "item_type", "item_id", "sort_order" }] }` | 创建订阅组并生成随机 `token` |
| `PUT /api/admin/groups/:id` | Cookie | 同上（外加 `enabled`） | 全量更新订阅组设置及包含项排序 |
| `DELETE /api/admin/groups/:id` | Cookie | 无 | 删除订阅组 |
| `POST /api/admin/groups/:id/reset-token` | Cookie | 无 | 生成新 `token` 并返回 |
| `POST /api/admin/converter/check` | Cookie | `{ "backend_url": "https://..." }` | 请求外部后端 `/version`，返回 `{ "reachable", "version" }` |
| `GET /api/admin/settings` | Cookie | 无 | 获取自定义 Clash/Sing-Box 模板与默认外部后端配置 |
| `PUT /api/admin/settings` | Cookie | `{ "clash_template", "singbox_template", "default_external_backend" }` | 保存全局设置 |
| `GET /sub/:token` | Token | `?target=&refresh=&raw=` | 返回对应客户端配置纯文本 + 汇总流量响应头 |

---

## 7. 前端 UI/UX 设计规范（极简清透现代卡片风）

### 7.1 视觉系统
* **浅色默认主题：** 画布采用暖中性雾米色 `#F2F2EC`；卡片为半透明毛玻璃（`#FBFBF7` 叠 62% 白 + 16px 背景模糊）配 `1px` 发丝描边与 `22px` 圆角，悬停轻微上浮。主操作色为鼠尾草绿 `#44775A`，健康/启用态 `#4F8F5F`，告警/异常态 `#B34B40`；次要文字 `#6D6B61` 对画布与面板的对比度均达到 WCAG AA（4.5:1）以上。
* **夜间护眼模式：** 顶栏提供一键切换按钮，深墨底色 `#1A1A17` 配 `#232320` 卡片，保持低对比柔和观感。
* **统一图标与焦点态：** 所有操作按钮使用内置 16px 线性图标集（`AppIcon.vue`，1.5 描边、`currentColor` 跟随文字色），键盘聚焦时显示 2px 品牌色描边，复选框统一使用品牌绿 `accent-color`，全局不出现浏览器默认蓝色。
* **响应式布局：** 桌面端双列/三列卡片网格，移动端自动单列流式排版；顶部导航始终保持单行，窄屏时标签横向滚动，便于手机端直接复制或扫码。

### 7.2 导航与核心视图
顶部为悬浮半透明磨砂玻璃导航栏，居中展示四个胶囊标签（**订阅组**、**机场源**、**单节点**、**设置**），右侧放置明暗切换图标与退出图标按钮。每个页面顶部统一使用 `PageHeader` 组件：左侧为大标题 + 现状摘要（数量统计，等宽数字），右侧为页面级主操作按钮。

1. **订阅组页（默认首页）：**
   * 每张卡片正面仅保留高频操作：顶部显示组名、启停开关与「更多」菜单按钮；组名下方显示“含 X 个机场 · Y 个单节点”与引擎徽章（`内置引擎` / `第三方`）；底部操作栏提供**格式下拉框（自动 / Clash / Sing-Box / Quantumult X / Base64 / Surge / Loon）+ 一键复制链接 + 二维码弹窗**。
   * 「更多」菜单收纳编辑订阅组、重置 Token、删除订阅组、一键导入 Clash 与关闭菜单；点击菜单外部、按 Esc 或点击「关闭菜单」均可直接收起。
   * 页面提供按组名或 Token 过滤的搜索框，删除订阅组需在确认弹窗中输入组名。
2. **机场源页：**
   * 卡片展示机场名称、启停开关、节点总数与剩余天数、细长圆角流量消耗进度条（显示 `已用 / 总量`）以及上次同步时间。
   * 底部图标栏提供单源“立即刷新”“编辑”“删除”；若 `last_error` 非空，卡片内以柔和浅红提示条显示原因（最多两行，完整内容放在悬浮标题）。
   * 页面提供按名称或链接过滤的搜索框，支持勾选、全选与一键批量删除，删除单个机场源需输入名称确认。
3. **单节点页：**
   * 顶部醒目放置“批量粘贴导入”按钮；下方为清爽紧凑的条目列表。
   * 条目左侧为复选框，中间以淡色胶囊区分协议类型（如 `VLESS` 品牌绿、`HY2` 浅红、`Trojan` 浅绿、`SS` 中性灰）并显示原始节点名，右侧提供启停、编辑与删除图标按钮；窄屏时操作区自动换到第二行，节点名不再被挤压。
   * 页面提供按名称或链接过滤的搜索框与按协议筛选的圆角标签（含计数），支持勾选、全选与一键批量删除。
4. **系统设置页：**
   * 以折叠卡片管理“默认第三方转换后端”“自定义 Clash 规则模板”“自定义 Sing-Box 1.12+ 规则模板”“Telegram 订阅播报”四段配置。
   * 每一段独立追踪修改状态：改动后标题右侧出现脏点与「未保存」字样，展开时提供「保存本段」按钮，只提交该段字段。
   * 页面级「保存设置」提交全部改动；存在未保存修改时底部弹出固定保存条，高亮保存按钮，切换页面前弹出确认弹窗，刷新页面前触发浏览器原生离开提醒。
   * 每个模板区域右上角提供“恢复内置默认”按钮，回填默认内容需经确认弹窗确认后生效。

---

## 8. 推荐开发里程碑

1. **阶段一：底座与鉴权闭环** — 初始化 Vite + Vue 3 + Tailwind + Wrangler 配置，执行本地 D1 建表，打通 `functions/_middleware.js` 伪装路由与单密码 Cookie 登录。
2. **阶段二：后台管理 CRUD** — 完成机场源、单节点批量导入、订阅组编排后端接口及清透卡片风前端界面。
3. **阶段三：核心聚合与全平台转换引擎** — 完成防 1101 并发拉取器、异构协议解析器、原样合并与重名兜底，实现 Base64 / Clash / Sing-Box 1.12+ / Surge / Loon 生成与第三方后端桥接。
4. **阶段四：本地实机验收与线上部署** — 在 Windows 本地接入真实机场和单节点，逐一用各客户端导入验证连通性，确认无误后推送部署至 Cloudflare。

---

## 9. Windows 本地开发、测试与部署清单

### 9.1 Windows 本地联调命令（PowerShell）
```powershell
# 1. 环境前置：Node.js v20+ LTS & Git
npm install

# 2. 复制并配置本地环境变量 (.dev.vars 不提交 Git)
Copy-Item .dev.vars.example .dev.vars

# 3. 初始化本地模拟 D1 数据库
npx wrangler d1 execute sub-db --local --file=./migrations/0001_init.sql

# 4. 构建前端并启动 Cloudflare Pages 本地全栈环境
npm run build
npx wrangler pages dev dist --d1 DB=sub-db --port 8788
```
*(前端调优阶段可另开终端运行 `npm run dev`，在 `vite.config.js` 中将 `/api` 和 `/sub` 代理至 `http://127.0.0.1:8788` 实现热更新。)*

### 9.2 上线前必测验收清单
- [ ] **伪装与鉴权：** 访问 `/` 返回伪装页；未登录请求 `/api/admin/groups` 返回 `401`；密码错误延迟返回 `401`；登录成功后刷新页面保持登录态。
- [ ] **机场与单节点导入：** 录入 2 个以上真实机场，点击刷新准确显示流量、到期日与节点数；批量粘贴多协议单节点与 Base64 文本均可正常拆条入库。
- [ ] **防 1101 容错：** 故意混入一个不可达/超时的假机场链接，请求 `/sub/:token` 验证 5 秒左右仍能正常返回其余有效节点，不出现 500 或 1101 报错。
- [ ] **原样透传与重名兜底：** 构造两个完全同名节点，验证 Base64 保持原样不改名，Clash / Sing-Box 自动为第二个追加 ` #2`。
- [ ] **全平台实机导入：** 将订阅组链接实际导入 **Clash Verge / Mihomo、Sing-Box (1.12+)、v2rayN**（及可选 Surge/Loon），确认配置文件零报错加载且代理连通、国内外分流正常、客户端正确显示汇总流量。
- [ ] **第三方转换模式：** 为订阅组切换第三方 Subconverter 后端，点击测活通过后验证客户端正常拉取。

### 9.3 部署至 Cloudflare Pages 生产环境
```powershell
# 1. 登录 Cloudflare 并创建线上正式 D1 数据库（将返回的 database_id 写入 wrangler.toml）
npx wrangler login
npx wrangler d1 create sub-db

# 2. 在线上 D1 执行初始化建表
npx wrangler d1 execute sub-db --remote --file=./migrations/0001_init.sql
```
随后完成控制台最后四步配置：
1. 将代码推送至个人私有 GitHub 仓库（确认 `.dev.vars` 已被 `.gitignore` 忽略）。
2. 在 Cloudflare 控制台 **Workers & Pages → Create → Pages → Connect to Git** 绑定仓库，构建命令填 `npm run build`，输出目录填 `dist`。
3. 部署后进入 **Settings → Functions → D1 database bindings**，添加变量名 `DB` 并绑定至 `sub-db`。
4. 进入 **Settings → Environment variables** 配置 `ADMIN_PASSWORD`、`ADMIN_PATH`（强烈建议改为自定义私有路径）及可选 `REDIRECT_URL`，触发一次 **Retry deployment** 并绑定个人域名即可使用。