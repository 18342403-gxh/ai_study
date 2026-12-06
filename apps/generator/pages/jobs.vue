<template>
  <div class="h-full overflow-y-auto">
    <header class="sticky top-0 z-10 border-b border-slate-100 bg-white px-6 py-4">
      <h1 class="text-base font-semibold text-slate-800">岗位发现</h1>
    </header>

    <div
      v-if="error"
      class="mx-6 mt-4 flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600"
    >
      <span class="whitespace-pre-wrap">{{ error }}</span>
      <button class="shrink-0" @click="error = ''">关闭</button>
    </div>

    <main class="px-6 py-4 grid gap-4 lg:grid-cols-3">
      <aside class="space-y-4 lg:col-span-1">
        <section class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="mb-3 flex items-center justify-between">
            <h2 class="text-sm font-semibold text-slate-700">求职目标</h2>
            <div class="flex items-center gap-3">
              <button
                v-if="!targetFormVisible"
                class="text-xs text-slate-400 hover:text-slate-600"
                @click="openTargetForm()"
              >
                新建
              </button>
              <button
                v-if="selectedTarget && !targetFormVisible"
                class="text-xs text-primary-600 hover:text-primary-700"
                @click="openTargetForm(true)"
              >
                编辑
              </button>
            </div>
          </div>

          <JobTargetForm
            v-if="targetFormVisible || !selectedTarget"
            :target="editingTarget"
            :submitting="targetSaving"
            @submit="saveTarget"
            @cancel="targetFormVisible = false"
          />

          <dl v-else class="space-y-1.5 text-xs text-slate-600">
            <div class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">岗位</dt>
              <dd class="font-medium text-slate-700">{{ selectedTarget.title }}</dd>
            </div>
            <div v-if="selectedTarget.aliases.length" class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">别名</dt>
              <dd>{{ selectedTarget.aliases.join('、') }}</dd>
            </div>
            <div v-if="selectedTarget.cities.length" class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">城市</dt>
              <dd>{{ selectedTarget.cities.join('、') }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">活跃</dt>
              <dd>{{ scopeLabel }}</dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">搜索</dt>
              <dd :class="searchCityCode ? 'text-slate-600' : 'text-amber-600'">
                {{ searchCityHint }}
              </dd>
            </div>
            <div class="flex gap-2">
              <dt class="w-14 shrink-0 text-slate-400">页数</dt>
              <dd>单次 {{ selectedTarget.maxPages }} 页</dd>
            </div>
          </dl>
        </section>

        <JobProgress
          :state="collector"
          :is-desktop="isDesktop"
          :pages-done="pagesDone"
          :max-pages="selectedTarget?.maxPages ?? 5"
          :can-start="Boolean(selectedTarget)"
          :starting="starting"
          @start="startCollection"
          @stop="stopCollection"
          @resume="resumeCollection"
          @open-login="openLogin"
        />
      </aside>

      <section class="min-w-0 space-y-3 lg:col-span-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 text-xs text-slate-400">
            <span v-if="latestRun">本次结果 · {{ matches.length }} 条</span>
            <span v-else>暂无采集记录</span>
            <span v-if="runLabel" class="text-slate-300">{{ runLabel }}</span>
            <span v-if="matchRunning" class="text-primary-500">匹配中…</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <JobFilters v-model="filters" />
            <button
              class="h-8 px-3 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              :disabled="!selectedTarget || matchRunning"
              @click="runMatch"
            >
              重新匹配
            </button>
          </div>
        </div>

        <div v-if="searching" class="rounded-xl border border-slate-200 bg-white px-6 py-12">
          <div class="mx-auto flex max-w-md flex-col items-center text-center">
            <div
              class="h-9 w-9 animate-spin rounded-full border-2 border-slate-200 border-t-primary-500"
            ></div>
            <p class="mt-4 text-sm font-medium text-slate-700">{{ searchingTitle }}</p>
            <p class="mt-1 text-xs text-slate-400">{{ searchingHint }}</p>
            <div class="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full bg-primary-500 transition-all duration-300"
                :style="{ width: `${searchingPercent}%` }"
              ></div>
            </div>
            <div v-if="collector" class="mt-3 flex items-center gap-4 text-[11px] text-slate-400">
              <span>已提取 {{ collector.collected }}</span>
              <span>已入库 {{ collector.inserted }}</span>
              <span>过滤 {{ collector.dropped }}</span>
            </div>
            <p
              v-if="collector?.phase === 'login' || collector?.phase === 'captcha'"
              class="mt-3 text-[11px] text-amber-600"
            >
              {{
                collector.phase === 'login'
                  ? '请在采集窗口完成 BOSS 登录，然后点击左侧「继续」'
                  : '请在采集窗口完成安全验证，然后点击左侧「继续」'
              }}
            </p>
          </div>
        </div>
        <div
          v-else-if="matchLoading"
          class="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400"
        >
          加载中…
        </div>
        <div
          v-else-if="!selectedTarget"
          class="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400"
        >
          先创建一个求职目标
        </div>
        <div
          v-else-if="!latestRun"
          class="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400"
        >
          还没有采集记录，点击左侧「开始采集」生成第一批结果
        </div>
        <div
          v-else-if="matches.length === 0"
          class="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center text-xs text-slate-400"
        >
          本次采集暂无符合条件的岗位
        </div>
        <div v-else class="space-y-2">
          <JobCard v-for="item in matches" :key="item.id" :match="item" @status="updateStatus" />
        </div>
      </section>
    </main>

    <div
      v-if="noticeVisible"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4"
    >
      <div class="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
        <h2 class="text-sm font-semibold text-slate-800">使用前须知</h2>
        <ul class="mt-3 space-y-1.5 text-xs text-slate-500 leading-relaxed">
          <li>· 采集基于你本机登录的 BOSS 账号，请保持低频、人工节奏。</li>
          <li>· 只读取公开岗位信息，不自动投递、不自动打招呼。</li>
          <li>· 频繁采集可能触发平台安全验证，按提示完成即可继续。</li>
        </ul>
        <button
          class="mt-4 h-9 w-full rounded-lg bg-primary-500 text-sm font-medium text-white hover:bg-primary-600"
          @click="dismissNotice"
        >
          我知道了
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import JobCard from '~/components/jobs/JobCard.vue'
import JobFilters from '~/components/jobs/JobFilters.vue'
import JobProgress from '~/components/jobs/JobProgress.vue'
import JobTargetForm from '~/components/jobs/JobTargetForm.vue'
import { apiGet, apiPatch, apiPost } from '~/utils/api'
import {
  getDesktopJobs,
  isCollectorRunning,
  resolveCityCode,
  type JobCollectorState,
  type JobFilterValue,
  type JobKeyword,
  type JobMatch,
  type JobPlanResponse,
  type JobRun,
  type JobTarget,
  type JobTargetInput,
  type MatchStatus,
} from '~/utils/jobs'

definePageMeta({ middleware: 'admin' })

const RISK_NOTICE_KEY = 'jobs-risk-notice-v1'

const targets = ref<JobTarget[]>([])
const selectedTargetId = ref('')
const targetFormVisible = ref(false)
const editingTarget = ref<JobTarget | null>(null)
const targetSaving = ref(false)

const keywords = ref<JobKeyword[]>([])
const planLoading = ref(false)

const matches = ref<JobMatch[]>([])
const matchLoading = ref(false)
const matchRunning = ref(false)
const latestRun = ref<JobRun | null>(null)
const filters = ref<JobFilterValue>({ minScore: 60, status: '', onlyNew: false })

const collector = ref<JobCollectorState | null>(null)
const pagesDone = ref(0)
const isDesktop = ref(false)
const starting = ref(false)
const error = ref('')
const noticeVisible = ref(false)

let unsubscribe: (() => void) | null = null
let lastPageDoneAt = 0
let handledDoneAt = 0

const selectedTarget = computed(
  () => targets.value.find((item) => item.id === selectedTargetId.value) ?? null,
)

const scopeLabel = computed(() => {
  const scope = selectedTarget.value?.activeScope
  if (scope === '3d') return '3 日内活跃'
  if (scope === 'week') return '本周活跃'
  return '当天活跃'
})

const searchCityCode = computed(() => resolveCityCode(selectedTarget.value?.cities ?? []))

const searchCityHint = computed(() => {
  const cities = selectedTarget.value?.cities ?? []
  const first = (cities[0] ?? '').trim().replace(/市$/, '')
  if (!first) return '未设置城市，默认按北京搜索'
  if (!searchCityCode.value) return `暂不支持「${first}」，默认按北京搜索`
  if (cities.length > 1) return `搜索城市：${first}（多城市暂取第一个）`
  return `搜索城市：${first}`
})

const collectorRunning = computed(() => isCollectorRunning(collector.value?.phase))
const searching = computed(() => collectorRunning.value || matchRunning.value || starting.value)

const searchingTitle = computed(() => {
  if (starting.value || planLoading.value) return '正在准备检索词…'
  if (matchRunning.value) return '正在匹配岗位…'
  const phase = collector.value?.phase
  if (phase === 'login') return '等待 BOSS 登录'
  if (phase === 'captcha') return '等待安全验证'
  if (phase === 'navigating') return '正在打开搜索页…'
  return '正在搜索岗位…'
})

const searchingHint = computed(() => {
  if (starting.value || planLoading.value) return '正在根据目标生成检索词，稍后自动开始采集'
  if (matchRunning.value) return '正在对本次采集结果做语义匹配与打分'
  if (collector.value?.keyword) {
    return `「${collector.value.keyword}」第 ${collector.value.page} 页`
  }
  return '采集为低频人工节奏，请耐心等待'
})

const searchingPercent = computed(() => {
  if (matchRunning.value) return 100
  const total = selectedTarget.value?.maxPages ?? collector.value?.pageTotal ?? 5
  if (!total) return 0
  return Math.min(100, Math.round((pagesDone.value / total) * 100))
})

const runLabel = computed(() => {
  if (!latestRun.value) return ''
  return new Date(latestRun.value.startedAt).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
})

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : '操作失败，请稍后重试'

const loadTargets = async () => {
  const res = await apiGet<{ targets: JobTarget[] }>('/api/jobs/targets')
  targets.value = res.targets ?? []
  if (!selectedTargetId.value && targets.value.length > 0) {
    selectedTargetId.value = targets.value[0].id
  }
}

const loadLatestRun = async () => {
  latestRun.value = null
  if (!selectedTargetId.value) return
  try {
    const res = await apiGet<{ runs: JobRun[] }>(
      `/api/jobs/runs?targetId=${selectedTargetId.value}&limit=10`,
    )
    const runs = res.runs ?? []
    const active = runs.find((run) => run.status === 'running' || run.status === 'pending')
    const productive = runs.find(
      (run) => run.status === 'done' && (run.collected > 0 || run.inserted > 0),
    )
    latestRun.value = active ?? productive ?? runs[0] ?? null
  } catch (err) {
    error.value = errorText(err)
  }
}

const loadMatches = async () => {
  if (!selectedTargetId.value || !latestRun.value) {
    matches.value = []
    return
  }
  matchLoading.value = true
  try {
    const query = new URLSearchParams({
      targetId: selectedTargetId.value,
      minScore: String(filters.value.minScore),
      since: String(latestRun.value.startedAt),
      limit: '100',
    })
    if (filters.value.status) query.set('status', filters.value.status)
    if (filters.value.onlyNew) query.set('onlyNew', 'true')
    const res = await apiGet<{ matches: JobMatch[] }>(`/api/jobs?${query.toString()}`)
    matches.value = res.matches ?? []
  } catch (err) {
    error.value = errorText(err)
  } finally {
    matchLoading.value = false
  }
}

const openTargetForm = (edit = false) => {
  editingTarget.value = edit ? selectedTarget.value : null
  targetFormVisible.value = true
}

const saveTarget = async (payload: JobTargetInput) => {
  targetSaving.value = true
  error.value = ''
  try {
    const saved = await apiPost<JobTarget>('/api/jobs/targets', payload)
    const index = targets.value.findIndex((item) => item.id === saved.id)
    if (index >= 0) targets.value[index] = saved
    else targets.value.unshift(saved)
    selectedTargetId.value = saved.id
    targetFormVisible.value = false
    editingTarget.value = null
    keywords.value = []
    latestRun.value = null
  } catch (err) {
    error.value = errorText(err)
  } finally {
    targetSaving.value = false
  }
}

const generatePlan = async () => {
  if (!selectedTargetId.value) return
  planLoading.value = true
  error.value = ''
  try {
    const res = await apiPost<JobPlanResponse>(
      '/api/jobs/plan',
      { targetId: selectedTargetId.value },
      180_000,
    )
    keywords.value = res.keywords ?? []
  } catch (err) {
    error.value = errorText(err)
  } finally {
    planLoading.value = false
  }
}

const runMatch = async () => {
  if (!selectedTargetId.value || matchRunning.value) return
  matchRunning.value = true
  error.value = ''
  try {
    await apiPost('/api/jobs/match', { targetId: selectedTargetId.value, limit: 200 }, 300_000)
    await loadMatches()
  } catch (err) {
    error.value = errorText(err)
  } finally {
    matchRunning.value = false
  }
}

const startCollection = async () => {
  const bridge = getDesktopJobs()
  const target = selectedTarget.value
  if (!bridge || !target) return
  error.value = ''
  starting.value = true
  matches.value = []
  try {
    if (keywords.value.length === 0) {
      await generatePlan()
    }
    const plan: JobKeyword[] =
      keywords.value.length > 0
        ? keywords.value
        : [{ term: target.title, kind: 'synonym', priority: 100 }]
    // IPC 使用结构化克隆，必须先转成普通对象，不能直接传 Vue 响应式代理
    const payload = plan.map((item) => ({ term: item.term, priority: item.priority }))
    pagesDone.value = 0
    const res = await bridge.startSearch({
      targetId: target.id,
      keywords: payload,
      maxPages: target.maxPages ?? 5,
      cityCode: searchCityCode.value,
    })
    if (!res.ok) error.value = res.error || '启动采集失败'
    else await loadLatestRun()
  } catch (err) {
    error.value = errorText(err)
  } finally {
    starting.value = false
  }
}

const stopCollection = async () => {
  const bridge = getDesktopJobs()
  if (!bridge) return
  const res = await bridge.stopSearch()
  if (!res.ok && res.error) error.value = res.error
}

const resumeCollection = async () => {
  const bridge = getDesktopJobs()
  if (!bridge) return
  const res = await bridge.resume()
  if (!res.ok && res.error) error.value = res.error
}

const openLogin = async () => {
  const bridge = getDesktopJobs()
  if (!bridge) return
  const res = await bridge.openLogin()
  if (!res.ok && res.error) error.value = res.error
}

const updateStatus = async (id: string, status: MatchStatus) => {
  const item = matches.value.find((match) => match.id === id)
  const previous = item?.status
  if (item) item.status = status
  try {
    await apiPatch(`/api/jobs/matches/${id}`, { status })
    if (filters.value.status) await loadMatches()
  } catch (err) {
    if (item && previous) item.status = previous
    error.value = errorText(err)
  }
}

const dismissNotice = () => {
  noticeVisible.value = false
  localStorage.setItem(RISK_NOTICE_KEY, '1')
}

watch(selectedTargetId, async (value, previous) => {
  if (value === previous) return
  keywords.value = []
  pagesDone.value = 0
  targetFormVisible.value = false
  await loadLatestRun()
  await loadMatches()
})

watch(filters, loadMatches, { deep: true })

onMounted(async () => {
  error.value = ''
  if (localStorage.getItem(RISK_NOTICE_KEY) !== '1') noticeVisible.value = true
  try {
    await loadTargets()
    await loadLatestRun()
    await loadMatches()
  } catch (err) {
    error.value = errorText(err)
  }

  const bridge = getDesktopJobs()
  isDesktop.value = Boolean(bridge)
  if (!bridge) return

  collector.value = await bridge.getState()
  unsubscribe = bridge.onStatus((state) => {
    collector.value = state
    if (state.phase === 'page-done' && state.updatedAt !== lastPageDoneAt) {
      lastPageDoneAt = state.updatedAt
      pagesDone.value += 1
    }
    if (state.phase === 'done' && state.updatedAt !== handledDoneAt) {
      handledDoneAt = state.updatedAt
      void runMatch()
    }
    if (state.phase === 'stopped' || state.phase === 'error') {
      void loadLatestRun().then(() => loadMatches())
    }
    if (state.phase === 'error' && state.error) error.value = state.error
  })
})

onUnmounted(() => {
  unsubscribe?.()
  unsubscribe = null
})
</script>
