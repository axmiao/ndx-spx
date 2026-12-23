import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchJsonWithRetry, retryAfterMs } from '../scripts/fetch-retry.mjs'
const response = (status, headers = {}) => new Response(JSON.stringify({ success: true }), { status, headers })
function options(fetchImpl, delays) {
  return { fetchImpl, wait: async ms => delays.push(ms), random: () => 0, log: () => {} }
}
test('429 retries with exponential backoff then returns JSON', async () => {
  let calls = 0
  const delays = []
  const result = await fetchJsonWithRetry('https://example.invalid', options(async () => response(++calls < 3 ? 429 : 200), delays))
  assert.equal(result.success, true)
  assert.equal(calls, 3)
  assert.deepEqual(delays, [5000, 10000])
})
test('Retry-After takes precedence over backoff', async () => {
  let calls = 0
  const delays = []
  await fetchJsonWithRetry('https://example.invalid', options(async () => response(++calls === 1 ? 429 : 200, { 'Retry-After': '30' }), delays))
  assert.deepEqual(delays, [30000])
  assert.equal(retryAfterMs('Thu, 01 Jan 2026 00:00:30 GMT', Date.parse('2026-01-01T00:00:00Z')), 30000)
})
test('network errors retry and permanent 403 does not', async () => {
  let calls = 0
  await fetchJsonWithRetry('https://example.invalid', options(async () => {
    if (++calls === 1) throw new TypeError('network failed')
    return response(200)
  }, []))
  assert.equal(calls, 2)
  calls = 0
  await assert.rejects(fetchJsonWithRetry('https://example.invalid', options(async () => { calls++; return response(403) }, [])), /HTTP 403/)
  assert.equal(calls, 1)
})
test('persistent 503 stops after five attempts', async () => {
  let calls = 0
  const delays = []
  await assert.rejects(fetchJsonWithRetry('https://example.invalid', options(async () => { calls++; return response(503) }, delays)), /已尝试 5 次/)
  assert.equal(calls, 5)
  assert.equal(delays.length, 4)
})
test('excessive Retry-After fails without retrying too early', async () => {
  const delays = []
  await assert.rejects(fetchJsonWithRetry('https://example.invalid', options(async () => response(429, { 'Retry-After': '3600' }), delays)), /超过最大等待/)
  assert.deepEqual(delays, [])
})
