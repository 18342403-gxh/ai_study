<template>
  <section class="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-semibold text-slate-700">采集进度</h3>
      <span class="text-[11px]" :class="phaseClass">{{ phaseLabel }}</span>
    </div>

    <p v-if="!isDesktop" class="text-[11px] text-amber-600 leading-relaxed">
      岗位采集只支持桌面端，请在 AIStudy 桌面应用中使用；浏览器内仅可查看匹配结果。
    </p>

    <template v-else>
      <div class="h-1.5 rounded-full bg-slate-100 overflow-hidden">
        <div
          class="h-full bg-primary-500 transition-all duration-300"
          :style="{ width: `${progressPercent}%` }"
        />
      </div>
      <div class="flex items-center justify-between text-[11px] text-slate-400">
        <span class="truncate">{{ keywordText }}</span>
        <span class="tabular-nums">{{ pagesDone }}/{{ maxPages }} 页</span>
      </div>

      <div class="grid grid-cols-3 gap-2 text-center">
        <div>
          <p class="text-sm font-semibold text-slate-700 tabular-nums">
            {{ state?.collected ?? 0 }}
          </p>
          <p class="text-[10px] text-slate-400">提取</p>
        </div>
        <div>
          <p class="text-sm font-semibold text-emerald-600 tabular-nums">
            {{ state?.inserted ?? 0 }}
          </p>
          <p class="text-[10px] text-slate-400">入库</p>
        </div>
        <div>
          <p class="text-sm font-semibold text-slate-400 tabular-nums">
            {{ state?.dropped ?? 0 }}
          </p>
          <p class="text-[10px] text-slate-400">非当天活跃</p>
        </div>
      </div>

      <p v-if="state" class="text-[11px]" :class="messageClass">{{ state.message }}</p>

      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="!running"
          class="h-8 px-3 rounded-lg bg-primary-500 text-white text-xs font-medium hover:bg-primary-600 disabled:opacity-50 transition-colors"
          :disabled="!canStart || starting"
          @click="emit('start')"
        >
          {{ starting ? '启动中…' : '开始采集' }}
        </button>
        <button
          v-else
          class="h-8 px-3 rounded-lg border border-red-200 text-red-500 text-xs hover:bg-red-50"
          @click="emit('stop')"
        >
          停止
        </button>
        <button
          v-if="waiting"
          class="h-8 px-3 rounded-lg bg-amber-500 text-white text-xs font-medium hover:bg-amber-600"
          @click="emit('resume')"
        >
          继续
        </button>
        <button
          class="h-8 px-3 rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-slate-50"
          @click="emit('openLogin')"
        >
          打开 BOSS 登录
        </button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { isCollectorRunning, type JobCollectorPhase, type JobCollectorState } from '~/utils/jobs'

const props = defineProps<{
  state: JobCollectorState | null
  isDesktop: boolean
  pagesDone: number
  maxPages: number
  canStart: boolean
  starting?: boolean
}>()

const emit = defineEmits<{
  start: []
  stop: []
  resume: []
  openLogin: []
}>()

const PHASE_LABEL: Record<JobCollectorPhase, string> = {
  idle: '空闲',
  navigating: '加载中',
  extracting: '提取中',
  'page-done': '本页完成',
  login: '等待登录',
  captcha: '等待验证',
  done: '已完成',
  error: '失败',
  stopped: '已停止',
}

const running = computed(() => isCollectorRunning(props.state?.phase))
const waiting = computed(() => props.state?.phase === 'login' || props.state?.phase === 'captcha')

const phaseLabel = computed(() => (props.state ? PHASE_LABEL[props.state.phase] : '未开始'))

const phaseClass = computed(() => {
  const phase = props.state?.phase
  if (phase === 'error') return 'text-red-500'
  if (phase === 'done') return 'text-emerald-600'
  if (phase === 'login' || phase === 'captcha') return 'text-amber-600'
  if (phase === 'stopped') return 'text-slate-400'
  return running.value ? 'text-primary-600' : 'text-slate-400'
})

const messageClass = computed(() => {
  const phase = props.state?.phase
  if (phase === 'error') return 'text-red-500'
  if (phase === 'done') return 'text-emerald-600'
  if (phase === 'login' || phase === 'captcha') return 'text-amber-600'
  return 'text-slate-400'
})

const progressPercent = computed(() => {
  if (!props.maxPages) return 0
  return Math.min(100, Math.round((props.pagesDone / props.maxPages) * 100))
})

const keywordText = computed(() => {
  const state = props.state
  if (!state?.keyword) return '尚未开始'
  return `「${state.keyword}」第 ${state.page} 页 · 第 ${state.keywordIndex + 1}/${state.keywordTotal} 个词`
})
</script>
