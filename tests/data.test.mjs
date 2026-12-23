import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { extendedMetrics } from '../src/utils/extendedMetrics.js'
import { normalizeBars, windowBars, sampleNote } from '../src/utils/bars.js'
test('comparison failures report an error and finish loading', async () => {
  const { data } = harness(async () => { throw new Error('offline') })
  await data.refreshCompare(['AAPL'], null)
  assert.equal(data.compareLoading.value, false)
  assert.match(data.compareError.value, /AAPL/)
})
test('removed comparison disappears immediately', async () => {
  const { data } = harness(async () => response(archive))
  await data.refreshCompare(['AAPL'], null)
  const clearing = data.refreshCompare([], null)
  assert.equal(data.compareData.value.length, 0)
  await clearing
})
test('same-symbol refresh preserves metrics until new data arrives', async () => {
  let release
  let delay = false
  const pending = new Promise(resolve => { release = resolve })
  const { data } = harness(async () => { if (delay) await pending; return response(archive) })
  await data.refresh('AAPL')
  delay = true
  const updating = data.refresh('AAPL', null, [], true)
  assert.equal(data.metrics.value.latestClose, 90)
  release()
  await updating
})
const ts = date => Date.parse(date + 'T00:00:00Z') / 1000
function harness(fetch) {
  const storage = new Map()
  const source = readFileSync(new URL('../src/composables/useIndexData.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replaceAll('import.meta.env.VITE_WORKER_URL', 'undefined')
    .replaceAll('import.meta.env.BASE_URL', "'/ndx-spx/'").replace('export function useIndexData', 'function useIndexData')
  const ctx = vm.createContext({ ref: value => ({ value }), extendedMetrics, normalizeBars, windowBars, sampleNote,
    fmtDate: t => new Date(t * 1000).toISOString().slice(0, 10), fetch, AbortSignal, console,
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    alert: () => {} })
  vm.runInContext(source, ctx)
  return { data: ctx.useIndexData(), storage }
}
const response = values => ({ ok: true, json: async () => values })
const archive = [{ date: '2026-01-02', close: 100 }, { date: '2026-01-05', close: 90 }]
test('normalization merges Yahoo intraday timestamps and manual trading dates', () => {
  const bars = normalizeBars([{ t: ts('2026-01-05') + 52200, c: 90 }, { t: ts('2026-01-05'), c: 95 }, null])
  assert.deepEqual(bars, [{ t: ts('2026-01-05'), c: 95 }])
})
test('historical VIX does not overwrite latest cache', async () => {
  const { data, storage } = harness(async () => response(archive))
  storage.set('vix_cache_v1_^NDX', JSON.stringify({ value: 25, date: '2026-01-06' }))
  await data.refresh('^NDX', '2026-01-05')
  assert.equal(JSON.parse(storage.get('vix_cache_v1_^NDX')).value, 25)
  assert.equal(data.vix.value.date, '2026-01-05')
})
test('manual input explicitly targets selected symbol and leaves other caches intact', async () => {
  const { data, storage } = harness(async () => response(archive))
  await data.refresh('^NDX')
  data.applyManual({ date: '2026-01-05', close: 200 }, 'AAPL')
  assert.equal(JSON.parse(storage.get('index_bars_v2_AAPL')).length, 1)
  assert.equal(JSON.parse(storage.get('index_bars_v2_^NDX')).at(-1).c, 90)
  assert.equal(data.metrics.value, null)
})
test('old refresh cannot overwrite a newer selection', async () => {
  let release
  const delayed = new Promise(resolve => { release = resolve })
  const { data } = harness(async url => {
    if (url.includes('/NDX.json')) { await delayed; return response(archive) }
    return response(archive.map(b => ({ ...b, close: b.close * 2 })))
  })
  const old = data.refresh('^NDX')
  await data.refresh('AAPL')
  release()
  await old
  assert.equal(data.metrics.value.latestClose, 180)
})
test('manual same-day input replaces the existing close', async () => {
  const { data, storage } = harness(async () => response(archive))
  await data.refresh('^NDX')
  data.applyManual({ date: '2026-01-05', close: 95 }, '^NDX')
  assert.equal(JSON.parse(storage.get('index_bars_v2_^NDX')).length, 2)
  assert.equal(data.metrics.value.latestClose, 95)
})
