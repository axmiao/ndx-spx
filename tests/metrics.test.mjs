import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// Evaluate only the pure calculations; no Vue, network or browser storage.
const source = readFileSync(new URL('../src/composables/useIndexData.js', import.meta.url), 'utf8')
const calculations = source.slice(source.indexOf('function calcYtd'), source.indexOf('// 波动率指数'))
const context = vm.createContext({ fmtDate: t => new Date(t * 1000).toISOString().slice(0, 10) })
vm.runInContext(calculations, context)
const bar = (date, c) => ({ t: Date.parse(date + 'T00:00:00Z') / 1000, c })

test('YTD uses the previous year final close', () => {
  assert.equal(context.calcYtd([bar('2025-12-31', 100), bar('2026-01-02', 110), bar('2026-01-05', 120)]), 20)
})
test('YTD without previous year baseline is unavailable', () => {
  assert.equal(context.calcYtd([bar('2026-01-02', 110), bar('2026-01-05', 120)]), null)
})
test('drawdown series retains declines below the event threshold', () => {
  const bars = [bar('2026-01-02', 100), bar('2026-01-05', 96)]
  assert.equal(context.buildDrawdownSeries(bars)[1].dd, -4)
  assert.equal(context.detectDrawdownEvents(bars).length, 0)
})
test('recovery closes an event and unrecovered declines remain open', () => {
  const bars = [bar('2026-01-02', 100), bar('2026-01-05', 90), bar('2026-01-06', 100), bar('2026-01-07', 80)]
  const events = context.detectDrawdownEvents(bars)
  assert.equal(events.length, 2)
  assert.equal(events[0].recovered, true)
  assert.equal(events[0].recoveryDays, 1)
  assert.equal(events[1].recovered, false)
})
