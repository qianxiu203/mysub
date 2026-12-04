<script setup>
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import AppIcon from '../components/AppIcon.vue'
import ConfirmModal from '../components/ConfirmModal.vue'
import PageHeader from '../components/PageHeader.vue'
import SearchField from '../components/SearchField.vue'
import SelectionToolbar from '../components/SelectionToolbar.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'

const notify = inject('notify')

const subs = ref([])
const loading = ref(false)
const formOpen = ref(false)
const editing = ref(null)
const form = ref({ name: '', url: '', user_agent: '' })
const saving = ref(false)
const refreshing = ref(0)
const selectedIds = ref([])
const batchDeleting = ref(false)
const keyword = ref('')
const pending = ref(null)

const selectedCount = computed(() => selectedIds.value.length)

const summary = computed(() => {
  const nodes = subs.value.reduce((sum, sub) => sum + Number(sub.node_count || 0), 0)
  const stopped = subs.value.filter((sub) => Number(sub.enabled) !== 1).length
  return `${subs.value.length} 个机场源 · 共 ${nodes} 个节点 · ${stopped} 个已停用`
})

const filteredSubs = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) return subs.value
  return subs.value.filter(
    (sub) =>
      String(sub.name || '').toLowerCase().includes(query) ||
      String(sub.url || '').toLowerCase().includes(query)
  )
})

function formatBytes(value) {
  const bytes = Number(value || 0)
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let index = 0
  let size = bytes
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toFixed(size >= 100 || index === 0 ? 0 : 1)} ${units[index]}`
}

function usedRatio(sub) {
  const total = Number(sub.total || 0)
  if (!total) return 0
  const used = Number(sub.upload || 0) + Number(sub.download || 0)
  return Math.min(100, Math.max(0, (used / total) * 100))
}

function remainingDays(sub) {
  const expire = Number(sub.expire || 0)
  if (!expire) return null
  return Math.max(0, Math.ceil((expire * 1000 - Date.now()) / 86400000))
}

function lastSyncText(sub) {
  const stamp = Number(sub.last_fetch_at || 0)
  if (!stamp) return '尚未同步'
  return new Date(stamp * 1000).toLocaleString()
}

async function load() {
  loading.value = true
  try {
    subs.value = await api.listSubs()
    // 刷新后清理已不存在的选中项，避免误删其它条目。
    selectedIds.value = selectedIds.value.filter((id) => subs.value.some((sub) => sub.id === id))
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editing.value = null
  form.value = { name: '', url: '', user_agent: 'clash-verge/v2.0.0' }
  formOpen.value = true
}

function openEdit(sub) {
  editing.value = sub
  form.value = { name: sub.name, url: sub.url, user_agent: sub.user_agent }
  formOpen.value = true
}

async function save() {
  if (saving.value) return
  if (!form.value.name.trim() || !form.value.url.trim()) {
    notify('请填写机场名称与链接', 'error')
    return
  }
  saving.value = true
  try {
    if (editing.value) {
      await api.updateSub(editing.value.id, { ...form.value })
      notify('机场源已更新', 'success')
    } else {
      const result = await api.createSub({ ...form.value })
      if (result && result.warning) {
        notify(`机场源已创建，首次拉取失败：${result.warning}`, 'error')
      } else if (result && result.notice) {
        notify(result.notice, 'success')
      } else {
        notify('机场源已创建并完成首次拉取', 'success')
      }
    }
    formOpen.value = false
    await load()
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    saving.value = false
  }
}

async function toggle(sub, enabled) {
  try {
    await api.updateSub(sub.id, { enabled })
    await load()
    notify(enabled ? '机场源已启用' : '机场源已停用', 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

async function refresh(sub) {
  if (refreshing.value) return
  refreshing.value = sub.id
  try {
    const result = await api.fetchSub(sub.id)
    const stale = result.stale ? '（使用过期快照）' : ''
    const notice = result.notice ? `；${result.notice}` : ''
    notify(`「${sub.name}」已刷新：${result.node_count} 个节点${stale}${notice}`, 'success')
    await load()
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    refreshing.value = 0
  }
}

function askRemove(sub) {
  pending.value = { type: 'single', sub }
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
      const result = await api.batchDeleteSubs(ids)
      clearSelection()
      await load()
      notify(`已删除 ${result.deleted} 个机场源`, 'success')
      return
    }
    await api.deleteSub(action.sub.id)
    await load()
    notify('机场源已删除', 'success')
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
  selectedIds.value = checked ? filteredSubs.value.map((sub) => sub.id) : []
}

function clearSelection() {
  selectedIds.value = []
}

onMounted(load)

function onKeydown(event) {
  if (event.key === 'Escape' && formOpen.value && !saving.value) formOpen.value = false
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
    <PageHeader title="机场源" :summary="summary">
      <template #actions>
        <button type="button" class="btn btn-primary" @click="openCreate">
          <AppIcon name="plus" :size="15" />
          添加机场源
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="glass-panel rounded-[1.375rem] px-5 py-10 text-center text-sm text-muted">
      正在加载机场源…
    </div>

    <div v-else-if="!subs.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-16 text-center">
      <p class="text-sm text-muted">还没有机场源</p>
      <button type="button" class="btn btn-primary mt-4" @click="openCreate">添加第一个机场源</button>
    </div>

    <div v-else class="space-y-4">
      <SearchField v-model="keyword" placeholder="搜索机场源名称或链接" />

      <SelectionToolbar
        :total="filteredSubs.length"
        :selected="selectedCount"
        :busy="batchDeleting"
        @toggle-all="toggleAll"
        @clear="clearSelection"
        @batch-delete="askBatchRemove"
      />

      <div v-if="!filteredSubs.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-10 text-center">
        <p class="text-sm text-muted">没有匹配「{{ keyword }}」的机场源</p>
      </div>

      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <article
          v-for="sub in filteredSubs"
          :key="sub.id"
          class="glass-panel flex flex-col rounded-[1.375rem] p-5 transition duration-200 hover:-translate-y-0.5"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 gap-3">
              <input
                type="checkbox"
                class="mt-1 cursor-pointer"
                data-test="select-sub"
                :aria-label="`选择机场源 ${sub.name}`"
                :checked="isSelected(sub.id)"
                @change="toggleSelect(sub.id, $event.target.checked)"
              />
              <div class="min-w-0">
                <h3 class="truncate text-base font-semibold" :title="sub.name">{{ sub.name }}</h3>
                <p class="mt-1 text-xs text-muted tabular-nums">
                  {{ sub.node_count }} 个节点 · {{ remainingDays(sub) === null ? '长期有效' : `剩余 ${remainingDays(sub)} 天` }}
                </p>
                <p class="mt-0.5 truncate text-[11px] text-muted" :title="`上次同步：${lastSyncText(sub)}`">
                  上次同步 {{ lastSyncText(sub) }}
                </p>
              </div>
            </div>
            <ToggleSwitch
              :model-value="Number(sub.enabled) === 1"
              :label="`启用机场源 ${sub.name}`"
              @update:model-value="toggle(sub, $event)"
            />
          </div>

          <div class="mt-4">
            <div class="flex items-center justify-between text-[11px] text-muted tabular-nums">
              <span>已用 {{ formatBytes(Number(sub.upload || 0) + Number(sub.download || 0)) }} / {{ formatBytes(sub.total) }}</span>
              <span v-if="remainingDays(sub) !== null">剩余 {{ remainingDays(sub) }} 天</span>
            </div>
            <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-line">
              <div
                class="h-full rounded-full transition-all"
                :class="usedRatio(sub) > 90 ? 'bg-warn' : 'bg-ok'"
                :style="{ width: `${usedRatio(sub)}%` }"
              />
            </div>
          </div>

          <p
            v-if="sub.last_error"
            class="mt-3 line-clamp-2 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[11px] leading-relaxed text-warn"
            :title="sub.last_error"
          >
            {{ sub.last_error }}
          </p>

          <div class="mt-auto flex items-center gap-2 border-t border-line pt-4">
            <button
              type="button"
              class="btn btn-ghost px-2"
              :disabled="refreshing === sub.id"
              :title="refreshing === sub.id ? '刷新中…' : '立即刷新'"
              :aria-label="`立即刷新 ${sub.name}`"
              @click="refresh(sub)"
            >
              <AppIcon name="refresh" :size="15" />
            </button>
            <button type="button" class="btn btn-ghost px-2" :title="`编辑 ${sub.name}`" :aria-label="`编辑 ${sub.name}`" @click="openEdit(sub)">
              <AppIcon name="edit" :size="15" />
            </button>
            <button
              type="button"
              class="btn btn-ghost px-2 text-warn"
              :title="`删除 ${sub.name}`"
              :aria-label="`删除 ${sub.name}`"
              @click="askRemove(sub)"
            >
              <AppIcon name="trash" :size="15" />
            </button>
          </div>
        </article>
      </div>
    </div>

    <div
      v-if="formOpen"
      class="fixed inset-0 z-50 flex items-end justify-center bg-[#2b2a24]/45 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      @click.self="formOpen = false"
    >
      <div class="glass-panel-strong w-full max-w-lg rounded-t-[1.375rem] p-5 sm:rounded-[1.375rem]">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">{{ editing ? '编辑机场源' : '添加机场源' }}</h2>
          <button type="button" class="btn btn-ghost px-2 py-1" aria-label="关闭" @click="formOpen = false">
            <AppIcon name="close" :size="15" />
          </button>
        </div>

        <div class="mt-4 space-y-3">
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">机场名称</span>
            <input v-model="form.name" class="field" placeholder="例如：主力机场" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">订阅链接</span>
            <input v-model="form.url" class="field" placeholder="https://example.com/sub" />
          </label>
          <label class="block">
            <span class="mb-1.5 block text-xs font-medium text-muted">自定义 User-Agent</span>
            <input v-model="form.user_agent" class="field" placeholder="clash-verge/v2.0.0" />
          </label>
        </div>

        <div class="mt-5 flex justify-end gap-2">
          <button type="button" class="btn btn-ghost" @click="formOpen = false">取消</button>
          <button type="button" class="btn btn-primary" :disabled="saving" @click="save">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>

    <ConfirmModal
      :open="!!pending"
      :title="pending?.type === 'batch' ? '批量删除机场源' : '删除机场源'"
      :message="
        pending?.type === 'batch'
          ? `确认删除选中的 ${selectedCount} 个机场源？关联订阅组中的引用会同步移除。`
          : `确认删除机场源「${pending?.sub?.name}」？关联订阅组中的引用会同步移除。`
      "
      :detail="pending?.type === 'batch' ? ['订阅组内的引用会一并移除', '该操作不可撤销'] : []"
      :require-text="pending?.type === 'single' ? pending?.sub?.name : ''"
      confirm-text="删除"
      @cancel="closeConfirm"
      @confirm="runConfirm"
    />
  </section>
</template>
