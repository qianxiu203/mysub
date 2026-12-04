<script setup>
import { onMounted, provide, ref } from 'vue'
import NavBar from './components/NavBar.vue'
import ToastNotice from './components/ToastNotice.vue'
import LoginView from './views/LoginView.vue'
import GroupsView from './views/GroupsView.vue'
import SubsView from './views/SubsView.vue'
import NodesView from './views/NodesView.vue'
import SettingsView from './views/SettingsView.vue'
import { api, onUnauthorized } from './api/client.js'

const authenticated = ref(false)
const ready = ref(false)
const view = ref('groups')
const dark = ref(localStorage.getItem('cfsub-theme') === 'dark')
const toasts = ref([])
const saveBarVisible = ref(false)
let toastSeq = 0

const views = {
  groups: GroupsView,
  subs: SubsView,
  nodes: NodesView,
  settings: SettingsView
}

// 视图可注册「离开前检查」对象：canLeave 返回 false 时交由 requestLeave 处理。
const unsavedGuard = ref(null)

provide('registerUnsavedGuard', (guard) => {
  unsavedGuard.value = guard
  return () => {
    if (unsavedGuard.value === guard) unsavedGuard.value = null
  }
})

function switchView(next) {
  if (!views[next]) return
  view.value = next
  unsavedGuard.value = null
}

function requestView(next) {
  if (next === view.value) return
  const guard = unsavedGuard.value
  if (guard && typeof guard.canLeave === 'function' && !guard.canLeave()) {
    if (typeof guard.requestLeave === 'function') guard.requestLeave(next)
    return
  }
  switchView(next)
}

// 设置页确认放弃修改后调用，直接完成跳转。
provide('navigate', (next) => switchView(next))
// 设置页出现未保存修改时通知外层抬高提示条，避开底部保存条。
provide('setSaveBarVisible', (visible) => {
  saveBarVisible.value = Boolean(visible)
})

function applyTheme() {
  document.documentElement.classList.toggle('dark', dark.value)
  localStorage.setItem('cfsub-theme', dark.value ? 'dark' : 'light')
}

function notify(message, type = 'info') {
  const id = ++toastSeq
  toasts.value = [...toasts.value, { id, message, type }]
  setTimeout(() => {
    toasts.value = toasts.value.filter((toast) => toast.id !== id)
  }, 3600)
}

provide('notify', notify)
provide('toggleTheme', () => {
  dark.value = !dark.value
  applyTheme()
})

function toggleTheme() {
  dark.value = !dark.value
  applyTheme()
}

async function refreshAuth() {
  try {
    const data = await api.status()
    authenticated.value = !!(data && data.authenticated)
  } catch {
    authenticated.value = false
  } finally {
    ready.value = true
  }
}

async function handleLogout() {
  try {
    await api.logout()
  } catch {
    // 即使服务端清理失败也回到登录页。
  }
  authenticated.value = false
  notify('已退出登录', 'info')
}

onMounted(() => {
  applyTheme()
  onUnauthorized(() => {
    authenticated.value = false
    notify('登录状态已失效，请重新登录', 'error')
  })
  refreshAuth()
})
</script>

<template>
  <div class="min-h-screen text-ink">
    <div class="ambient-canvas" aria-hidden="true"></div>

    <div
      v-if="!ready"
      class="flex min-h-screen items-center justify-center text-sm text-muted"
    >
      正在加载控制台…
    </div>

    <LoginView v-else-if="!authenticated" @authenticated="authenticated = true" />

    <template v-else>
      <NavBar
        :view="view"
        :dark="dark"
        @change-view="requestView"
        @toggle-theme="toggleTheme"
        @logout="handleLogout"
      />
      <main class="mx-auto w-full max-w-6xl px-4 pb-16 pt-20 sm:px-6 sm:pt-24">
        <component :is="views[view]" />
      </main>
    </template>

    <ToastNotice :toasts="toasts" :raised="saveBarVisible" />
  </div>
</template>
