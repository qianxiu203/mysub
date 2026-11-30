<script setup>
import { inject, onMounted, ref } from 'vue'
import { api } from '../api/client.js'
import GroupCard from '../components/GroupCard.vue'
import GroupEditorModal from '../components/GroupEditorModal.vue'
import QrCodeModal from '../components/QrCodeModal.vue'

const notify = inject('notify')

const groups = ref([])
const subs = ref([])
const nodes = ref([])
const loading = ref(false)
const editorOpen = ref(false)
const editing = ref(null)
const qrPayload = ref(null)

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

async function resetToken(group) {
  if (!window.confirm(`确认重置「${group.name}」的 Token？旧订阅链接会立即失效。`)) return
  try {
    const result = await api.resetGroupToken(group.id)
    await load()
    notify(`Token 已重置为 ${result.token.slice(0, 8)}…`, 'success')
  } catch (error) {
    notify(error.message, 'error')
  }
}

async function removeGroup(group) {
  if (!window.confirm(`确认删除订阅组「${group.name}」？该操作不可撤销。`)) return
  try {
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
    <header class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold">订阅组</h1>
        <p class="mt-1 text-xs text-muted">组合机场源与单节点，生成各客户端可直接导入的订阅链接。</p>
      </div>
      <button type="button" class="btn btn-primary" @click="openCreate">新建订阅组</button>
    </header>

    <div v-if="loading" class="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-sm text-muted card-shadow">
      正在加载订阅组…
    </div>

    <div v-else-if="!groups.length" class="rounded-2xl border border-dashed border-line bg-surface px-5 py-16 text-center card-shadow">
      <p class="text-sm text-muted">还没有订阅组</p>
      <button type="button" class="btn btn-primary mt-4" @click="openCreate">新建第一个订阅组</button>
    </div>

    <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <GroupCard
        v-for="group in groups"
        :key="group.id"
        :group="group"
        @toggle="toggleGroup(group, $event)"
        @edit="openEdit"
        @reset-token="resetToken"
        @delete="removeGroup"
        @qr="qrPayload = $event"
        @copied="notify('订阅链接已复制到剪贴板', 'success')"
      />
    </div>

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
  </section>
</template>
