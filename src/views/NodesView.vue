<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import NodeImportModal from '../components/NodeImportModal.vue'
import SelectionToolbar from '../components/SelectionToolbar.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'

const notify = inject('notify')

const nodes = ref([])
const loading = ref(false)
const importOpen = ref(false)
const editing = ref(null)
const form = ref({ name: '', raw_uri: '' })
const saving = ref(false)
const selectedIds = ref([])
const batchDeleting = ref(false)

const selectedCount = computed(() => selectedIds.value.length)

const protocolStyles = {
  vless: 'bg-brand-soft text-brand',
  vmess: 'bg-sand-soft text-sand',
  trojan: 'bg-ok-soft text-ok',
  hysteria2: 'bg-warn-soft text-warn',
  hy2: 'bg-warn-soft text-warn',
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
    // 刷新后清理已不存在的选中项，避免误删其它条目。
    selectedIds.value = selectedIds.value.filter((id) => nodes.value.some((node) => node.id === id))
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

function isSelected(id) {
  return selectedIds.value.includes(id)
}

function toggleSelect(id, checked) {
  const next = new Set(selectedIds.value)
  if (checked) next.add(id)
  else next.delete(id)
  selectedIds.value = [...next]
}

function toggleAll(checked) {
  selectedIds.value = checked ? nodes.value.map((node) => node.id) : []
}

function clearSelection() {
  selectedIds.value = []
}

async function batchRemove() {
  const ids = [...selectedIds.value]
  if (!ids.length) return
  if (!window.confirm(`确认删除选中的 ${ids.length} 个单节点？订阅组中的引用会同步移除。`)) return
  batchDeleting.value = true
  try {
    const result = await api.batchDeleteNodes(ids)
    clearSelection()
    await load()
    notify(`已删除 ${result.deleted} 个单节点`, 'success')
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    batchDeleting.value = false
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

    <div v-if="loading" class="glass-panel rounded-[1.375rem] px-5 py-10 text-center text-sm text-muted">
      正在加载单节点…
    </div>

    <div v-else-if="!nodes.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-16 text-center">
      <p class="text-sm text-muted">节点池为空</p>
      <button type="button" class="btn btn-primary mt-4" @click="importOpen = true">批量粘贴导入</button>
    </div>

    <div v-else class="space-y-3">
      <SelectionToolbar
        :total="nodes.length"
        :selected="selectedCount"
        :busy="batchDeleting"
        @toggle-all="toggleAll"
        @clear="clearSelection"
        @batch-delete="batchRemove"
      />

      <ul class="space-y-2">
        <li
          v-for="node in nodes"
          :key="node.id"
          class="glass-panel flex flex-wrap items-center gap-3 rounded-[1.375rem] px-4 py-3 transition duration-200 hover:-translate-y-0.5"
        >
          <input
            type="checkbox"
            class="shrink-0 cursor-pointer"
            data-test="select-node"
            :aria-label="`选择单节点 ${node.name}`"
            :checked="isSelected(node.id)"
            @change="toggleSelect(node.id, $event.target.checked)"
          />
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
    </div>

    <NodeImportModal
      v-if="importOpen"
      @close="importOpen = false"
      @imported="handleImported"
    />

    <div
      v-if="editing"
      class="fixed inset-0 z-50 flex items-end justify-center bg-[#2b2a24]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="editing = null"
    >
      <div class="glass-panel-strong w-full max-w-lg rounded-t-[1.375rem] p-5 sm:rounded-[1.375rem]">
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
