/**
 * 图片上传 hook — 校验 / 预览 / 上传 / 轮询 / 清理
 *
 * 职责单一，不依赖页面状态：聊天页、资料页都可以直接复用。
 * 上传复用现有 POST /api/documents/upload（kind=image），
 * 后台识别完成后文档状态变为 ready / failed。
 */

import { computed, onBeforeUnmount, ref } from 'vue'

import { apiGet, apiUpload, type DocumentRow } from '~/utils/api'

export type ImageStatus = 'uploading' | 'processing' | 'ready' | 'failed'

export interface ImageItem {
  id: string
  file: File
  name: string
  size: number
  /** 本地预览地址（URL.createObjectURL），卸载时统一释放 */
  previewUrl: string
  status: ImageStatus
  documentId?: string
  error?: string
}

export interface UseImageUploadOptions {
  /** 单次最多保留几张待发送图片 */
  maxCount?: number
  /** 单张最大体积（MB） */
  maxSizeMB?: number
  /** 校验通过、开始上传前触发 */
  onAdded?: (item: ImageItem) => void
  /** 上传接口返回 documentId 后触发（可用于持久化会话消息） */
  onUploaded?: (item: ImageItem) => void
  /** 后台识别完成（ready / failed）触发 */
  onSettled?: (item: ImageItem) => void
  /** 校验或上传失败，返回可读提示 */
  onError?: (message: string) => void
}

const IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif']

/** 文件选择框 accept（同时给扩展名与 MIME，兼容不同浏览器） */
export const IMAGE_ACCEPT = [...IMAGE_EXTS, ...IMAGE_MIME].join(',')
export const IMAGE_EXT_HINT = '.png / .jpg / .webp / .gif'

const fileExt = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot).toLowerCase() : ''
}

/** 是否图片：MIME 或扩展名命中即可（部分来源的剪贴板文件没有 MIME） */
export const isImageFile = (file: File): boolean =>
  IMAGE_MIME.includes(file.type) || IMAGE_EXTS.includes(fileExt(file.name))

const uid = (): string => Math.random().toString(36).slice(2, 10)

/** 轮询文档状态直到终态；超时返回 null（后台可能仍在识别） */
const waitForDocument = async (
  id: string,
  attempts = 60,
  intervalMs = 1000,
): Promise<DocumentRow | null> => {
  for (let i = 0; i < attempts; i++) {
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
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

export const useImageUpload = (options: UseImageUploadOptions = {}) => {
  const maxCount = options.maxCount ?? 3
  const maxSizeMB = options.maxSizeMB ?? 10

  const items = ref<ImageItem[]>([])

  const busy = computed(() =>
    items.value.some((item) => item.status === 'uploading' || item.status === 'processing'),
  )

  const uploadOne = async (item: ImageItem) => {
    item.status = 'uploading'
    const form = new FormData()
    form.append('file', item.file)
    form.append('kind', 'image')

    try {
      const created = await apiUpload<{ id: string; name: string; status: string }>(
        '/api/documents/upload',
        form,
      )
      item.documentId = created.id
      item.status = 'processing'
      options.onUploaded?.(item)

      const doc = await waitForDocument(created.id)
      if (doc && doc.status === 'ready') {
        item.status = 'ready'
      } else if (doc && doc.status === 'failed') {
        item.status = 'failed'
        item.error = doc.error || '图片识别失败'
      } else {
        item.status = 'failed'
        item.error = '图片识别耗时较长，请稍后在资料库查看结果'
      }
      options.onSettled?.(item)
    } catch (error) {
      item.status = 'failed'
      item.error = (error as Error).message || '图片上传失败'
      options.onSettled?.(item)
    }
  }

  /** 加入待发送图片；只接受图片，返回实际加入的条目 */
  const add = (files: File[]): ImageItem[] => {
    const images = files.filter(isImageFile)
    if (images.length === 0) {
      if (files.length > 0) options.onError?.(`仅支持图片（${IMAGE_EXT_HINT}）`)
      return []
    }

    const room = Math.max(0, maxCount - items.value.length)
    if (room === 0) {
      options.onError?.(`一次最多上传 ${maxCount} 张图片`)
      return []
    }

    const accepted: ImageItem[] = []
    for (const file of images.slice(0, room)) {
      if (file.size > maxSizeMB * 1024 * 1024) {
        options.onError?.(`${file.name} 超过 ${maxSizeMB}MB`)
        continue
      }

      items.value.push({
        id: uid(),
        file,
        name: file.name || `图片-${uid()}`,
        size: file.size,
        previewUrl: URL.createObjectURL(file),
        status: 'uploading',
      })
      // 取回响应式代理，后续改状态才能触发视图更新
      const item = items.value[items.value.length - 1]
      accepted.push(item)
      options.onAdded?.(item)
      void uploadOne(item)
    }

    if (images.length > room) options.onError?.(`一次最多上传 ${maxCount} 张图片`)
    return accepted
  }

  const remove = (id: string) => {
    const target = items.value.find((item) => item.id === id)
    if (!target) return
    URL.revokeObjectURL(target.previewUrl)
    items.value = items.value.filter((item) => item.id !== id)
  }

  const reset = () => {
    for (const item of items.value) URL.revokeObjectURL(item.previewUrl)
    items.value = []
  }

  /** 粘贴：剪切板里有图片时接管默认行为，纯文本粘贴不受影响 */
  const handlePaste = (event: ClipboardEvent): boolean => {
    const clipboard = event.clipboardData
    if (!clipboard) return false

    const files: File[] = []
    for (const entry of Array.from(clipboard.items)) {
      if (entry.kind !== 'file' || !entry.type.startsWith('image/')) continue
      const file = entry.getAsFile()
      if (file) files.push(file)
    }
    if (files.length === 0) return false

    event.preventDefault()
    add(files)
    return true
  }

  /** 拖拽：只处理图片，返回是否命中（文档由调用方处理） */
  const handleDrop = (event: DragEvent): boolean => {
    const files = Array.from(event.dataTransfer?.files ?? [])
    const images = files.filter(isImageFile)
    if (images.length === 0) return false
    add(images)
    return true
  }

  onBeforeUnmount(reset)

  return {
    items,
    busy,
    add,
    remove,
    reset,
    handlePaste,
    handleDrop,
  }
}
