<template>
  <div
    class="h-full flex flex-col relative"
    @dragover.prevent="dragging = true"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <!-- 拖拽上传覆盖层 -->
    <div
      v-if="dragging"
      class="absolute inset-3 z-30 rounded-2xl bg-primary-50/90 border-2 border-dashed border-primary-400 flex items-center justify-center pointer-events-none"
    >
      <div class="text-center">
        <Upload class="w-8 h-8 text-primary-500 mx-auto mb-2" />
        <p class="text-sm text-primary-600 font-medium">松手即可上传图片或资料</p>
      </div>
    </div>

    <!-- 顶栏 -->
    <header class="h-12 px-5 flex items-center justify-between flex-shrink-0">
      <div class="flex items-center gap-2">
        <h1 class="text-sm font-semibold text-slate-800">对话</h1>
      </div>
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
          @click="startNewChat"
        >
          <Plus class="w-3.5 h-3.5" />
          新对话
        </button>
      </div>
    </header>

    <!-- 今日/明日提醒 -->
    <div v-if="reminderCount > 0" class="px-4 flex-shrink-0">
      <div class="max-w-3xl mx-auto">
        <button
          type="button"
          class="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-700 hover:bg-amber-100 transition-colors"
          @click="reminderOpen = !reminderOpen"
        >
          <Bell class="w-3.5 h-3.5 flex-shrink-0" />
          <span v-if="reminders.today.length > 0">今天 {{ reminders.today.length }} 项</span>
          <span v-if="reminders.today.length > 0 && reminders.tomorrow.length > 0">·</span>
          <span v-if="reminders.tomorrow.length > 0">明天 {{ reminders.tomorrow.length }} 项</span>
          <ChevronDown
            class="w-3.5 h-3.5 ml-auto transition-transform"
            :class="reminderOpen && 'rotate-180'"
          />
        </button>
        <div
          v-if="reminderOpen"
          class="mt-1 px-3 py-2 bg-white border border-amber-200 rounded-xl space-y-1"
        >
          <div
            v-for="item in reminders.today"
            :key="'t' + item.id + item.startAt"
            class="flex items-center gap-2 text-xs text-slate-600"
          >
            <span class="text-amber-600 font-medium flex-shrink-0 w-8">今天</span>
            <span class="text-slate-400 flex-shrink-0">{{ fmtClock(item.startAt) }}</span>
            <span class="truncate">{{ item.title }}</span>
          </div>
          <div
            v-for="item in reminders.tomorrow"
            :key="'m' + item.id + item.startAt"
            class="flex items-center gap-2 text-xs text-slate-600"
          >
            <span class="text-slate-400 font-medium flex-shrink-0 w-8">明天</span>
            <span class="text-slate-400 flex-shrink-0">{{ fmtClock(item.startAt) }}</span>
            <span class="truncate">{{ item.title }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 消息流 -->
    <div ref="scrollEl" class="flex-1 overflow-y-auto light-scroll px-4">
      <!-- 空态 -->
      <div v-if="messages.length === 0" class="h-full flex flex-col items-center justify-center">
        <div class="w-12 h-12 rounded-2xl bg-primary-50 flex items-center justify-center mb-4">
          <Sparkles class="w-5 h-5 text-primary-500" />
        </div>
        <p class="text-base font-medium text-slate-700">有什么想记下来，或者想问的？</p>
        <div class="mt-5 flex flex-wrap justify-center gap-2 max-w-lg">
          <button
            v-for="example in examples"
            :key="example"
            type="button"
            class="px-3 py-1.5 text-xs text-slate-500 border border-slate-200 rounded-full hover:border-primary-300 hover:text-primary-600 transition-colors"
            @click="fillExample(example)"
          >
            {{ example }}
          </button>
        </div>
      </div>

      <div v-else class="max-w-3xl mx-auto py-4 space-y-5">
        <!-- Embedding 降级提示条 -->
        <div
          v-if="embeddingMock"
          class="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          <!-- emoji 允许 -->
          ⚠️ 语义检索降级中：当前上传的资料可能只被关键词检索到，语义搜索暂不可用。Embedding
          服务恢复后将自动重建索引。
        </div>
        <div
          v-else-if="reembeddingInProgress"
          class="rounded-lg border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-800"
        >
          <!-- emoji 允许 -->
          🔄 部分资料正在重新建立语义索引…
        </div>
        <div
          v-for="message in messages"
          :key="message.id"
          :class="message.role === 'user' ? 'flex justify-end' : 'flex justify-start'"
        >
          <!-- 用户消息 -->
          <div
            v-if="message.role === 'user'"
            class="max-w-[72%] bg-primary-500 text-white text-sm rounded-2xl rounded-br-md px-3.5 py-2.5 leading-6"
          >
            <template v-if="message.attachment">
              <div v-if="message.attachment.kind === 'image'" class="space-y-1">
                <img
                  :src="attachmentSrc(message.attachment)"
                  alt=""
                  class="max-h-48 max-w-full rounded-lg object-cover cursor-zoom-in"
                  @click="openAttachment(message.attachment)"
                />
                <p
                  v-if="message.attachment.uploadStatus === 'uploading'"
                  class="flex items-center gap-1 text-[11px] text-white/70"
                >
                  <Loader2 class="w-3 h-3 animate-spin" /> 上传中…
                </p>
                <p
                  v-else-if="message.attachment.uploadStatus === 'processing'"
                  class="flex items-center gap-1 text-[11px] text-white/70"
                >
                  <Loader2 class="w-3 h-3 animate-spin" /> 图片识别中…
                </p>
                <p
                  v-else-if="message.attachment.uploadStatus === 'failed'"
                  class="text-[11px] text-red-100"
                >
                  图片识别失败
                </p>
              </div>
              <div v-else class="flex items-center gap-2">
                <FileText class="w-4 h-4 flex-shrink-0 opacity-90" />
                <span class="truncate">{{ message.attachment.name }}</span>
                <span class="text-[11px] opacity-70 flex-shrink-0">{{
                  message.attachment.sizeLabel
                }}</span>
              </div>
            </template>
            <p v-if="message.content" class="whitespace-pre-wrap">{{ message.content }}</p>
          </div>

          <!-- 助手消息 -->
          <div v-else class="max-w-[78%] w-full">
            <!-- 思考过程：真实处理阶段，浅色打字机 -->
            <div
              v-if="message.thinking"
              class="mb-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5"
            >
              <div class="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 v-if="message.loading" class="w-3 h-3 animate-spin" />
                <Sparkles v-else class="w-3 h-3" />
                <span>{{ message.loading ? '思考中' : '已完成思考' }}</span>
              </div>
              <p class="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-400">
                {{ message.thinking }}<span v-if="message.loading" class="thinking-cursor">▍</span>
              </p>
            </div>

            <!-- 加载中（还没有思考内容） -->
            <div
              v-if="message.loading && !message.thinking"
              class="inline-flex items-center gap-1 bg-white border border-slate-200 rounded-2xl rounded-bl-md px-4 py-3"
            >
              <span class="dot" />
              <span class="dot" style="animation-delay: 0.15s" />
              <span class="dot" style="animation-delay: 0.3s" />
            </div>

            <!-- 错误 -->
            <div
              v-else-if="message.error"
              class="text-xs text-red-500 bg-red-50 border border-red-100 rounded-xl px-3 py-2"
            >
              出错了：{{ message.error }}
            </div>

            <!-- 规划草稿卡片（可编辑后确认入库） -->
            <div v-else-if="message.planDraft && message.planThreadId">
              <PlanDraftCard
                :draft="message.planDraft"
                :thread-id="message.planThreadId"
                @done="(result) => onPlanDone(message, result)"
              />
            </div>

            <!-- 抽取卡片 -->
            <div v-else-if="message.cards && message.cards.length > 0">
              <div class="flex items-center justify-between mb-2">
                <p class="text-xs text-slate-500">
                  整理出 {{ message.cards.length }} 条记录，确认后入库
                </p>
                <button
                  v-if="pendingCount(message) > 1"
                  type="button"
                  class="text-[11px] text-primary-600 hover:underline"
                  @click="confirmAll(message)"
                >
                  全部确认
                </button>
              </div>
              <div class="space-y-2">
                <EntryCard
                  v-for="item in message.cards"
                  :key="item.key"
                  :card="item.card"
                  :state="item.state"
                  :saving="item.saving"
                  @confirm="(payload) => confirmCard(message, item, payload)"
                  @ignore="ignoreCard(message, item)"
                  @edit="item.state = 'editing'"
                  @cancel="item.state = 'pending'"
                />
              </div>
            </div>

            <!-- 思考中且回答尚未到达：不渲染空气泡 -->
            <div v-else-if="message.loading" class="hidden" aria-hidden="true" />

            <!-- 普通回答 -->
            <template v-else>
              <div
                class="bg-white border border-slate-200 rounded-2xl rounded-bl-md px-4 py-3"
                @click="onAnswerClick"
              >
                <div
                  class="answer-body text-sm text-slate-800 leading-6"
                  v-html="renderAnswer(message.content)"
                />
                <p
                  v-if="message.degraded && !message.general"
                  class="mt-2 text-[11px] text-amber-600"
                >
                  回答生成超时或失败，以上是检索到的相关记录。
                </p>
                <CitationList
                  v-if="message.citations && message.citations.length > 0"
                  :citations="message.citations"
                  :missing="message.missing ?? []"
                  @open="openCitation"
                />
                <p
                  v-else-if="message.missing && message.missing.length > 0"
                  class="mt-2 text-[11px] text-slate-400"
                >
                  未命中：{{ message.missing.join('、') }}
                </p>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <!-- 输入区 -->
    <footer class="px-4 pb-4 pt-1 flex-shrink-0">
      <div class="max-w-3xl mx-auto">
        <!-- 上传中的附件 -->
        <div v-if="uploads.length > 0" class="flex flex-wrap gap-2 mb-2">
          <div
            v-for="chip in uploads"
            :key="chip.id"
            class="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-600"
          >
            <FileText class="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
            <span class="truncate max-w-[150px]">{{ chip.name }}</span>
            <Loader2
              v-if="chip.status === 'uploading'"
              class="w-3.5 h-3.5 text-primary-500 animate-spin flex-shrink-0"
            />
            <Check
              v-else-if="chip.status === 'done'"
              class="w-3.5 h-3.5 text-emerald-500 flex-shrink-0"
            />
            <button
              v-else
              type="button"
              class="p-0.5 text-slate-300 hover:text-slate-500"
              @click="removeChip(chip.id)"
            >
              <X class="w-3 h-3" />
            </button>
          </div>
        </div>

        <!-- 「+」面板打开时的点击遮罩 -->
        <div v-if="panelOpen" class="fixed inset-0 z-10" @click="closePanel" />

        <div
          class="flex items-end gap-1.5 rounded-2xl border border-slate-300 bg-white pl-1.5 pr-2 py-1.5 shadow-sm focus-within:border-primary-400 focus-within:ring-1 focus-within:ring-primary-400 transition-shadow"
        >
          <div class="relative flex-shrink-0">
            <button
              type="button"
              class="p-2 rounded-xl transition-colors"
              :class="
                panelOpen
                  ? 'bg-slate-100 text-slate-600'
                  : 'text-slate-400 hover:text-slate-600 hover:bg-slate-100'
              "
              title="添加资料"
              @click.stop="panelOpen = !panelOpen"
            >
              <Plus class="w-4 h-4" />
            </button>

            <!-- 「+」弹出面板 -->
            <Transition
              enter-active-class="transition duration-150 ease-out"
              leave-active-class="transition duration-100 ease-in"
              enter-from-class="opacity-0 translate-y-1"
              leave-to-class="opacity-0 translate-y-1"
            >
              <div
                v-if="panelOpen"
                class="absolute bottom-full left-0 mb-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-lg p-1.5 z-20"
                @click.stop
              >
                <template v-if="!urlMode">
                  <button
                    type="button"
                    class="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-slate-50 transition-colors text-left"
                    @click="pickFiles"
                  >
                    <span
                      class="w-8 h-8 rounded-lg bg-primary-50 flex items-center justify-center flex-shrink-0"
                    >
                      <FileUp class="w-4 h-4 text-primary-500" />
                    </span>
                    <span>
                      <span class="block text-sm text-slate-700">上传文件 / 图片</span>
                      <span class="block text-[11px] text-slate-400"
                        >文档 .txt / .md / .json / .pdf / .doc / .docx，图片 .png / .jpg / .webp /
                        .gif</span
                      >
                    </span>
                  </button>
                  <button
                    type="button"
                    class="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-slate-50 transition-colors text-left"
                    @click="urlMode = true"
                  >
                    <span
                      class="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center flex-shrink-0"
                    >
                      <Link2 class="w-4 h-4 text-emerald-500" />
                    </span>
                    <span>
                      <span class="block text-sm text-slate-700">粘贴链接</span>
                      <span class="block text-[11px] text-slate-400">导入网页内容</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    class="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-slate-50 transition-colors text-left"
                    @click="openLibrary"
                  >
                    <span
                      class="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center flex-shrink-0"
                    >
                      <Library class="w-4 h-4 text-slate-500" />
                    </span>
                    <span>
                      <span class="block text-sm text-slate-700">资料库</span>
                      <span class="block text-[11px] text-slate-400">管理已入库的文档</span>
                    </span>
                  </button>
                </template>

                <!-- 链接导入 -->
                <div v-else class="p-1.5">
                  <p class="text-[11px] text-slate-400 mb-1.5">
                    粘贴 http / https 链接，导入网页内容
                  </p>
                  <div class="flex gap-1.5">
                    <input
                      v-model="urlInput"
                      type="url"
                      placeholder="https://…"
                      class="flex-1 text-sm px-2.5 py-1.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-400 focus:border-primary-400"
                      @keyup.enter="importUrl"
                    />
                    <button
                      type="button"
                      class="px-2.5 py-1.5 bg-primary-500 text-white text-xs rounded-lg hover:bg-primary-600 disabled:opacity-40 transition-colors"
                      :disabled="!urlInput.trim() || urlLoading"
                      @click="importUrl"
                    >
                      <Loader2 v-if="urlLoading" class="w-3.5 h-3.5 animate-spin" />
                      <template v-else>导入</template>
                    </button>
                  </div>
                  <button
                    type="button"
                    class="mt-1.5 text-[11px] text-slate-400 hover:text-slate-600"
                    @click="urlMode = false"
                  >
                    返回
                  </button>
                </div>
              </div>
            </Transition>
          </div>
          <!-- 「记一下」模式开关：开启后输入的内容默认整理为记录 -->
          <button
            type="button"
            class="flex-shrink-0 flex items-center gap-1 px-2.5 py-1.5 mb-0.5 rounded-full text-xs transition-colors"
            :class="
              recordMode
                ? 'bg-orange-100 text-orange-600 shadow-sm'
                : 'bg-slate-100 text-slate-400 hover:text-slate-600 hover:bg-slate-200'
            "
            :title="
              recordMode ? '已开启：内容将整理为记录，点击关闭' : '开启后，输入的内容默认整理为记录'
            "
            @click="recordMode = !recordMode"
          >
            <PenLine class="w-3.5 h-3.5" />
            记一下
          </button>
          <textarea
            ref="textareaEl"
            v-model="input"
            rows="1"
            :placeholder="
              recordMode
                ? '记一条：内容将整理为记录入库'
                : '说点什么，Enter 发送，Shift + Enter 换行'
            "
            class="flex-1 text-sm text-slate-800 resize-none focus:outline-none leading-6 max-h-36 bg-transparent py-1.5"
            @input="autoGrow"
            @paste="onPaste"
            @keydown.enter.exact.prevent="send"
          />
          <button
            type="button"
            class="p-2 rounded-xl transition-colors flex-shrink-0"
            :class="
              input.trim() && !sending
                ? 'bg-primary-500 text-white hover:bg-primary-600'
                : 'bg-slate-100 text-slate-300'
            "
            :disabled="!input.trim() || sending"
            @click="send"
          >
            <ArrowUp class="w-4 h-4" />
          </button>
        </div>

        <input
          ref="fileInputEl"
          type="file"
          multiple
          :accept="FILE_INPUT_ACCEPT"
          class="hidden"
          @change="onFileSelect"
        />
        <p class="mt-1.5 text-center text-[10px] text-slate-400">
          支持图片 {{ IMAGE_EXT_HINT }}（可粘贴）、文档 .txt / .md / .json / .pdf / .doc / .docx
        </p>
      </div>
    </footer>

    <CitationDrawer :citation="activeCitation" @close="activeCitation = null" />
  </div>
</template>

<script setup lang="ts">
import {
  ArrowUp,
  Bell,
  Check,
  ChevronDown,
  FileText,
  FileUp,
  Library,
  Link2,
  Loader2,
  PenLine,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-vue-next'
import {
  apiGet,
  apiPatch,
  apiPost,
  apiUpload,
  type Citation,
  type CreateEntryPayload,
  type DocumentRow,
  type EntryCard as EntryCardData,
  type ExtractDraftResponse,
  type ExtractResponse,
  type ExtractResumeResponse,
  type PlanCapabilities,
  type PlanDraft,
  type PlanRow,
  type PlanStepResponse,
  type RemindersResponse,
  type SessionDetail,
  type SessionMessage,
  type SessionSummary,
} from '~/utils/api'
import { citationFromEvent, renderAnswer } from '~/utils/markdown'
import {
  IMAGE_ACCEPT,
  IMAGE_EXT_HINT,
  isImageFile,
  useImageUpload,
} from '~/composables/useImageUpload'

type CardState = 'pending' | 'confirmed' | 'ignored' | 'editing'

interface UiCard {
  key: string
  card: EntryCardData
  state: CardState
  saving: boolean
}

interface UploadChip {
  id: string
  name: string
  status: 'uploading' | 'done' | 'error'
}

type AttachmentStatus = 'uploading' | 'processing' | 'ready' | 'failed'

interface UiAttachment {
  /** image = 图片气泡；file = 文档附件（含历史里的「上传文档」） */
  kind?: 'image' | 'file'
  name: string
  sizeLabel: string
  /** 图片对应的文档 id，刷新后用它请求 /api/documents/:id/file */
  documentId?: string
  /** 本地预览地址（blob:），上传成功后仍可继续显示 */
  previewUrl?: string
  /** 本地图片项 id，用于上传状态回写 */
  uploadId?: string
  uploadStatus?: AttachmentStatus
}

interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  attachment?: UiAttachment
  cards?: UiCard[]
  /** 图模式下未确认草稿的 thread id，confirm 时走 resume */
  threadId?: string
  /** 规划草稿：可编辑后确认入库 */
  planDraft?: PlanDraft
  planThreadId?: string
  citations?: Citation[]
  missing?: string[]
  degraded?: boolean
  general?: boolean
  loading?: boolean
  /** 思考过程（真实处理阶段），流式逐条追加 */
  thinking?: string
  error?: string
}

const ACCEPT_EXTS = ['.txt', '.md', '.json', '.pdf', '.doc', '.docx']
/** 文件选择框同时允许文档与图片 */
const FILE_INPUT_ACCEPT = `${ACCEPT_EXTS.join(',')},${IMAGE_ACCEPT}`

/** 刷新后恢复未确认草稿：只保存最近一个 thread */
const PENDING_EXTRACT_KEY = 'ai-study:pending-extract'
/** 刷新后恢复待回答/待确认的规划草稿 */
const PENDING_PLAN_KEY = 'ai-study:pending-plan'

const examples = [
  '下周有什么安排',
  '我习惯用什么技术风格',
  '每周一上午九点开周会',
  '帮我规划学完前端工程化',
]

const messages = ref<UiMessage[]>([])
const input = ref('')
const sending = ref(false)
/** Embedding 降级状态：true 表示当前仅 BM25 生效，语义检索不可用 */
const embeddingMock = ref(false)
/** 重嵌进行中：API 恢复后正在重建 hash 向量的语义索引 */
const reembeddingInProgress = ref(false)
/** 「记一下」模式：开启后输入的内容默认走整理入库，不再需要关键词 */
const recordMode = ref(false)
const sessionId = ref<string | null>(null)
const activeCitation = ref<Citation | null>(null)
const scrollEl = ref<HTMLElement | null>(null)
const textareaEl = ref<HTMLTextAreaElement | null>(null)
const fileInputEl = ref<HTMLInputElement | null>(null)
const uploads = ref<UploadChip[]>([])
const dragging = ref(false)
const libraryOpen = useState<boolean>('libraryOpen', () => false)
const panelOpen = ref(false)
const urlMode = ref(false)
const urlInput = ref('')
const urlLoading = ref(false)
const reminders = ref<RemindersResponse>({ today: [], tomorrow: [] })
const reminderOpen = ref(false)
const reminderCount = computed(() => reminders.value.today.length + reminders.value.tomorrow.length)
/** 待回答追问的规划草稿（下一次输入作为补充回答） */
const pendingPlan = ref<{ threadId: string; stage: 'ask' } | null>(null)
const planAiEnabled = ref(true)

/** 今日/明日提醒：进对话页拉一次，确认卡片入库后再刷新（spec 阶段 10） */
const fetchReminders = async () => {
  try {
    reminders.value = await apiGet<RemindersResponse>('/api/reminders')
  } catch {
    /* 后端未启动时静默 */
  }
}

const fmtClock = (ms: number): string => {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const uid = () => Math.random().toString(36).slice(2, 10)

const openLibrary = () => {
  closePanel()
  libraryOpen.value = true
}

const closePanel = () => {
  panelOpen.value = false
  urlMode.value = false
  urlInput.value = ''
}

const pickFiles = () => {
  closePanel()
  fileInputEl.value?.click()
}

/** 面板里的「粘贴链接」：同步导入网页，反馈解析结果 */
const importUrl = async () => {
  const url = urlInput.value.trim()
  if (!url || urlLoading.value) return
  urlLoading.value = true
  try {
    const doc = await apiPost<{ id: string; name: string; chunkCount: number }>(
      '/api/rag/documents/url',
      { url },
    )
    const sid = await ensureSession(doc.name || url)
    await persistMessage(sid, 'user', `导入链接：${url}`)
    const ack = `《${doc.name}》解析成功。`
    messages.value.push({ id: uid(), role: 'assistant', content: ack })
    await persistMessage(sid, 'assistant', ack)
    closePanel()
  } catch (error) {
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: '',
      error: friendlyError(error),
    })
  } finally {
    urlLoading.value = false
    await scrollToBottom()
  }
}

/** 出站/上游错误统一转成可读文案，避免把原始堆栈或内部信息暴露给用户 */
const friendlyError = (error: unknown): string => {
  const msg = (error as Error)?.message ?? '请求失败'
  if (/不允许读取本机或内网|网页地址/.test(msg)) return '这个链接无法读取，请换一个公开网页地址。'
  if (/网页读取失败|不支持读取该内容类型|内容过大|跳转次数/.test(msg))
    return '网页抓取失败，请稍后重试或换一个链接。'
  if (/超时|timeout/i.test(msg)) return '请求超时，请稍后重试。'
  if (/AI 请求失败|upstream|HTTP 5\d\d/.test(msg)) return 'AI 服务暂时不可用，请稍后重试。'
  return msg.length > 120 ? '操作失败，请稍后重试。' : msg
}

const scrollToBottom = async () => {
  await nextTick()
  const el = scrollEl.value
  if (el) el.scrollTop = el.scrollHeight
}

const autoGrow = () => {
  const el = textareaEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 144)}px`
}

const fillExample = (text: string) => {
  input.value = text
  nextTick(autoGrow)
}

const onAnswerClick = (event: Event) => {
  const num = citationFromEvent(event)
  if (num === null) return
  const message = messages.value.find((m) => m.citations?.some((citation) => citation.num === num))
  const citation = message?.citations?.find((item) => item.num === num)
  if (citation) activeCitation.value = citation
}

const openCitation = (citation: Citation) => {
  activeCitation.value = citation
}

// ── 会话 ────────────────────────────────────────────

const ensureSession = async (title: string): Promise<string> => {
  if (sessionId.value) return sessionId.value
  const session = await apiPost<SessionSummary>('/api/sessions', { title: title.slice(0, 20) })
  sessionId.value = session.id
  return session.id
}

const persistMessage = async (
  sid: string,
  role: 'user' | 'assistant',
  content: string,
  metadata?: Record<string, unknown>,
) => {
  await apiPost<SessionMessage>(`/api/sessions/${sid}/messages`, {
    role,
    content,
    ...(metadata ? { metadata } : {}),
  })
}

const startNewChat = () => {
  sessionId.value = null
  messages.value = []
  input.value = ''
  uploads.value = []
  imageUpload.reset()
  pendingPlan.value = null
  localStorage.removeItem(PENDING_PLAN_KEY)
  nextTick(autoGrow)
}

const parseMeta = (metadata: SessionMessage['metadata']): Record<string, unknown> => {
  if (!metadata) return {}
  if (typeof metadata === 'object') return metadata
  try {
    return JSON.parse(metadata) as Record<string, unknown>
  } catch {
    return {}
  }
}

const loadLatestSession = async () => {
  try {
    const sessions = await apiGet<SessionSummary[]>('/api/sessions')
    if (sessions.length === 0) return
    const detail = await apiGet<SessionDetail>(`/api/sessions/${sessions[0].id}`)
    sessionId.value = detail.id
    messages.value = detail.messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => {
        const meta = parseMeta(message.metadata)
        const upload = /^上传(?:文档|图片)[：:]\s*(.+)$/.exec(message.content)
        const saved = meta.attachment as Record<string, unknown> | undefined
        let attachment: UiAttachment | undefined
        if (saved?.kind === 'image' && typeof saved.documentId === 'string') {
          attachment = {
            kind: 'image',
            name: String(saved.name ?? upload?.[1] ?? '图片'),
            sizeLabel: formatSize(Number(saved.size ?? 0)),
            documentId: saved.documentId,
            uploadStatus: 'ready',
          }
        } else if (upload) {
          attachment = { kind: 'file', name: upload[1], sizeLabel: '' }
        }
        return {
          id: message.id,
          role: message.role as 'user' | 'assistant',
          content: attachment ? '' : message.content,
          attachment,
          citations: message.citations ?? undefined,
          missing: Array.isArray(meta.missing) ? (meta.missing as string[]) : [],
          degraded: meta.degraded === true,
        }
      })
    await scrollToBottom()
  } catch {
    /* 后端未启动时保持空态 */
  }
}

onMounted(async () => {
  void loadLatestSession()
  void fetchReminders()
  void restorePendingDraft()
  void restorePendingPlan()
  try {
    const capabilities = await apiGet<PlanCapabilities>('/api/plans/capabilities')
    planAiEnabled.value = capabilities.aiEnabled
  } catch {
    /* 后端未启动时保持默认，真正生成时会给出错误 */
  }
})

// ── 文档上传 ────────────────────────────────────────

const formatSize = (bytes: number): string => {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const isSupported = (name: string): boolean => {
  const dot = name.lastIndexOf('.')
  return dot >= 0 && ACCEPT_EXTS.includes(name.slice(dot).toLowerCase())
}

const removeChip = (id: string) => {
  uploads.value = uploads.value.filter((chip) => chip.id !== id)
}

/** 上传后文档在后台解析，轮询列表直到终态再反馈结果 */
const waitForDocument = async (id: string): Promise<DocumentRow | null> => {
  for (let i = 0; i < 25; i++) {
    await new Promise((resolve) => setTimeout(resolve, 700))
    try {
      const list = await apiGet<DocumentRow[]>('/api/documents')
      const doc = list.find((item) => item.id === id)
      if (!doc) return null
      if (doc.status !== 'processing') return doc
    } catch {
      /* 后台写库时偶发失败，继续轮询 */
    }
  }
  return null
}

// ── 图片上传（粘贴 / 选择 / 拖拽） ───────────────────

const bffBase = (): string => String(useRuntimeConfig().public.bffUrl ?? '').replace(/\/$/, '')

/** 图片气泡地址：优先本地预览，刷新后走鉴权读图接口 */
const attachmentSrc = (attachment: UiAttachment): string =>
  attachment.previewUrl ||
  (attachment.documentId ? `${bffBase()}/api/documents/${attachment.documentId}/file` : '')

const openAttachment = (attachment: UiAttachment) => {
  const src = attachmentSrc(attachment)
  if (src) window.open(src, '_blank', 'noopener')
}

const findMessageByUpload = (uploadId: string): UiMessage | undefined =>
  messages.value.find((message) => message.attachment?.uploadId === uploadId)

const imageUpload = useImageUpload({
  maxCount: 3,
  maxSizeMB: 10,
  onError: (message) => {
    messages.value.push({ id: uid(), role: 'assistant', content: '', error: message })
    void scrollToBottom()
  },
  onAdded: (item) => {
    messages.value.push({
      id: uid(),
      role: 'user',
      content: '',
      attachment: {
        kind: 'image',
        name: item.name,
        sizeLabel: formatSize(item.size),
        previewUrl: item.previewUrl,
        uploadId: item.id,
        uploadStatus: 'uploading',
      },
    })
    void scrollToBottom()
  },
  onUploaded: (item) => {
    const message = findMessageByUpload(item.id)
    if (message?.attachment) message.attachment.uploadStatus = 'processing'
    void (async () => {
      const sid = await ensureSession(`图片 ${item.name}`)
      // content 不能为空（会话消息校验 min(1)），用固定前缀兼容旧历史的还原逻辑
      await persistMessage(sid, 'user', `上传图片：${item.name}`, {
        attachment: {
          kind: 'image',
          documentId: item.documentId,
          name: item.name,
          size: item.size,
        },
      })
    })().catch(() => {
      /* 会话持久化失败不阻塞上传 */
    })
  },
  onSettled: (item) => {
    const message = findMessageByUpload(item.id)
    if (message?.attachment) message.attachment.uploadStatus = item.status
    if (item.status === 'failed') {
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: '',
        error: `《${item.name}》图片识别失败：${item.error || '请稍后重试'}`,
      })
    }
    void scrollToBottom()
  },
})

/** 输入框粘贴：剪切板里有图片时交给 hook，纯文本粘贴不受影响 */
const onPaste = (event: ClipboardEvent) => {
  if (!imageUpload.handlePaste(event)) return
  nextTick(autoGrow)
}

const uploadFiles = async (files: File[]) => {
  if (files.length === 0) return

  for (const file of files) {
    if (!isSupported(file.name)) {
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: '',
        error: `不支持的文件格式：${file.name}`,
      })
      continue
    }

    const sid = await ensureSession(file.name)
    uploads.value.push({ id: uid(), name: file.name, status: 'uploading' })
    // 同 askAI：取回代理，否则后续改 status 不会触发进度更新
    const chip = uploads.value[uploads.value.length - 1]
    messages.value.push({
      id: uid(),
      role: 'user',
      content: '',
      attachment: { name: file.name, sizeLabel: formatSize(file.size) },
    })
    await scrollToBottom()

    try {
      const form = new FormData()
      form.append('file', file)
      const created = await apiUpload<{ id: string; name: string; status: string }>(
        '/api/documents/upload',
        form,
      )
      const doc = await waitForDocument(created.id)

      chip.status = doc?.status === 'failed' ? 'error' : 'done'
      await persistMessage(sid, 'user', `上传文档：${file.name}`)

      let ack: string
      if (!doc || doc.status === 'processing') {
        ack = `《${file.name}》还在解析中，稍等片刻就能就它提问。`
      } else if (doc.status === 'ready') {
        ack = `《${file.name}》解析成功。`
      } else {
        ack = `《${file.name}》解析失败，可能是空文档、扫描件或格式不支持。`
      }
      messages.value.push({ id: uid(), role: 'assistant', content: ack })
      await persistMessage(sid, 'assistant', ack)
      setTimeout(() => removeChip(chip.id), 1800)
    } catch (error) {
      chip.status = 'error'
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: '',
        error: (error as Error).message,
      })
    }
    await scrollToBottom()
  }
}

const onFileSelect = (event: Event) => {
  const target = event.target as HTMLInputElement
  const files = target.files ? Array.from(target.files) : []
  target.value = ''
  const images = files.filter(isImageFile)
  const documents = files.filter((file) => !isImageFile(file))
  if (images.length > 0) imageUpload.add(images)
  if (documents.length > 0) void uploadFiles(documents)
}

let dragDepth = 0
const onDragLeave = () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}

const onDrop = (event: DragEvent) => {
  dragDepth = 0
  dragging.value = false
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length === 0) return
  // 图片走后端识别链路，文档走原有解析链路
  const images = files.filter(isImageFile)
  const documents = files.filter((file) => !isImageFile(file))
  if (images.length > 0) imageUpload.add(images)
  if (documents.length > 0) void uploadFiles(documents)
}

// ── 发送 ────────────────────────────────────────────

/**
 * 信息存储意图关键词：命中才走「整理入库」，其余一律按问答处理（直接用知识回答）。
 * 默认问答是安全选择——把问题误判成存储会生成空卡片，反过来只是少一次主动整理。
 */
const looksLikeStorage = (text: string): boolean =>
  /记住|帮我记|记一下|记下来|记一条|记录一下|存一下|存一条|提醒我|别忘了|备忘|收藏一下|加个日程|帮我安排|取消|不去了|删掉|删除|移除|忘了|不要这条|改期不了|不用了|作罢|改到|改期|改成|改为|推迟|提前|换到|挪到|调整到/.test(
    text,
  )

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** 打字机：把一段文字逐字追加到消息字段，每帧 2 个字符 */
const typeAppend = async (msg: UiMessage, field: 'thinking' | 'content', text: string) => {
  const chars = Array.from(text)
  for (let index = 0; index < chars.length; index += 2) {
    const piece = chars.slice(index, index + 2).join('')
    if (field === 'thinking') msg.thinking = (msg.thinking ?? '') + piece
    else msg.content += piece
    if (index % 24 === 0) await scrollToBottom()
    await sleep(14)
  }
}

interface ChatStreamMeta {
  citations?: Citation[]
  missing?: string[]
  degraded?: boolean
  general?: boolean
  embeddingMock?: boolean
}

/** 消费 /api/chat/stream 的 SSE：思考阶段逐条打字，回答到达后打字机输出 */
const streamAnswer = async (text: string, sid: string | null, msg: UiMessage) => {
  const base = String(useRuntimeConfig().public.bffUrl ?? '').replace(/\/$/, '')
  const response = await fetch(`${base}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ message: text, sessionId: sid }),
  })

  if (!response.ok || !response.body) {
    let message = `请求失败（${response.status}）`
    try {
      const data = (await response.json()) as { error?: { message?: string } }
      message = data.error?.message ?? message
    } catch {
      /* 非 JSON 错误体 */
    }
    throw new Error(message)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let answerText = ''
  let meta: ChatStreamMeta | null = null

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const blocks = buffer.split('\n\n')
    buffer = blocks.pop() ?? ''

    for (const block of blocks) {
      let event = 'message'
      const dataLines: string[] = []
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
      }
      if (dataLines.length === 0) continue

      const data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>

      if (event === 'thinking') {
        const line = String(data.text ?? '')
        if (!line) continue
        if (msg.thinking) msg.thinking += '\n'
        await typeAppend(msg, 'thinking', line)
        await scrollToBottom()
      } else if (event === 'answer') {
        answerText = String(data.text ?? '')
        msg.loading = false
      } else if (event === 'meta') {
        meta = data as ChatStreamMeta
      } else if (event === 'error') {
        throw new Error(String(data.message ?? '回答失败'))
      }
    }
  }

  msg.content = ''
  await typeAppend(msg, 'content', answerText)

  if (meta) {
    msg.citations = meta.citations
    msg.missing = meta.missing
    msg.degraded = meta.degraded ?? false
    msg.general = meta.general ?? false
    const wasMock = embeddingMock.value
    embeddingMock.value = meta.embeddingMock ?? false
    if (wasMock && !embeddingMock.value) void pollReembedStatus()
  }
}

const askAI = async (text: string, sid: string) => {
  messages.value.push({ id: uid(), role: 'assistant', content: '', loading: true })
  // 必须取回数组里的响应式代理再改属性：直接改 push 进去的原始对象不会触发视图更新，
  // 表现为「接口早已返回、页面却一直转圈，只有刷新后才看到结果」。
  const placeholder = messages.value[messages.value.length - 1]
  await scrollToBottom()

  try {
    await streamAnswer(text, sid, placeholder)
  } catch (error) {
    placeholder.loading = false
    placeholder.error = friendlyError(error)
  }
  await scrollToBottom()
}

/** 轮询重嵌状态：API 恢复后检查是否有 hash 向量待重嵌 */
let reembedPollTimer: ReturnType<typeof setInterval> | null = null
const pollReembedStatus = async () => {
  if (reembedPollTimer) return
  const check = async () => {
    try {
      const res = await $fetch<{
        ok: boolean
        data: { reembed: { pending: number; inProgress: boolean } }
      }>('/api/cost/settings')
      const status = res.data?.reembed
      if (!status || (status.pending === 0 && !status.inProgress)) {
        reembeddingInProgress.value = false
        if (reembedPollTimer) {
          clearInterval(reembedPollTimer)
          reembedPollTimer = null
        }
        return
      }
      reembeddingInProgress.value = true
    } catch {
      // 轮询失败不阻塞，下次重试
    }
  }
  await check()
  if (reembeddingInProgress.value) {
    reembedPollTimer = setInterval(check, 5000)
  }
}

const send = async () => {
  const text = input.value.trim()
  if (!text || sending.value) return

  sending.value = true
  input.value = ''
  nextTick(autoGrow)

  try {
    const sid = await ensureSession(text)
    messages.value.push({ id: uid(), role: 'user', content: text })
    await scrollToBottom()

    // 追问中：本条输入作为规划补充回答
    if (pendingPlan.value?.stage === 'ask' && !recordMode.value) {
      await continuePlan(text, sid)
      return
    }

    // 长期规划意图：走规划图（先检索知识库，再决定是否追问）
    if (
      planAiEnabled.value &&
      !recordMode.value &&
      !looksLikeStorage(text) &&
      isPlanRequest(text)
    ) {
      await generatePlan(text, sid)
      return
    }

    if (!recordMode.value && !looksLikeStorage(text)) {
      await askAI(text, sid)
      return
    }

    // 入库路径：先挂加载占位（一致性校验可能带反馈重试，耗时可达几十秒）
    const pending: UiMessage = { id: uid(), role: 'assistant', content: '', loading: true }
    messages.value.push(pending)
    await scrollToBottom()

    let extracted: ExtractResponse
    try {
      extracted = await apiPost<ExtractResponse>('/api/extract', { text, sessionId: sid }, 75_000)
    } finally {
      messages.value = messages.value.filter((m) => m.id !== pending.id)
    }

    if (extracted.intent === 'record' && extracted.entries.length > 0) {
      await persistMessage(sid, 'user', text)
      const summary = `整理出 ${extracted.entries.length} 条记录，请确认入库`
      await persistMessage(sid, 'assistant', summary)
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: summary,
        threadId: extracted.threadId ?? undefined,
        cards: extracted.entries.map((card, index) => ({
          key: card.key ?? `${index}-${card.title}`,
          card,
          state: 'pending',
          saving: false,
        })),
      })
      if (extracted.threadId) {
        localStorage.setItem(PENDING_EXTRACT_KEY, extracted.threadId)
      }
    } else if (
      extracted.intent === 'cancel' ||
      extracted.intent === 'delete' ||
      extracted.intent === 'update'
    ) {
      // 取消/删除/改期：直接展示后端返回的操作结果摘要
      await persistMessage(sid, 'user', text)
      const fallback =
        extracted.intent === 'cancel'
          ? '已取消。'
          : extracted.intent === 'delete'
            ? '已删除。'
            : '已更新。'
      const reply = extracted.reply || fallback
      await persistMessage(sid, 'assistant', reply)
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: reply,
      })
      void fetchReminders()
    } else if (extracted.failed) {
      // 抽取降级：直接展示后端降级话术，不再二次调用问答（避免重复等待）
      // 若后端已将原文落库为 draft 草稿，追加草稿链接方便用户后续处理
      let content = extracted.reply || '整理失败了，请稍后重试'
      if (extracted.draftEntryId) {
        content += `\n\n原文已保存为草稿，可在「记忆」中查看编辑。`
      }
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content,
      })
    } else {
      await askAI(text, sid)
    }
  } catch (error) {
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: '',
      error: (error as Error).message,
    })
  } finally {
    sending.value = false
    await scrollToBottom()
  }
}

// ── 抽取卡片 ────────────────────────────────────────

const pendingCount = (message: UiMessage): number =>
  (message.cards ?? []).filter((item) => item.state === 'pending').length

// ── 草稿确认：图模式走 resume，旧模式直接写 entries ──

type ResumeAction = 'skip' | 'merge' | 'create'

interface ResumeEdit {
  key: string
  action: ResumeAction
  entryId?: string
  payload: {
    type: EntryCardData['type']
    title: string
    content: string
    startAt: number | null
    endAt: number | null
    recurrence: EntryCardData['recurrence']
    confidence?: number
  }
}

const toResumePayload = (payload: CreateEntryPayload): ResumeEdit['payload'] => ({
  type: payload.type,
  title: payload.title,
  content: payload.content,
  startAt: payload.startAt ?? null,
  endAt: payload.endAt ?? null,
  recurrence: payload.recurrence ?? null,
  confidence: payload.confidence,
})

const cardResumePayload = (card: EntryCardData): ResumeEdit['payload'] => ({
  type: card.type,
  title: card.title,
  content: card.content,
  startAt: card.time?.start ?? null,
  endAt: card.time?.end ?? null,
  recurrence: card.recurrence,
  confidence: card.confidence,
})

/** 卡片当前对应的处理动作（编辑态一律按新建处理） */
const resumeActionFor = (item: UiCard): ResumeAction => {
  const dup = item.card.duplicate
  if (item.state !== 'editing' && dup?.action === 'skip') return 'skip'
  if (item.state !== 'editing' && dup?.action === 'merge' && dup.entryId) return 'merge'
  return 'create'
}

const toResumeEdit = (item: UiCard, payload: ResumeEdit['payload']): ResumeEdit => {
  const action = resumeActionFor(item)
  return {
    key: item.key,
    action,
    entryId: action === 'merge' ? item.card.duplicate?.entryId : undefined,
    payload,
  }
}

const applyResumeResponse = (message: UiMessage, response: ExtractResumeResponse) => {
  if (response.done || !response.interrupted) {
    message.threadId = undefined
    localStorage.removeItem(PENDING_EXTRACT_KEY)
  }
}

const confirmCard = async (message: UiMessage, item: UiCard, payload: CreateEntryPayload) => {
  item.saving = true
  try {
    // 图模式：确认动作提交给抽取图，由 commit 节点统一入库
    if (message.threadId) {
      const response = await apiPost<ExtractResumeResponse>(
        `/api/extract/${encodeURIComponent(message.threadId)}/resume`,
        { cards: [toResumeEdit(item, toResumePayload(payload))] },
        75_000,
      )
      item.state = 'confirmed'
      applyResumeResponse(message, response)
      void fetchReminders()
      return
    }

    const dup = item.card.duplicate
    // 编辑态保存：用户可能改了标题/内容，前端判重已失效，交给后端兜底重新判重
    const isEditing = item.state === 'editing'

    // exact：记录已存在，无需任何写操作
    if (!isEditing && dup?.action === 'skip') {
      item.state = 'confirmed'
      return
    }

    // similar：把新信息合并进已有条目（更新，不新建）
    if (!isEditing && dup?.action === 'merge' && dup.entryId) {
      await apiPatch(`/api/entries/${dup.entryId}`, {
        content: payload.content,
        startAt: payload.startAt ?? null,
        endAt: payload.endAt ?? null,
      })
      item.state = 'confirmed'
      void fetchReminders()
      return
    }

    // create / 编辑态保存 / 无判重：走 POST，带 merge 兜底防重复
    await apiPost('/api/entries', { ...payload, onDuplicate: 'merge' })
    item.card = { ...item.card, ...payload } as EntryCardData
    item.state = 'confirmed'
    void fetchReminders()
  } catch (error) {
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: '',
      error: (error as Error).message,
    })
  } finally {
    item.saving = false
  }
}

/** 忽略：图模式下同步告知后端跳过，避免刷新后草稿又出现 */
const ignoreCard = async (message: UiMessage, item: UiCard) => {
  item.state = 'ignored'
  if (!message.threadId) return

  item.saving = true
  try {
    const response = await apiPost<ExtractResumeResponse>(
      `/api/extract/${encodeURIComponent(message.threadId)}/resume`,
      {
        cards: [{ key: item.key, action: 'skip', payload: cardResumePayload(item.card) }],
      },
      75_000,
    )
    applyResumeResponse(message, response)
  } catch (error) {
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: '',
      error: (error as Error).message,
    })
  } finally {
    item.saving = false
  }
}

const confirmAll = async (message: UiMessage) => {
  const pending = (message.cards ?? []).filter((item) => item.state === 'pending')

  if (message.threadId) {
    try {
      const response = await apiPost<ExtractResumeResponse>(
        `/api/extract/${encodeURIComponent(message.threadId)}/resume`,
        {
          cards: pending.map((item) => toResumeEdit(item, cardResumePayload(item.card))),
        },
        75_000,
      )
      pending.forEach((item) => {
        item.state = 'confirmed'
      })
      applyResumeResponse(message, response)
      void fetchReminders()
    } catch (error) {
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: '',
        error: (error as Error).message,
      })
    }
    return
  }

  for (const item of pending) {
    const payload: CreateEntryPayload = {
      type: item.card.type,
      title: item.card.title,
      content: item.card.content,
      status: 'active',
      startAt: item.card.time?.start ?? null,
      endAt: item.card.time?.end ?? null,
      recurrence: item.card.recurrence,
      sourceType: 'conversation',
      confidence: item.card.confidence,
    }
    await confirmCard(message, item, payload)
  }
}

/** 长期规划意图：规划词 + 时间跨度/明确请求 */
const isPlanRequest = (text: string): boolean => {
  if (text.length < 4) return false
  if (!/规划|计划|路线图|方案|目标拆解|学习路径/.test(text)) return false
  if (/^(帮我|给我|替我|请帮我)/.test(text) && /(规划|计划|方案|目标)/.test(text)) return true
  return /长期|年度|季度|半年|未来|个月|一年|三年|今年|明年|阶段|路线/.test(text)
}

const planQuestionsText = (questions: string[]): string =>
  `为了把这份长期规划做得更贴合你的情况，我还想确认：\n${questions
    .map((question, index) => `${index + 1}. ${question}`)
    .join('\n')}\n\n可以一次回复，或逐条说明。`

const savePendingPlan = (threadId: string | null) => {
  if (!threadId) {
    localStorage.removeItem(PENDING_PLAN_KEY)
    return
  }
  localStorage.setItem(PENDING_PLAN_KEY, JSON.stringify({ threadId }))
}

/** 根据规划图返回的步骤渲染消息 / 追问状态 */
const handlePlanStep = async (step: PlanStepResponse, sid: string) => {
  if (step.stage === 'ask') {
    pendingPlan.value = { threadId: step.threadId, stage: 'ask' }
    savePendingPlan(step.threadId)
    const content = planQuestionsText(step.questions ?? [])
    await persistMessage(sid, 'assistant', content)
    messages.value.push({ id: uid(), role: 'assistant', content })
  } else if (step.stage === 'confirm' && step.draft) {
    pendingPlan.value = null
    savePendingPlan(null)
    const summary = step.draft.grounded
      ? '已结合知识库生成规划草稿，可编辑后确认入库'
      : '知识库暂未覆盖相关内容，以下是通用规划草稿，可编辑后确认入库'
    await persistMessage(sid, 'assistant', summary)
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: summary,
      planDraft: step.draft,
      planThreadId: step.threadId,
    })
  } else {
    pendingPlan.value = null
    savePendingPlan(null)
    const content = step.savedPlan
      ? `规划《${step.savedPlan.title}》已保存，可在「规划」页查看。`
      : '已放弃这份规划草稿。'
    await persistMessage(sid, 'assistant', content)
    messages.value.push({ id: uid(), role: 'assistant', content })
  }
  await scrollToBottom()
}

const generatePlan = async (text: string, sid: string) => {
  const pending: UiMessage = { id: uid(), role: 'assistant', content: '', loading: true }
  messages.value.push(pending)
  await scrollToBottom()
  try {
    const step = await apiPost<PlanStepResponse>(
      '/api/plans/generate',
      { goal: text, sessionId: sid },
      120_000,
    )
    await persistMessage(sid, 'user', text)
    messages.value = messages.value.filter((item) => item.id !== pending.id)
    await handlePlanStep(step, sid)
  } catch (error) {
    messages.value = messages.value.filter((item) => item.id !== pending.id)
    throw error
  }
}

const continuePlan = async (text: string, sid: string) => {
  const threadId = pendingPlan.value?.threadId
  if (!threadId) return
  pendingPlan.value = null
  savePendingPlan(null)
  const pending: UiMessage = { id: uid(), role: 'assistant', content: '', loading: true }
  messages.value.push(pending)
  await scrollToBottom()
  try {
    const step = await apiPost<PlanStepResponse>(
      `/api/plans/drafts/${encodeURIComponent(threadId)}/resume`,
      { answers: [text] },
      120_000,
    )
    await persistMessage(sid, 'user', text)
    messages.value = messages.value.filter((item) => item.id !== pending.id)
    await handlePlanStep(step, sid)
  } catch (error) {
    messages.value = messages.value.filter((item) => item.id !== pending.id)
    // 继续等待回答，便于用户重试
    pendingPlan.value = { threadId, stage: 'ask' }
    savePendingPlan(threadId)
    throw error
  }
}

const onPlanDone = async (message: UiMessage, result: { savedPlan: PlanRow | null }) => {
  message.planDraft = undefined
  message.planThreadId = undefined
  const content = result.savedPlan
    ? `规划《${result.savedPlan.title}》已保存，可在「规划」页查看。`
    : '已放弃这份规划草稿。'
  messages.value.push({ id: uid(), role: 'assistant', content })
  if (sessionId.value) {
    await persistMessage(sessionId.value, 'assistant', content).catch(() => {
      /* 会话持久化失败不阻塞界面 */
    })
  }
  await scrollToBottom()
}

/** 刷新后恢复待回答/待确认的规划 */
const restorePendingPlan = async () => {
  const raw = localStorage.getItem(PENDING_PLAN_KEY)
  if (!raw) return
  let threadId = ''
  try {
    threadId = (JSON.parse(raw) as { threadId?: string }).threadId ?? ''
  } catch {
    threadId = raw
  }
  if (!threadId) {
    localStorage.removeItem(PENDING_PLAN_KEY)
    return
  }

  try {
    const step = await apiGet<PlanStepResponse>(`/api/plans/drafts/${encodeURIComponent(threadId)}`)
    if (step.stage === 'ask') {
      pendingPlan.value = { threadId, stage: 'ask' }
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: planQuestionsText(step.questions ?? []),
      })
    } else if (step.stage === 'confirm' && step.draft) {
      messages.value.push({
        id: uid(),
        role: 'assistant',
        content: '上次还有一份规划草稿待确认',
        planDraft: step.draft,
        planThreadId: threadId,
      })
    } else {
      localStorage.removeItem(PENDING_PLAN_KEY)
    }
    await scrollToBottom()
  } catch {
    // 草稿已完成或已过期：清掉本地记录即可
    localStorage.removeItem(PENDING_PLAN_KEY)
  }
}

/** 刷新后恢复未确认草稿 */
const restorePendingDraft = async () => {
  const threadId = localStorage.getItem(PENDING_EXTRACT_KEY)
  if (!threadId) return

  try {
    const draft = await apiGet<ExtractDraftResponse>(`/api/extract/${encodeURIComponent(threadId)}`)
    messages.value.push({
      id: uid(),
      role: 'assistant',
      content: `上次还有 ${draft.cards.length} 条记录待确认`,
      threadId,
      cards: draft.cards.map((card, index) => ({
        key: card.key ?? `${index}-${card.title}`,
        card,
        state: 'pending',
        saving: false,
      })),
    })
    await scrollToBottom()
  } catch {
    // 草稿已完成或已过期：清掉本地记录即可
    localStorage.removeItem(PENDING_EXTRACT_KEY)
  }
}
</script>

<style scoped>
.dot {
  width: 5px;
  height: 5px;
  border-radius: 9999px;
  background-color: #94a3b8;
  animation: bounce 1.1s infinite ease-in-out;
  display: inline-block;
}

.thinking-cursor {
  display: inline-block;
  margin-left: 1px;
  animation: thinking-blink 1s steps(2, start) infinite;
}

@keyframes thinking-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0;
  }
}

@keyframes bounce {
  0%,
  80%,
  100% {
    transform: translateY(0);
    opacity: 0.5;
  }
  40% {
    transform: translateY(-4px);
    opacity: 1;
  }
}

:deep(.answer-body p) {
  margin: 0 0 0.5rem;
}

:deep(.answer-body p:last-child) {
  margin-bottom: 0;
}

:deep(.answer-body ul),
:deep(.answer-body ol) {
  margin: 0.25rem 0 0.5rem;
  padding-left: 1.25rem;
  list-style: disc;
}

:deep(.answer-body ol) {
  list-style: decimal;
}

:deep(.answer-body code) {
  background-color: #f1f5f9;
  padding: 0.1rem 0.3rem;
  border-radius: 0.25rem;
  font-size: 0.8em;
}

:deep(.answer-body pre) {
  background-color: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  overflow-x: auto;
  margin: 0.5rem 0;
}

:deep(.answer-body pre code) {
  background: transparent;
  padding: 0;
}

:deep(.cite-chip) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1rem;
  height: 1rem;
  padding: 0 0.2rem;
  margin: 0 0.1rem;
  border-radius: 0.25rem;
  background-color: #eff6ff;
  color: #2563eb;
  font-size: 0.65rem;
  font-weight: 600;
  vertical-align: middle;
  cursor: pointer;
}

:deep(.cite-chip:hover) {
  background-color: #dbeafe;
}
</style>
