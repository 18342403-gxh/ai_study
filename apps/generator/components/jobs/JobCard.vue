<template>
  <article
    class="rounded-xl border border-slate-200 bg-white p-4 hover:border-primary-200 hover:shadow-sm transition-all"
  >
    <div class="flex items-start gap-3">
      <div class="flex-1 min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <a
            v-if="posting.url"
            :href="posting.url"
            target="_blank"
            rel="noopener noreferrer"
            class="text-sm font-semibold text-slate-800 hover:text-primary-600 truncate"
          >
            {{ posting.title }}
          </a>
          <span v-else class="text-sm font-semibold text-slate-800 truncate">
            {{ posting.title }}
          </span>
          <span class="text-[10px] px-1.5 py-0.5 rounded-full" :class="activeClass">
            {{ activeText }}
          </span>
        </div>

        <p class="mt-1 text-xs text-slate-500 truncate">
          <span v-if="posting.company">{{ posting.company }}</span>
          <span v-if="location"> · {{ location }}</span>
          <span v-if="posting.experience"> · {{ posting.experience }}</span>
          <span v-if="posting.education"> · {{ posting.education }}</span>
        </p>
      </div>

      <div class="shrink-0 text-right">
        <p class="text-lg font-semibold tabular-nums leading-none" :class="scoreClass">
          {{ score }}
        </p>
        <p class="text-[10px] text-slate-400 mt-0.5">匹配分</p>
        <p v-if="posting.salaryDesc" class="mt-1.5 text-sm font-semibold text-emerald-600">
          {{ posting.salaryDesc }}
        </p>
        <p v-else class="mt-1.5 text-[10px] text-slate-300">薪资未公开</p>
      </div>
    </div>

    <p v-if="match.reason" class="mt-2.5 text-xs text-slate-600 leading-relaxed line-clamp-3">
      {{ match.reason }}
    </p>

    <div v-if="gaps.length" class="mt-2 text-[11px] text-amber-600 leading-relaxed">
      缺口：{{ gaps.join('；') }}
    </div>

    <div v-if="skills.length" class="mt-2 flex flex-wrap gap-1">
      <span
        v-for="skill in skills"
        :key="skill"
        class="text-[10px] px-1.5 py-0.5 rounded bg-slate-50 text-slate-500 border border-slate-100"
      >
        {{ skill }}
      </span>
    </div>

    <div class="mt-3 flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <button
          class="h-7 px-2 rounded-md border text-[11px] transition-colors"
          :class="
            match.status === 'shortlisted'
              ? 'border-primary-200 bg-primary-50 text-primary-600'
              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
          "
          @click="emit('status', match.id, 'shortlisted')"
        >
          <Star class="w-3 h-3 inline -mt-0.5 mr-0.5" />
          收藏
        </button>
        <button
          class="h-7 px-2 rounded-md border text-[11px] transition-colors"
          :class="
            match.status === 'applied'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
          "
          @click="emit('status', match.id, 'applied')"
        >
          <Send class="w-3 h-3 inline -mt-0.5 mr-0.5" />
          已投
        </button>
        <button
          class="h-7 px-2 rounded-md border text-[11px] transition-colors"
          :class="
            match.status === 'ignored'
              ? 'border-slate-300 bg-slate-100 text-slate-500'
              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
          "
          @click="emit('status', match.id, 'ignored')"
        >
          <EyeOff class="w-3 h-3 inline -mt-0.5 mr-0.5" />
          忽略
        </button>
      </div>

      <a
        v-if="posting.url"
        :href="posting.url"
        target="_blank"
        rel="noopener noreferrer"
        class="text-[11px] text-slate-400 hover:text-primary-600 flex items-center gap-1"
      >
        原始岗位
        <ExternalLink class="w-3 h-3" />
      </a>
    </div>
  </article>
</template>

<script setup lang="ts">
import { ExternalLink, EyeOff, Send, Star } from 'lucide-vue-next'
import { ACTIVE_LEVEL_LABEL, isFreshLevel, type JobMatch, type MatchStatus } from '~/utils/jobs'

const props = defineProps<{
  match: JobMatch
}>()

const emit = defineEmits<{
  status: [id: string, status: MatchStatus]
}>()

const posting = computed(() => props.match.posting)
const score = computed(() => Math.round(props.match.finalScore ?? props.match.score))

const activeText = computed(
  () => posting.value.activeLabel || ACTIVE_LEVEL_LABEL[posting.value.activeLevel],
)

const activeClass = computed(() =>
  isFreshLevel(posting.value.activeLevel)
    ? 'bg-emerald-50 text-emerald-600'
    : 'bg-slate-100 text-slate-500',
)

const scoreClass = computed(() => {
  if (score.value >= 80) return 'text-emerald-600'
  if (score.value >= 60) return 'text-primary-600'
  if (score.value >= 40) return 'text-amber-500'
  return 'text-slate-400'
})

const location = computed(() => {
  const parts = [posting.value.city, posting.value.district].filter(Boolean)
  return parts.join(' · ')
})

const gaps = computed(() => (props.match.gaps ?? []).slice(0, 3))
const skills = computed(() => (posting.value.skills ?? []).slice(0, 6))
</script>
