<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import AppIcon from '../components/AppIcon.vue'
import ConfirmModal from '../components/ConfirmModal.vue'
import NodeImportModal from '../components/NodeImportModal.vue'
import PageHeader from '../components/PageHeader.vue'
import SearchField from '../components/SearchField.vue'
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
const keyword = ref('')
const protocol = ref('')
const pending = ref(null)

const selectedCount = computed(() => selectedIds.value.length)

const summary = computed(() => {
  const stopped = nodes.value.filter((node) => Number(node.enabled) !== 1).length
  return `${nodes.value.length} 个单节点 · ${stopped} 个已停用`
})

// 协议筛选项只列出实际存在的协议，并带上各自数量。
const protocolOptions = computed(() => {
  const counts = new Map()
  for (const node of nodes.value) {
    const key = String(node.protocol || 'unknown').toLowerCase()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
})

const filteredNodes = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  return nodes.value.filter((node) => {
    if (protocol.value && String(node.protocol || '').toLowerCase() !== protocol.value) return false
    if (!query) return true
    return (
      String(node.name || '').toLowerCase().includes(query) ||
      String(node.raw_uri || '').toLowerCase().includes(query)
    )
  })
})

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

function protocolClass(protocolName) {
  return protocolStyles[String(protocolName || '').toLowerCase()] || 'bg-surface-soft text-muted'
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

function askRemove(node) {
  pending.value = { type: 'single', node }
}

function askBatchRemove() {
  if (!selectedIds.value.length) return
  pending.value = { type: 'batch' }
}

function closeConfirm() {
  pending.value = null
}

async function runConfirm() {
  const action = pending.value
  if (!action) return
  pending.value = null
  try {
    if (action.type === 'batch') {
      const ids = [...selectedIds.value]
      batchDeleting.value = true
      const result = await api.batchDeleteNodes(ids)
      clearSelection()
      await load()
      notify(`已删除 ${result.deleted} 个单节点`, 'success')
      return
    }
    await api.deleteNode(action.node.id)
    await load()
    notify('单节点已删除', 'success')
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    batchDeleting.value = false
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
  selectedIds.value = checked ? filteredNodes.value.map((node) => node.id) : []
}

function clearSelection() {
  selectedIds.value = []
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
    <PageHeader title="单节点" :summary="summary">
      <template #actions>
        <button type="button" class="btn btn-primary" @click="importOpen = true">
          <AppIcon name="upload" :size="15" />
          批量粘贴导入
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="glass-panel rounded-[1.375rem] px-5 py-10 text-center text-sm text-muted">
      正在加载单节点…
    </div>

    <div v-else-if="!nodes.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-16 text-center">
      <p class="text-sm text-muted">节点池为空</p>
      <button type="button" class="btn btn-primary mt-4" @click="importOpen = true">批量粘贴导入</button>
    </div>

    <div v-else class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <SearchField v-model="keyword" placeholder="搜索节点名称或链接" />
        <div v-if="protocolOptions.length" class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="chip"
            :class="protocol === '' ? 'chip-active' : ''"
            data-test="protocol-all"
            @click="protocol = ''"
          >
            全部 <span class="tabular-nums">{{ nodes.length }}</span>
          </button>
          <button
            v-for="item in protocolOptions"
            :key="item.value"
            type="button"
            class="chip"
            :class="protocol === item.value ? 'chip-active' : ''"
            :data-test="`protocol-${item.value}`"
            @click="protocol = protocol === item.value ? '' : item.value"
          >
            {{ item.value }} <span class="tabular-nums">{{ item.count }}</span>
          </button>
        </div>
      </div>

      <SelectionToolbar
        :total="filteredNodes.length"
        :selected="selectedCount"
        :busy="batchDeleting"
        @toggle-all="toggleAll"
        @clear="clearSelection"
        @batch-delete="askBatchRemove"
      />

      <div v-if="!filteredNodes.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-10 text-center">
        <p class="text-sm text-muted">没有匹配的单节点</p>
      </div>

      <ul v-else class="space-y-2">
        <li
          v-for="node in filteredNodes"
          :key="node.id"
          class="glass-panel flex flex-wrap items-center gap-3 rounded-[1.375rem] px-4 py-3 transition duration-200 hover:-translate-y-0.5"
        >
          <input
            type="checkbox"
            class="cursor-pointer"
            data-test="select-node"
            :aria-label="`选择单节点 ${node.name}`"
            :checked="isSelected(node.id)"
            @change="toggleSelect(node.id, $event.target.checked)"
          />
          <div class="flex min-w-0 flex-1 items-center gap-2">
            <span
              class="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium uppercase"
              :class="protocolClass(node.protocol)"
            >
              {{ node.protocol || 'unknown' }}
            </span>
            <span class="min-w-0 truncate text-sm" :title="node.name">{{ node.name }}</span>
          </div>
          <div class="ml-auto flex basis-full items-center justify-end gap-2 sm:basis-auto">
            <ToggleSwitch
              :model-value="Number(node.enabled) === 1"
              :label="`启用单节点 ${node.name}`"
              @update:model-value="toggle(node, $event)"
            />
            <button
              type="button"
              class="btn btn-ghost px-2"
              :title="`编辑 ${node.name}`"
              :aria-label="`编辑 ${node.name}`"
              data-test="edit-node"
              @click="openEdit(node)"
            >
              <AppIcon name="edit" :size="15" />
            </button>
            <button
              type="button"
              class="btn btn-ghost px-2 text-warn"
              :title="`删除 ${node.name}`"
              :aria-label="`删除 ${node.name}`"
              data-test="delete-node"
              @click="askRemove(node)"
            >
              <AppIcon name="trash" :size="15" />
            </button>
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
          <button type="button" class="btn btn-ghost px-2 py-1" aria-label="关闭" @click="editing = null">
            <AppIcon name="close" :size="15" />
          </button>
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

    <ConfirmModal
      :open="!!pending"
      :title="pending?.type === 'batch' ? '批量删除单节点' : '删除单节点'"
      :message="
        pending?.type === 'batch'
          ? `确认删除选中的 ${selectedCount} 个单节点？订阅组中的引用会同步移除。`
          : `确认删除单节点「${pending?.node?.name}」？订阅组中的引用会同步移除。`
      "
      :detail="pending?.type === 'batch' ? ['订阅组内的引用会一并移除', '该操作不可撤销'] : []"
      :require-text="pending?.type === 'single' ? pending?.node?.name : ''"
      confirm-text="删除"
      @cancel="closeConfirm"
      @confirm="runConfirm"
    />
  </section>
</template>
