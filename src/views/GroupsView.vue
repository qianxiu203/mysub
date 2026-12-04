<script setup>
import { computed, inject, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import AppIcon from '../components/AppIcon.vue'
import ConfirmModal from '../components/ConfirmModal.vue'
import GroupCard from '../components/GroupCard.vue'
import GroupEditorModal from '../components/GroupEditorModal.vue'
import PageHeader from '../components/PageHeader.vue'
import QrCodeModal from '../components/QrCodeModal.vue'
import SearchField from '../components/SearchField.vue'

const notify = inject('notify')

const groups = ref([])
const subs = ref([])
const nodes = ref([])
const loading = ref(false)
const editorOpen = ref(false)
const editing = ref(null)
const qrPayload = ref(null)
const keyword = ref('')
const pending = ref(null)

const summary = computed(() => {
  const total = groups.value.reduce((sum, group) => sum + Number(group.stats?.node_count || 0), 0)
  const stopped = groups.value.filter((group) => Number(group.enabled) !== 1).length
  return `${groups.value.length} 个订阅组 · 共 ${total} 个节点 · ${stopped} 个已停用`
})

const filteredGroups = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) return groups.value
  return groups.value.filter(
    (group) =>
      String(group.name || '').toLowerCase().includes(query) ||
      String(group.token || '').toLowerCase().includes(query)
  )
})

async function load() {
  loading.value = true
  try {
    const [groupData, subData, nodeData] = await Promise.all([
      api.listGroups(),
      api.listSubs(),
      api.listNodes()
    ])
    groups.value = groupData
    subs.value = subData
    nodes.value = nodeData
  } catch (error) {
    notify(error.message, 'error')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editing.value = null
  editorOpen.value = true
}

function openEdit(group) {
  editing.value = group
  editorOpen.value = true
}

async function toggleGroup(group, enabled) {
  try {
    await api.updateGroup(group.id, { enabled })
    await load()
    notify(enabled ? '订阅组已启用' : '订阅组已停用', 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

function askResetToken(group) {
  pending.value = { type: 'reset-token', group }
}

function askRemoveGroup(group) {
  pending.value = { type: 'delete', group }
}

function closeConfirm() {
  pending.value = null
}

async function runConfirm() {
  const action = pending.value
  if (!action) return
  const group = action.group
  pending.value = null
  try {
    if (action.type === 'reset-token') {
      const result = await api.resetGroupToken(group.id)
      await load()
      notify(`Token 已重置为 ${result.token.slice(0, 8)}…`, 'success')
      return
    }
    await api.deleteGroup(group.id)
    await load()
    notify('订阅组已删除', 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

async function handleSaved() {
  const wasEdit = !!editing.value
  editorOpen.value = false
  await load()
  notify(wasEdit ? '订阅组已更新' : '订阅组已创建', 'success')
}

onMounted(load)
</script>

<template>
  <section class="space-y-5">
    <PageHeader title="订阅组" :summary="summary">
      <template #actions>
        <button type="button" class="btn btn-primary" @click="openCreate">
          <AppIcon name="plus" :size="15" />
          新建订阅组
        </button>
      </template>
    </PageHeader>

    <div v-if="loading" class="glass-panel rounded-[1.375rem] px-5 py-10 text-center text-sm text-muted">
      正在加载订阅组…
    </div>

    <div v-else-if="!groups.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-16 text-center">
      <p class="text-sm text-muted">还没有订阅组</p>
      <button type="button" class="btn btn-primary mt-4" @click="openCreate">新建第一个订阅组</button>
    </div>

    <template v-else>
      <SearchField v-model="keyword" placeholder="搜索订阅组名称或 Token" />

      <div v-if="!filteredGroups.length" class="glass-panel glass-panel-dashed rounded-[1.375rem] px-5 py-10 text-center">
        <p class="text-sm text-muted">没有匹配「{{ keyword }}」的订阅组</p>
      </div>

      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <GroupCard
          v-for="group in filteredGroups"
          :key="group.id"
          :group="group"
          @toggle="toggleGroup(group, $event)"
          @edit="openEdit"
          @reset-token="askResetToken"
          @delete="askRemoveGroup"
          @qr="qrPayload = $event"
          @copied="notify('订阅链接已复制到剪贴板', 'success')"
        />
      </div>
    </template>

    <GroupEditorModal
      v-if="editorOpen"
      :group="editing"
      :subs="subs"
      :nodes="nodes"
      @close="editorOpen = false"
      @saved="handleSaved"
    />

    <QrCodeModal
      v-if="qrPayload"
      :link="qrPayload.link"
      :title="`${qrPayload.group.name} · 订阅二维码`"
      @close="qrPayload = null"
    />

    <ConfirmModal
      :open="!!pending"
      :title="pending?.type === 'reset-token' ? '重置订阅 Token' : '删除订阅组'"
      :message="
        pending?.type === 'reset-token'
          ? `重置「${pending?.group?.name}」的 Token 后，旧的订阅链接会立即失效，需要重新分发。`
          : `删除「${pending?.group?.name}」后无法恢复，该组内的机场源与单节点引用会一并移除。`
      "
      :detail="pending?.type === 'reset-token' ? ['旧链接立即失效', '已分发的客户端需要重新导入'] : []"
      :require-text="pending?.type === 'delete' ? pending?.group?.name : ''"
      :confirm-text="pending?.type === 'reset-token' ? '重置 Token' : '删除订阅组'"
      @cancel="closeConfirm"
      @confirm="runConfirm"
    />
  </section>
</template>
