<script setup>
import { ref } from 'vue'
const emit = defineEmits(['submit'])
const date = ref(new Date().toISOString().slice(0, 10))
const close = ref('')
const error = ref('')
function onSubmit() {
  const c = Number(close.value)
  if (!date.value || !Number.isFinite(c) || c <= 0) {
    error.value = '请选择日期，并输入大于0的收盘价。'
    return
  }
  error.value = ''
  emit('submit', { date: date.value, close: c })
  close.value = ''
}
</script>
<template>
  <form class="flex gap-2 flex-wrap items-end w-full" @submit.prevent="onSubmit">
    <label class="text-gold text-sm flex flex-col gap-1">交易日期
      <input v-model="date" type="date" required :max="new Date().toISOString().slice(0, 10)" class="px-3 py-2 rounded-md border border-gold/30 bg-navy-bg text-gold" />
    </label>
    <label class="text-gold text-sm flex flex-col gap-1">收盘价
      <input v-model="close" type="number" required min="0.000001" step="any" :aria-invalid="!!error" aria-describedby="manual-error" placeholder="请输入收盘价" class="px-3 py-2 rounded-md border border-gold/30 bg-navy-bg text-gold w-36" />
    </label>
    <button type="submit" class="px-4 py-2 rounded-md border border-gold bg-navy-card text-gold text-sm">保存并更新</button>
    <p v-if="error" id="manual-error" role="alert" class="w-full text-red-400 text-sm">{{ error }}</p>
  </form>
</template>
