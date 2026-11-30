<script setup>
import { inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import NodeImportModal from '../components/NodeImportModal.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'

const notify = inject('notify')

const nodes = ref([])
const loading = ref(false)
const importOpen = ref(false)
const editing = ref(null)
const form = ref({ name: '', raw_uri: '' })
const saving = ref(false)

const protocolStyles = {
  vless: 'bg-brand-soft text-brand',
  vmess: 'bg-amber-soft text-amber-600 dark:text-amber-300',
  trojan: 'bg-ok-soft text-ok',
  hysteria2: 'bg-violet-soft text-violet-600 dark:text-violet-300',
  hy2: 'bg-violet-soft text-violet-600 dark:text-violet-300',
  tuic: 'bg-brand-soft text-brand',
  anytls: 'bg-ok-soft text-ok',
  ss: 'bg-surface-soft text-muted'
}

function protocolClass(protocol) {
  return protocolStyles[String(protocol || '').toLowerCase()] || 'bg-surface-soft text-muted'
}

async function load() {
  loading.value = true
  try {
    nodes.value = await api.listNodes()
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    loading.value = false
  }
}

async function handleImported() {
  importOpen.value = false
  await load()
}

function openEdit(node) {
  editing.value = node
  form.value = { name: node.name, raw_uri: node.raw_uri }
}

async function save() {
  if (saving.value) return
  if (!form.value.name.trim() || !form.value.raw_uri.trim()) {
    notify('请填写节点名称与原始链接', 'error')
    return
  }
  saving.value = true
  try {
    await api.updateNode(editing.value.id, { ...form.value })
    editing.value = null
    await load()
    notify('单节点已更新', 'success')
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    saving.value = false
  }
}

async function toggle(node, enabled) {
  try {
    await api.updateNode(node.id, { enabled })
    await load()
    notify(enabled ? '单节点已启用' : '单节点已停用', 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

async function remove(node) {
  if (!window.confirm(`确认删除单节点「${node.name}」？`)) return
  try {
    await api.deleteNode(node.id)
    await load()
    notify('单节点已删除', 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

onMounted(load)

function onKeydown(event) {
  if (event.key === 'Escape' && editing.value && !saving.value) editing.value = null
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <section class="space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold">单节点</h1>
        <p class="mt-1 text-xs text-muted">手动维护的节点池，原始分享链接会原样保留。</p>
      </div>
      <button type="button" class="btn btn-primary" @click="importOpen = true">批量粘贴导入</button>
    </header>

    <div v-if="loading" class="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-sm text-muted card-shadow">
      正在加载单节点…
    </div>

    <div v-else-if="!nodes.length" class="rounded-2xl border border-dashed border-line bg-surface px-5 py-16 text-center card-shadow">
      <p class="text-sm text-muted">节点池为空</p>
      <button type="button" class="btn btn-primary mt-4" @click="importOpen = true">批量粘贴导入</button>
    </div>

    <ul v-else class="space-y-2">
      <li
        v-for="node in nodes"
        :key="node.id"
        class="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 transition hover:shadow-md card-shadow"
      >
        <span
          class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium uppercase"
          :class="protocolClass(node.protocol)"
        >
          {{ node.protocol || 'unknown' }}
        </span>
        <span class="min-w-0 flex-1 truncate text-sm" :title="node.name">{{ node.name }}</span>
        <div class="flex shrink-0 items-center gap-2">
          <ToggleSwitch
            :model-value="Number(node.enabled) === 1"
            :label="`启用单节点 ${node.name}`"
            @update:model-value="toggle(node, $event)"
          />
          <button type="button" class="btn btn-ghost" @click="openEdit(node)">编辑</button>
          <button type="button" class="btn btn-danger" @click="remove(node)">删除</button>
        </div>
      </li>
    </ul>

    <NodeImportModal
      v-if="importOpen"
      @close="importOpen = false"
      @imported="handleImported"
    />

    <div
      v-if="editing"
      class="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="editing = null"
    >
      <div class="w-full max-w-lg rounded-t-2xl border border-line bg-surface p-5 sm:rounded-2xl card-shadow">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">编辑单节点</h2>
          <button type="button" class="btn btn-ghost px-2 py-1" @click="editing = null">✕</button>
        </div>

        <div class="mt-4 space-y-3">
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">节点名称</span>
            <input v-model="form.name" class="field" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">原始分享链接</span>
            <textarea v-model="form.raw_uri" class="field scroll-thin min-h-28 resize-y font-mono text-xs" spellcheck="false" />
          </label>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="btn btn-ghost" @click="editing = null">取消</button>
          <button type="button" class="btn btn-primary" :disabled="saving" @click="save">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>
