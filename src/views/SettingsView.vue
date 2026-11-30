<script setup>
import { inject, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import ToggleSwitch from '../components/ToggleSwitch.vue'
import { EXTERNAL_BACKEND_PRESETS, TEMPLATE_PRESETS, findTemplatePreset } from '../constants/presets.js'

const notify = inject('notify')

const loading = ref(false)
const saving = ref(false)
const checking = ref(false)
const checkResult = ref(null)
const testing = ref(false)
const testResult = ref(null)
const showToken = ref(false)
const openSection = ref('backend')

const settings = ref({
  clash_template: '',
  singbox_template: '',
  default_external_backend: '',
  tg_enabled: false,
  tg_bot_token: '',
  tg_chat_id: '',
  tg_notify_invalid: true
})
const defaults = ref({ clash_template: '', singbox_template: '' })

const backendPreset = ref('')
const templatePresets = ref({ clash: '', singbox: '' })

function toBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase())
}

async function load() {
  loading.value = true
  try {
    const data = await api.getSettings()
    settings.value = {
      clash_template: data.clash_template || '',
      singbox_template: data.singbox_template || '',
      default_external_backend: data.default_external_backend || '',
      tg_enabled: toBool(data.tg_enabled, false),
      tg_bot_token: data.tg_bot_token || '',
      tg_chat_id: data.tg_chat_id || '',
      tg_notify_invalid: toBool(data.tg_notify_invalid, true)
    }
    defaults.value = data.defaults || { clash_template: '', singbox_template: '' }
    syncBackendPreset()
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    loading.value = false
  }
}

async function save() {
  if (saving.value) return
  saving.value = true
  try {
    await api.saveSettings({ ...settings.value })
    notify('全局设置已保存', 'success')
    await load()
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    saving.value = false
  }
}

async function checkBackend() {
  if (checking.value) return
  checking.value = true
  checkResult.value = null
  try {
    const result = await api.checkConverter(settings.value.default_external_backend)
    checkResult.value = result.reachable
      ? { ok: true, message: `连通正常，内核版本：${result.version || '未知'}` }
      : { ok: false, message: result.error || '无法连接后端' }
  } catch (error) {
    checkResult.value = { ok: false, message: error.message }
  } finally {
    checking.value = false
  }
}

async function sendTgTest() {
  if (testing.value) return
  testing.value = true
  testResult.value = null
  try {
    const result = await api.tgTest({
      bot_token: settings.value.tg_bot_token,
      chat_id: settings.value.tg_chat_id
    })
    testResult.value = { ok: true, message: result.message || '测试通知已发送' }
  } catch (error) {
    testResult.value = { ok: false, message: error.message }
  } finally {
    testing.value = false
  }
}

// 快捷预设仅负责一键填值，输入框内容始终可以手动修改。
function syncBackendPreset() {
  const value = String(settings.value.default_external_backend || '').trim()
  const match = EXTERNAL_BACKEND_PRESETS.find((item) => item.value === value)
  backendPreset.value = match ? match.value : ''
}

function applyBackendPreset() {
  if (backendPreset.value) settings.value.default_external_backend = backendPreset.value
}

function applyTemplatePreset(key) {
  const preset = findTemplatePreset(key)
  if (preset) settings.value[key === 'clash' ? 'clash_template' : 'singbox_template'] = preset.value
}

const sections = [
  { key: 'backend', title: '默认第三方转换后端' },
  { key: 'clash', title: '自定义 Clash 规则模板', field: 'clash_template' },
  { key: 'singbox', title: '自定义 Sing-Box 1.12+ 规则模板', field: 'singbox_template' },
  { key: 'telegram', title: 'Telegram 订阅播报' }
]

const placeholders = {
  clash: ['{{PROXIES}}', '{{PROXY_NAMES}}', '{{RULES}}'],
  singbox: ['{{OUTBOUNDS}}', '{{RULES}}', '{{RULE_SET}}', '{{FINAL}}']
}

onMounted(load)
</script>

<template>
  <section class="space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold">设置</h1>
        <p class="mt-1 text-xs text-muted">模板留空时使用内置默认配置。</p>
      </div>
      <button type="button" class="btn btn-primary" :disabled="saving || loading" @click="save">
        {{ saving ? '保存中…' : '保存设置' }}
      </button>
    </header>

    <div v-if="loading" class="glass-panel rounded-[1.375rem] px-5 py-10 text-center text-sm text-muted">
      正在加载设置…
    </div>

    <div v-else class="space-y-3">
      <article
        v-for="section in sections"
        :key="section.key"
        class="glass-panel overflow-hidden rounded-[1.375rem]"
      >
        <button
          type="button"
          class="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-medium"
          @click="openSection = openSection === section.key ? '' : section.key"
        >
          <span>{{ section.title }}</span>
          <span class="text-muted">{{ openSection === section.key ? '收起' : '展开' }}</span>
        </button>

        <div v-if="openSection === section.key" class="border-t border-line px-5 py-4">
          <template v-if="section.key === 'backend'">
            <label class="block">
              <span class="mb-1.5 block text-xs font-medium text-muted">后端地址</span>
              <select v-model="backendPreset" class="field mb-2" data-test="settings-backend-preset" @change="applyBackendPreset">
                <option value="">自定义地址</option>
                <option v-for="item in EXTERNAL_BACKEND_PRESETS" :key="item.value" :value="item.value">
                  {{ item.label }}
                </option>
              </select>
              <div class="flex gap-2">
                <input
                  v-model="settings.default_external_backend"
                  class="field"
                  data-test="settings-backend-input"
                  placeholder="https://sub.example.com"
                  @input="syncBackendPreset"
                />
                <button type="button" class="btn btn-ghost" :disabled="checking" @click="checkBackend">
                  {{ checking ? '测活中…' : '测活' }}
                </button>
              </div>
            </label>
            <p v-if="checkResult" class="mt-2 text-xs" :class="checkResult.ok ? 'text-ok' : 'text-warn'">
              {{ checkResult.message }}
            </p>
            <p class="mt-2 text-[11px] leading-relaxed text-muted">
              新建订阅组选择「第三方转换后端」时，会自动继承此处配置的地址；地址支持带或不带尾部 /sub 与 ?，保存时自动标准化。
            </p>
          </template>

          <template v-else-if="section.key === 'telegram'">
            <div class="space-y-4">
              <div class="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface-soft px-4 py-3">
                <div class="min-w-0">
                  <p class="text-xs font-medium">启用订阅播报</p>
                  <p class="mt-0.5 text-[11px] leading-relaxed text-muted">
                    订阅被访问时向 Telegram 推送详细的访问播报，默认关闭。
                  </p>
                </div>
                <div data-test="tg-enabled-switch">
                  <ToggleSwitch
                    v-model="settings.tg_enabled"
                    label="启用 Telegram 订阅播报"
                  />
                </div>
              </div>

              <label class="block">
                <span class="mb-1.5 block text-xs font-medium text-muted">Bot Token</span>
                <div class="flex gap-2">
                  <input
                    v-model="settings.tg_bot_token"
                    class="field"
                    data-test="tg-token-input"
                    :type="showToken ? 'text' : 'password'"
                    placeholder="123456789:AAExxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    autocomplete="off"
                    spellcheck="false"
                  />
                  <button type="button" class="btn btn-ghost" data-test="tg-token-toggle" @click="showToken = !showToken">
                    {{ showToken ? '隐藏' : '显示' }}
                  </button>
                </div>
              </label>

              <label class="block">
                <span class="mb-1.5 block text-xs font-medium text-muted">Chat ID</span>
                <input
                  v-model="settings.tg_chat_id"
                  class="field"
                  data-test="tg-chat-id-input"
                  placeholder="-1001234567890"
                  spellcheck="false"
                />
              </label>

              <div class="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface-soft px-4 py-3">
                <div class="min-w-0">
                  <p class="text-xs font-medium">播报无效 Token 撞库请求</p>
                  <p class="mt-0.5 text-[11px] leading-relaxed text-muted">
                    非法或已停用 Token 的访问请求也会推送到 Telegram，默认开启。
                  </p>
                </div>
                <div data-test="tg-notify-invalid-switch">
                  <ToggleSwitch
                    v-model="settings.tg_notify_invalid"
                    label="播报无效 Token 撞库请求"
                  />
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="btn btn-ghost" data-test="tg-test-button" :disabled="testing" @click="sendTgTest">
                  {{ testing ? '发送中…' : '发送测试通知' }}
                </button>
                <p v-if="testResult" class="text-xs" data-test="tg-test-result" :class="testResult.ok ? 'text-ok' : 'text-warn'">
                  {{ testResult.message }}
                </p>
              </div>

              <p class="text-[11px] leading-relaxed text-muted">
                Token 与 Chat ID 留空时回退读取环境变量 TG_BOT_TOKEN / TG_CHAT_ID；测试通知会实时返回中文结果。
              </p>
            </div>
          </template>

          <template v-else>
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs font-medium text-muted">模板内容</span>
              <div class="flex items-center gap-2">
                <select
                  v-model="templatePresets[section.key]"
                  class="field w-auto py-1 text-xs"
                  :data-test="`template-preset-${section.key}`"
                  @change="applyTemplatePreset(section.key)"
                >
                  <option value="">选择快捷预设</option>
                  <option v-for="item in TEMPLATE_PRESETS" :key="item.key" :value="item.key">
                    {{ item.label }}
                  </option>
                </select>
                <button
                  type="button"
                  class="btn btn-ghost px-2 py-1 text-xs"
                  @click="settings[section.field] = defaults[section.field] || ''"
                >
                  恢复内置默认
                </button>
              </div>
            </div>
            <textarea
              v-model="settings[section.field]"
              class="field scroll-thin min-h-64 resize-y font-mono text-xs leading-relaxed"
              spellcheck="false"
            />
            <p class="mt-2 text-[11px] leading-relaxed text-muted">
              支持粘贴 YAML/JSON 原文，或填写单行远程 YAML/JSON URL（后端自动拉取并缓存，拉取失败自动回退内置默认模板）；支持
              <code class="rounded bg-surface-soft px-1">__ALL_NODES__</code>
              占位符；.ini 规则需在订阅组「第三方转换」模式中使用。
            </p>
            <p class="mt-1 text-[11px] leading-relaxed text-muted">
              可用占位符：<code
                v-for="token in placeholders[section.key]"
                :key="token"
                class="mr-1 rounded bg-surface-soft px-1"
                >{{ token }}</code
              >
            </p>
          </template>
        </div>
      </article>
    </div>
  </section>
</template>
