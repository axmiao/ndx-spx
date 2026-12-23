// scripts/archive.mjs
import fs from 'node:fs/promises'
import path from 'node:path'
import { fetchJsonWithRetry } from './fetch-retry.mjs'

const WORKER_URL = 'https://ndx-proxy.bugvsdebug.workers.dev'
const SYMBOLS = ['^NDX', '^GSPC', '^VXN', '^VIX']
const ARCHIVE_DIR = 'public/archive'

async function fetchBars(symbol, range) {
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`
  const proxyUrl = `${WORKER_URL}?url=${encodeURIComponent(target)}`
  const json = await fetchJsonWithRetry(proxyUrl, {
    log: message => console.warn(`[${symbol}] ${message}`),
  })
  const result = json?.chart?.result?.[0]
  if (!result) throw new Error(`Yahoo 结构异常 for ${symbol}`)

  const timestamps = result.timestamp || []
  const adj = result.indicators?.adjclose?.[0]?.adjclose
  const closes = adj && adj.length === timestamps.length
    ? adj
    : result.indicators?.quote?.[0]?.close || []

  const bars = []
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i]
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(timestamps[i]) ||
        !Number.isFinite(new Date(timestamps[i] * 1000).getTime())) continue
    bars.push({
      date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
      close: c
    })
  }
  if (bars.length === 0) throw new Error(`Yahoo 无有效数据 for ${symbol}`)
  return bars
}

async function main() {
  await fs.mkdir(ARCHIVE_DIR, { recursive: true })

  for (const symbol of SYMBOLS) {
    const file = path.join(ARCHIVE_DIR, `${symbol.replace('^', '')}.json`)
    let existing = []
    try {
      const raw = await fs.readFile(file, 'utf8')
      existing = JSON.parse(raw)
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    if (!Array.isArray(existing) || existing.some(b =>
      !b || typeof b.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.date) ||
      !Number.isFinite(Date.parse(b.date)) || new Date(b.date).toISOString().slice(0, 10) !== b.date ||
      !Number.isFinite(b.close) || b.close <= 0
    )) throw new Error(`归档数据无效: ${file}`)

    // 首次运行用 5y，之后重新获取 1mo，按日期覆盖修订后的收盘价。
    const isFirstRun = existing.length === 0
    const range = isFirstRun ? '5y' : '1mo'
    const byDate = new Map(existing.map(b => [b.date, b]))
    const fresh = await fetchBars(symbol, range)
    let added = 0
    let updated = 0
    for (const bar of fresh) {
      const previous = byDate.get(bar.date)
      if (!previous) added++
      else if (previous.close !== bar.close) updated++
      byDate.set(bar.date, bar)
    }

    const merged = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
    await fs.writeFile(file, JSON.stringify(merged, null, 2) + '\n', 'utf8')
    console.log(`${symbol}: ${isFirstRun ? '首次归档' : '增量'}新增 ${added} 条，更新 ${updated} 条，总计 ${merged.length} 条`)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})