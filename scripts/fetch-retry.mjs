import { setTimeout as sleep } from 'node:timers/promises'

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504])
export function retryAfterMs(value, now = Date.now()) {
  if (!value) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - now) : 0
}

// Retry the complete JSON read as well as the request, with a timeout per attempt.
export async function fetchJsonWithRetry(url, {
  attempts = 5, timeoutMs = 30000, baseDelayMs = 5000, maxDelayMs = 120000,
  fetchImpl = fetch, wait = sleep, random = Math.random, log = console.warn,
} = {}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response
    let error
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (response.ok) return await response.json()
      error = new Error(`HTTP ${response.status}`)
      if (!RETRY_STATUSES.has(response.status)) throw error
    } catch (e) {
      if (response && !response.ok && !RETRY_STATUSES.has(response.status)) throw e
      error = e
    }
    const retryAfter = retryAfterMs(response?.headers.get('Retry-After'))
    await response?.body?.cancel().catch(() => {})
    if (attempt === attempts) throw new Error(`获取失败，已尝试 ${attempt} 次：${error.message}`, { cause: error })
    // Never retry earlier than requested. Excessive server waits fail instead of being shortened.
    if (retryAfter > maxDelayMs) throw new Error(`Retry-After 超过最大等待 ${maxDelayMs / 1000} 秒，请稍后重新运行`, { cause: error })
    const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1) + random() * 1000)
    const delay = Math.max(backoff, retryAfter)
    log(`请求失败（${error.message}），${Math.ceil(delay / 1000)} 秒后重试 ${attempt + 1}/${attempts}`)
    await wait(delay)
  }
}
