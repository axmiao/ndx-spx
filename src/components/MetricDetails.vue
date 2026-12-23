<script setup>
import { computed } from 'vue'
const props = defineProps({ metrics: { type: Object, required: true }, vix: Object })
const pct = value => value == null ? '—' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`
const date = value => value == null ? '—' : new Date(value * 1000).toISOString().slice(0, 10)
const maDev = computed(() => [50, 200].map(n => ({ n, value: props.metrics[`ma${n}`] ? (props.metrics.latestClose / props.metrics[`ma${n}`] - 1) * 100 : null })))
</script>
<template>
  <section class="w-full max-w-[800px] rounded-xl border border-gold/30 bg-navy-card/40 p-4 text-gold" aria-labelledby="supplement-title">
    <h2 id="supplement-title" class="font-bold mb-3">回撤与收益补充</h2>
    <dl class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
      <div><dt class="text-gold/70">本轮最大回撤 / 谷底反弹</dt><dd>{{ pct(metrics.currentMaxDrawdown) }} / {{ pct(metrics.reboundPct) }}</dd></div>
      <div><dt class="text-gold/70">本轮谷底价格与日期</dt><dd>{{ metrics.troughClose?.toFixed(2) ?? '—' }} · {{ date(metrics.troughTimestamp) }}</dd></div>
      <div><dt class="text-gold/70">谷底后时间 / 修复进度</dt><dd>{{ metrics.daysSinceTrough == null ? '当前无未修复回撤' : metrics.daysSinceTrough + ' 自然日' }} · {{ pct(metrics.recoveryProgress) }}</dd></div>
      <div><dt class="text-gold/70">样本期最大回撤</dt><dd>{{ pct(-metrics.maxDrawdown5y) }}</dd></div>
      <div><dt class="text-gold/70">近1月 / 3月 / 1年收益</dt><dd>{{ pct(metrics.returns?.[1]) }} / {{ pct(metrics.returns?.[3]) }} / {{ pct(metrics.returns?.[12]) }}</dd></div>
      <div><dt class="text-gold/70">距50日 / 200日均线</dt><dd>{{ pct(maDev[0].value) }} / {{ pct(maDev[1].value) }}</dd></div>
      <div><dt class="text-gold/70">已修复事件 / 全部≥5%事件</dt><dd>{{ metrics.recoveredCount }} / {{ metrics.eventCount }}</dd></div>
      <div><dt class="text-gold/70">恢复时间中位数（谷底至恢复 / 峰值至恢复）</dt><dd>{{ metrics.medianRecoveryDays ?? '—' }} / {{ metrics.medianTotalDays ?? '—' }} 自然日</dd></div>
    </dl>
    <p v-if="vix" class="text-sm mt-3">{{ vix.label }}：{{ vix.value.toFixed(2) }} · {{ vix.date }}（约30天预期年化波动率，与历史波动率不同）</p>
    <p class="text-xs text-gold/70 mt-3">本轮以最近一次触及样本最高收盘价为起点。区间收益使用目标日期当天或之前的最近交易日；—表示数据不足或不适用。恢复统计仅包含已修复事件，受样本截断影响，不能预测本轮恢复日期。</p>
  </section>
</template>
