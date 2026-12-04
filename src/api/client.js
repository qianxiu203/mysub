// 后台接口客户端：统一解析 { ok, data } / { ok, error } 信封，并处理 401 会话失效。

const unauthorizedListeners = new Set()

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export function onUnauthorized(listener) {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      }
    })
  } catch {
    throw new ApiError('网络请求失败，请检查连接', 0)
  }

  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (response.status === 401) {
    unauthorizedListeners.forEach((listener) => listener())
  }

  if (!payload || payload.ok !== true) {
    const message = (payload && payload.error) || `请求失败（HTTP ${response.status}）`
    throw new ApiError(message, response.status)
  }

  return payload.data
}

// D1 单条查询的绑定参数上限为 100，批量删除按 100 条一组分批提交。
const BATCH_LIMIT = 100

async function batchDelete(path, ids) {
  const list = (ids || []).map(Number).filter((id) => Number.isInteger(id) && id > 0)
  if (!list.length) return { deleted: 0 }
  let deleted = 0
  for (let index = 0; index < list.length; index += BATCH_LIMIT) {
    const chunk = list.slice(index, index + BATCH_LIMIT)
    const result = await request(`${path}/batch-delete`, {
      method: 'POST',
      body: JSON.stringify({ ids: chunk })
    })
    deleted += Number((result && result.deleted) || 0)
  }
  return { deleted }
}

export const api = {
  status: () => request('/api/auth/status'),
  login: (password) => request('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  listGroups: () => request('/api/admin/groups'),
  createGroup: (body) => request('/api/admin/groups', { method: 'POST', body: JSON.stringify(body) }),
  updateGroup: (id, body) =>
    request(`/api/admin/groups/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteGroup: (id) => request(`/api/admin/groups/${id}`, { method: 'DELETE' }),
  resetGroupToken: (id) => request(`/api/admin/groups/${id}/reset-token`, { method: 'POST' }),

  listSubs: () => request('/api/admin/subs'),
  createSub: (body) => request('/api/admin/subs', { method: 'POST', body: JSON.stringify(body) }),
  updateSub: (id, body) =>
    request(`/api/admin/subs/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteSub: (id) => request(`/api/admin/subs/${id}`, { method: 'DELETE' }),
  batchDeleteSubs: (ids) => batchDelete('/api/admin/subs', ids),
  fetchSub: (id) => request(`/api/admin/subs/${id}/fetch`, { method: 'POST' }),

  listNodes: () => request('/api/admin/nodes'),
  importNodes: (rawText) =>
    request('/api/admin/nodes', { method: 'POST', body: JSON.stringify({ raw_text: rawText }) }),
  updateNode: (id, body) =>
    request(`/api/admin/nodes/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteNode: (id) => request(`/api/admin/nodes/${id}`, { method: 'DELETE' }),
  batchDeleteNodes: (ids) => batchDelete('/api/admin/nodes', ids),

  getSettings: () => request('/api/admin/settings'),
  saveSettings: (body) =>
    request('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) }),
  tgTest: (payload) =>
    request('/api/admin/settings/tg-test', {
      method: 'POST',
      body: JSON.stringify(payload || {})
    }),
  checkConverter: (backendUrl) =>
    request('/api/admin/converter/check', {
      method: 'POST',
      body: JSON.stringify({ backend_url: backendUrl })
    })
}
