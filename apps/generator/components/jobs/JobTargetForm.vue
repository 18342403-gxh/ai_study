<template>
  <form class="space-y-3" @submit.prevent="submit">
    <div>
      <label class="block text-[11px] text-slate-400 mb-1">目标岗位 *</label>
      <input
        v-model="form.title"
        type="text"
        maxlength="128"
        placeholder="例如：售前工程师"
        class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
      />
    </div>

    <div>
      <label class="block text-[11px] text-slate-400 mb-1">别名 / 同义岗位</label>
      <input
        v-model="form.aliases"
        type="text"
        placeholder="逗号分隔，如：解决方案工程师, 技术售前"
        class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
      />
    </div>

    <div>
      <label class="block text-[11px] text-slate-400 mb-1">城市</label>
      <input
        v-model="form.cities"
        type="text"
        placeholder="逗号分隔，如：北京, 上海"
        class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
      />
    </div>

    <div class="grid grid-cols-2 gap-2">
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">薪资下限（K）</label>
        <input
          v-model="form.salaryMin"
          type="number"
          min="0"
          max="1000"
          placeholder="不限"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
        />
      </div>
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">薪资上限（K）</label>
        <input
          v-model="form.salaryMax"
          type="number"
          min="0"
          max="1000"
          placeholder="不限"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
        />
      </div>
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">经验下限（年）</label>
        <input
          v-model="form.yearsMin"
          type="number"
          min="0"
          max="60"
          placeholder="不限"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
        />
      </div>
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">经验上限（年）</label>
        <input
          v-model="form.yearsMax"
          type="number"
          min="0"
          max="60"
          placeholder="不限"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
        />
      </div>
    </div>

    <div>
      <label class="block text-[11px] text-slate-400 mb-1">排除关键词</label>
      <input
        v-model="form.excludes"
        type="text"
        placeholder="逗号分隔，如：外包, 驻场"
        class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 outline-none focus:border-primary-400"
      />
    </div>

    <div class="grid grid-cols-2 gap-2">
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">活跃范围</label>
        <select
          v-model="form.activeScope"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 bg-white outline-none focus:border-primary-400"
        >
          <option value="today">当天活跃</option>
          <option value="3d">3 日内</option>
          <option value="week">本周</option>
        </select>
      </div>
      <div>
        <label class="block text-[11px] text-slate-400 mb-1">单次页数</label>
        <select
          v-model.number="form.maxPages"
          class="w-full h-9 px-3 rounded-lg border border-slate-200 text-sm text-slate-700 bg-white outline-none focus:border-primary-400"
        >
          <option v-for="page in 5" :key="page" :value="page">{{ page }} 页</option>
        </select>
      </div>
    </div>

    <div class="flex items-center gap-2 pt-1">
      <button
        type="submit"
        class="h-9 px-4 rounded-lg bg-primary-500 text-white text-sm font-medium hover:bg-primary-600 disabled:opacity-50 transition-colors"
        :disabled="submitting || !form.title.trim()"
      >
        {{ submitting ? '保存中…' : target ? '保存修改' : '创建目标' }}
      </button>
      <button
        v-if="target"
        type="button"
        class="h-9 px-4 rounded-lg border border-slate-200 text-sm text-slate-500 hover:bg-slate-50"
        @click="emit('cancel')"
      >
        取消
      </button>
    </div>
  </form>
</template>

<script setup lang="ts">
import type { JobTarget, JobTargetInput } from '~/utils/jobs'

const props = defineProps<{
  target?: JobTarget | null
  submitting?: boolean
}>()

const emit = defineEmits<{
  submit: [payload: JobTargetInput]
  cancel: []
}>()

const form = reactive({
  title: '',
  aliases: '',
  cities: '',
  salaryMin: '' as string | number,
  salaryMax: '' as string | number,
  yearsMin: '' as string | number,
  yearsMax: '' as string | number,
  excludes: '',
  activeScope: 'today' as 'today' | '3d' | 'week',
  maxPages: 5,
})

watch(
  () => props.target,
  (target) => {
    form.title = target?.title ?? ''
    form.aliases = (target?.aliases ?? []).join(', ')
    form.cities = (target?.cities ?? []).join(', ')
    form.salaryMin = target?.salaryMin ?? ''
    form.salaryMax = target?.salaryMax ?? ''
    form.yearsMin = target?.yearsMin ?? ''
    form.yearsMax = target?.yearsMax ?? ''
    form.excludes = (target?.excludes ?? []).join(', ')
    form.activeScope = target?.activeScope ?? 'today'
    form.maxPages = target?.maxPages ?? 5
  },
  { immediate: true },
)

const splitList = (value: string): string[] =>
  value
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)

const toNumber = (value: string | number): number | null => {
  if (value === '' || value === null || value === undefined) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : null
}

const submit = () => {
  const title = form.title.trim()
  if (!title) return
  emit('submit', {
    id: props.target?.id,
    title,
    aliases: splitList(form.aliases),
    cities: splitList(form.cities),
    salaryMin: toNumber(form.salaryMin),
    salaryMax: toNumber(form.salaryMax),
    yearsMin: toNumber(form.yearsMin),
    yearsMax: toNumber(form.yearsMax),
    industries: props.target?.industries ?? [],
    excludes: splitList(form.excludes),
    activeScope: form.activeScope,
    maxPages: form.maxPages,
  })
}
</script>
