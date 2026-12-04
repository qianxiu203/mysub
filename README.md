# cf-sub-hub

基于 **Cloudflare Pages + D1** 的个人节点聚合与全平台订阅分发平台。

把多个机场订阅与手工单节点聚合到一个订阅组，生成一条可分发链接，按客户端 User-Agent 自动输出对应格式：Clash / Sing-Box / Base64 / Surge / Loon。

后台入口默认 `/admin`，其余路径按配置 302 跳转到指定地址（未配置时返回内置伪装页），管理界面不暴露在搜索引擎索引中。

## 核心能力

- **多来源聚合**：机场订阅（远程 URL，可指定 User-Agent）+ 手工单节点（批量粘贴 URI），按订阅组合并输出。
- **UA 自动兜底**：上游对配置的 User-Agent 返回错误状态码时，自动换 `v2rayN/6.45` 重试一次；成功后把可用的 UA 写回该机场源，后续拉取直接使用。超时与网络异常不重试，避免拖慢订阅响应。
- **协议解析**：vless、vmess、trojan、ss、hysteria2 / hy2、tuic、anytls 的 URI 解析与反向生成。
- **上游格式兼容**：Base64 订阅文本、Clash / Mihomo YAML、Sing-Box JSON、逐行 URI，均可导入为节点。
- **多目标输出**：Clash、Mihomo、Stash、Sing-Box、Surge、Loon、Base64（v2ray）按 UA 自动识别，也可手动指定。
- **缓存与降级**：上游结果按订阅组 TTL 写入 Cloudflare Cache；上游超时或失效时回落到过期快照，单个来源失败不阻断整组输出。
- **流量统计**：聚合各上游 `Subscription-Userinfo`，输出 `Subscription-Userinfo` 响应头。
- **模板可定制**：内置 Clash / Sing-Box 规则模板，支持在设置页覆盖，支持 `{{PROXIES}}`、`{{PROXY_NAMES}}`、`{{RULES}}`、`{{OUTBOUNDS}}` 等占位符。
- **第三方转换桥接**：可把订阅链接交给外部 Subconverter 后端生成，附带连通性测活。
- **访问保护**：密码登录 + HttpOnly 会话 Cookie；签名密钥可由密码派生。
- **未授权路径跳转**：未匹配路径按配置 302 跳转到指定地址，未配置跳转地址时返回内置伪装页；平台不抓取远程页面 HTML。
- **批量清理**：机场源与单节点支持勾选、全选与一键批量删除，删除时同步清理订阅组内的引用。
- **防丢设置**：设置页按分区追踪修改，分区标题出现脏点并可「保存本段」；页面级保存条高亮保存按钮，切换页面或刷新前会二次确认。
- **卡片操作菜单**：订阅组卡片的操作菜单支持点击外部、按 Esc 或「关闭菜单」直接收起。
- **统一自绘弹窗**：删除、重置 Token、放弃修改等操作统一使用页面自绘的确认弹窗（可要求输入名称确认），与整体风格一致；缺失名称时确认按钮保持禁用。
- **列表检索**：订阅组、机场源、单节点三页均提供搜索框，单节点页额外提供按协议筛选的圆角标签（含计数）。
- **图标化与移动端收敛**：所有操作按钮使用统一线性图标集，顶部导航在窄屏保持单行、标签横向滚动，节点名在手机上不再被操作按钮挤掉。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3、Vite 7、Tailwind CSS v4 |
| 边缘运行时 | Cloudflare Pages Functions（ESM） |
| 数据库 | Cloudflare D1（SQLite） |
| 依赖 | js-yaml 4、qrcode、wrangler 4、Playwright |

## 目录结构

```
cf-sub-hub/
├── functions/              # Pages Functions 边缘代码
│   ├── _middleware.js      # 路由分流：后台 / API / 订阅 / 伪装页
│   ├── api/
│   │   ├── auth/           # 登录、登出、会话状态
│   │   └── admin/          # 订阅源、节点、订阅组、设置、转换后端测活
│   ├── lib/                # 解析、鉴权、缓存、模板、生成器
│   │   └── generators/     # clash / singbox / surge_loon / base64
│   └── sub/[token].js      # 订阅分发主流程
├── migrations/0001_init.sql# D1 表结构
├── scripts/                # 接口与浏览器端到端验收脚本
├── src/                    # 前端源码（Vue SFC）
├── index.html
├── vite.config.js
└── wrangler.toml
```

数据库表：`subscriptions`、`nodes`、`groups`、`group_items`、`settings`。

## 本地开发（Windows）

```bash
npm install

# 准备本地环境变量
copy .dev.vars.example .dev.vars
# 编辑 .dev.vars，至少设置 ADMIN_PASSWORD

# 初始化本地 D1（使用 wrangler.toml 中的绑定）
npm run db:init

# 构建并启动 Pages 本地服务器（含 D1 绑定，端口 8788）
npm run pages:dev
```

启动后：

- 后台：`http://127.0.0.1:8788/admin`
- 伪装页：`http://127.0.0.1:8788/`

> `wrangler pages dev` 需要通过 `wrangler.toml` 读取 D1 绑定，因此**不要**再追加 `--d1 DB=sub-db` 参数；该参数会创建另一份独立的空数据库，导致 `no such table` 报错。

## 环境变量

通过 Cloudflare Pages 的 Settings → Environment variables 配置，或本地写入 `.dev.vars`（该文件已被 Git 忽略）。

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `ADMIN_PASSWORD` | 是 | — | 后台登录密码 |
| `ADMIN_PATH` | 否 | `/admin` | 后台入口路径，生产建议改为随机串 |
| `AUTH_SECRET` | 否 | 由密码派生 | Cookie HMAC 签名密钥 |
| `REDIRECT_URL` | 否 | 内置伪装页 | 未授权路径的 302 跳转目标，必须是 http/https 绝对地址 |

## 部署到 Cloudflare Pages

1. 创建 D1 数据库并记录真实 ID：

   ```bash
   npx wrangler d1 create sub-db
   ```

2. 把返回的 `database_id` 填入 `wrangler.toml`，并把 `database_name` 改成你的实际库名。

3. 初始化线上数据库：

   ```bash
   npm run db:init:remote
   ```

4. 在 Cloudflare Pages 连接本仓库：

   - 构建命令：`npm run build`
   - 输出目录：`dist`
   - Node 版本：18 或更高

5. 在 Pages 项目中配置 `ADMIN_PASSWORD`、`ADMIN_PATH` 等环境变量。

## 接口一览

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/auth/status` | 查询登录状态 |
| `POST /api/auth/login` | 登录 |
| `POST /api/auth/logout` | 登出 |
| `GET /api/admin/subs` | 订阅源列表 |
| `POST /api/admin/subs` | 新增订阅源（自动拉取一次） |
| `PUT /api/admin/subs/:id` | 更新订阅源 |
| `DELETE /api/admin/subs/:id` | 删除订阅源 |
| `POST /api/admin/subs/batch-delete` | 批量删除订阅源（`{"ids":[1,2]}`，单批最多 100 条） |
| `POST /api/admin/subs/:id/fetch` | 立即重新拉取订阅源 |
| `GET /api/admin/nodes` | 节点列表 |
| `POST /api/admin/nodes` | 批量导入节点 |
| `PUT /api/admin/nodes/:id` | 更新节点 |
| `DELETE /api/admin/nodes/:id` | 删除节点 |
| `POST /api/admin/nodes/batch-delete` | 批量删除单节点（`{"ids":[1,2]}`，单批最多 100 条） |
| `GET /api/admin/groups` | 订阅组列表（含统计） |
| `POST /api/admin/groups` | 新建订阅组 |
| `PUT /api/admin/groups/:id` | 更新订阅组 |
| `DELETE /api/admin/groups/:id` | 删除订阅组 |
| `POST /api/admin/groups/:id/reset-token` | 重置订阅 Token |
| `GET /api/admin/settings` | 读取设置 |
| `PUT /api/admin/settings` | 保存设置 |
| `POST /api/admin/converter/check` | 第三方转换后端测活 |
| `GET /sub/:token` | 订阅分发（支持 `target`、`refresh=1`、`raw=1`） |

`/api/admin/*` 需要已登录会话；`/sub/:token` 公开访问，凭 Token 授权。

## 验收脚本

```bash
# 先启动 npm run pages:dev
npm run verify:api      # 124 项接口断言
npm run verify:browser  # 103 项浏览器端到端断言（首次需 npx playwright install chromium）
```

可用环境变量：`CF_SUB_BASE`（默认 `http://127.0.0.1:8788`）、`CF_SUB_PASSWORD`（默认 `local-dev-password`）。

浏览器脚本覆盖桌面 1440×900 与移动端 390×844 两个视口，包含登录、空状态、导入、编辑、批量删除、模板保存、未保存提醒、二维码、主题切换、Token 重置等完整交互。

## 安全说明

- `.dev.vars` 含明文密码，已被 Git 忽略，请勿提交。
- `wrangler.toml` 中的 `database_id` 已绑定线上 D1 库 `sub-db`（`87f8021c-5178-45dd-b77d-4d45b85a8d17`）；换库或新建库时需要同步更新。
- 订阅 Token 为 32 位随机字符串，重置后旧链接立即失效。
- 伪装页不含代理、订阅、节点等关键词，避免被索引识别。

## 许可

仅供个人使用。
