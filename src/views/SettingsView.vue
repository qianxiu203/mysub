<script setup>
import { inject, onMounted, ref } from 'vue'
import { api } from '../api/client.js'

const notify = inject('notify')

const loading = ref(false)
const saving = ref(false)
const checking = ref(false)
const checkResult = ref(null)
const openSection = ref('backend')

const settings = ref({
  clash_template: '',
  singbox_template: '',
  default_external_backend: ''
})
const defaults = ref({ clash_template: '', singbox_template: '' })

async function load() {
  loading.value = true
  try {
    const data = await api.getSettings()
    settings.value = {
      clash_template: data.clash_template || '',
      singbox_template: data.singbox_template || '',
      default_external_backend: data.default_external_backend || ''
    }
    defaults.value = data.defaults || { clash_template: '', singbox_template: '' }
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

const sections = [
  { key: 'backend', title: '默认第三方转换后端' },
  { key: 'clash', title: '自定义 Clash 规则模板', field: 'clash_template' },
  { key: 'singbox', title: '自定义 Sing-Box 1.12+ 规则模板', field: 'singbox_template' }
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

    <div v-if="loading" class="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-sm text-muted card-shadow">
      正在加载设置…
    </div>

    <div v-else class="space-y-3">
      <article
        v-for="section in sections"
        :key="section.key"
        class="overflow-hidden rounded-2xl border border-line bg-surface card-shadow"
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
              <div class="flex gap-2">
                <input
                  v-model="settings.default_external_backend"
                  class="field"
                  placeholder="https://sub.example.com"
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
              新建订阅组选择「第三方转换后端」时，会自动继承此处配置的地址。
            </p>
          </template>

          <template v-else>
            <div class="mb-1.5 flex items-center justify-between">
              <span class="text-xs font-medium text-muted">模板内容</span>
              <button
                type="button"
                class="btn btn-ghost px-2 py-1 text-xs"
                @click="settings[section.field] = defaults[section.field] || ''"
              >
                恢复内置默认
              </button>
            </div>
            <textarea
              v-model="settings[section.field]"
              class="field scroll-thin min-h-64 resize-y font-mono text-xs leading-relaxed"
              spellcheck="false"
            />
            <p class="mt-2 text-[11px] leading-relaxed text-muted">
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
