<template>
  <div class="flex flex-wrap items-center gap-2">
    <select
      :value="modelValue.minScore"
      class="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 outline-none focus:border-primary-400"
      @change="update('minScore', Number(($event.target as HTMLSelectElement).value))"
    >
      <option :value="0">全部分数</option>
      <option :value="60">60 分以上</option>
      <option :value="70">70 分以上</option>
      <option :value="80">80 分以上</option>
    </select>

    <select
      :value="modelValue.status"
      class="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-600 outline-none focus:border-primary-400"
      @change="update('status', ($event.target as HTMLSelectElement).value as MatchStatus | '')"
    >
      <option value="">全部状态</option>
      <option value="new">待处理</option>
      <option value="shortlisted">已收藏</option>
      <option value="applied">已投递</option>
      <option value="ignored">已忽略</option>
    </select>

    <label class="flex items-center gap-1.5 text-xs text-slate-500 select-none cursor-pointer">
      <input
        type="checkbox"
        class="rounded border-slate-300 text-primary-500 focus:ring-primary-400"
        :checked="modelValue.onlyNew"
        @change="update('onlyNew', ($event.target as HTMLInputElement).checked)"
      />
      仅看新增
    </label>
  </div>
</template>

<script setup lang="ts">
import type { JobFilterValue, MatchStatus } from '~/utils/jobs'

const props = defineProps<{
  modelValue: JobFilterValue
}>()

const emit = defineEmits<{
  'update:modelValue': [value: JobFilterValue]
}>()

const update = <K extends keyof JobFilterValue>(key: K, value: JobFilterValue[K]) => {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}
</script>
