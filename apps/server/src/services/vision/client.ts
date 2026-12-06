/**
 * 视觉模型客户端 — 图片理解 + OCR
 *
 * 复用 AI_API_URL / AI_API_KEY（OpenAI 兼容协议）：
 *   messages[0].content = [
 *     { type: 'image_url', image_url: { url: 'data:<mime>;base64,...' } },
 *     { type: 'text', text: prompt },
 *   ]
 *
 * 主模型默认 glm-4.6v-flash（免费）；遇到 429 / 5xx / 超时等可恢复错误时，
 * 切换 VISION_FALLBACK_MODEL（默认 glm-4.6v）重试一次，仍失败则抛出 VisionError。
 */

import { logger } from '../logger.js'
import { costTracker } from '../costTracker.js'

const VISION_TIMEOUT_MS = Math.max(
  5_000,
  Number.parseInt(process.env.VISION_TIMEOUT_MS || '60000', 10) || 60_000,
)
const PRIMARY_MODEL = process.env.VISION_MODEL || 'glm-4.6v-flash'
const FALLBACK_MODEL = process.env.VISION_FALLBACK_MODEL || 'glm-4.6v'
const MAX_TOKENS = Math.max(
  512,
  Number.parseInt(process.env.VISION_MAX_TOKENS || '4096', 10) || 4096,
)

export type VisionErrorCode = 'VISION_TIMEOUT' | 'VISION_FAILED'

/** 图片识别错误：带上错误码与「是否值得换模型重试」标记 */
export class VisionError extends Error {
  readonly code: VisionErrorCode
  readonly retryable: boolean

  constructor(code: VisionErrorCode, message: string, retryable = false, options?: ErrorOptions) {
    super(message, options)
    this.name = 'VisionError'
    this.code = code
    this.retryable = retryable
  }
}

export interface VisionTextResult {
  text: string
  model: string
  promptTokens: number
  completionTokens: number
  totalTokens: number
}

const getEnv = () => ({
  apiUrl: (process.env.AI_API_URL || 'https://open.bigmodel.cn/api/paas/v4').replace(/\/$/, ''),
  apiKey: process.env.AI_API_KEY || '',
})

const isTimeout = (err: unknown): boolean => {
  const name = (err as Error)?.name
  return name === 'TimeoutError' || name === 'AbortError'
}

const buildContent = (buffer: Buffer, mime: string, prompt: string) => [
  {
    type: 'image_url',
    image_url: { url: `data:${mime};base64,${buffer.toString('base64')}` },
  },
  { type: 'text', text: prompt },
]

/** 单模型调用：成功返回文本与 usage，失败抛 VisionError */
const callModel = async (
  model: string,
  buffer: Buffer,
  mime: string,
  prompt: string,
): Promise<VisionTextResult> => {
  const env = getEnv()
  if (!env.apiKey) {
    throw new VisionError('VISION_FAILED', '未配置 AI_API_KEY，无法识别图片')
  }

  const t0 = Date.now()
  let response: Response
  try {
    response = await fetch(`${env.apiUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: buildContent(buffer, mime, prompt) }],
        temperature: 0.1,
        max_tokens: MAX_TOKENS,
        stream: false,
      }),
      signal: AbortSignal.timeout(VISION_TIMEOUT_MS),
    })
  } catch (err) {
    if (isTimeout(err)) {
      throw new VisionError(
        'VISION_TIMEOUT',
        `图片识别超时（超过 ${Math.round(VISION_TIMEOUT_MS / 1000)} 秒）`,
        true,
        { cause: err },
      )
    }
    throw new VisionError('VISION_FAILED', `图片识别失败：${(err as Error).message}`, true, {
      cause: err,
    })
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '')
    const retryable = response.status === 429 || response.status >= 500
    logger.error('vision.client', '调用失败', {
      model,
      status: response.status,
      error: errText.slice(0, 200),
      costMs: Date.now() - t0,
    })
    throw new VisionError(
      'VISION_FAILED',
      `图片识别失败（${response.status}）：${errText.slice(0, 200)}`,
      retryable,
    )
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  }
  const text = data.choices?.[0]?.message?.content ?? ''
  const usage = data.usage ?? {}
  const costMs = Date.now() - t0

  costTracker.track({
    feature: 'vision',
    model,
    provider: 'zhipu',
    promptTokens: usage.prompt_tokens ?? 0,
    completionTokens: usage.completion_tokens ?? 0,
    totalTokens: usage.total_tokens ?? 0,
    costMs,
  })

  logger.info('vision.client', '调用完成', {
    model,
    costMs,
    bytes: buffer.length,
    chars: text.length,
    usage,
  })

  return {
    text,
    model,
    promptTokens: usage.prompt_tokens ?? 0,
    completionTokens: usage.completion_tokens ?? 0,
    totalTokens: usage.total_tokens ?? 0,
  }
}

/** 识别单张图片：主模型失败且可恢复时，切换兜底模型重试一次 */
export const describeImage = async (
  buffer: Buffer,
  mime: string,
  prompt: string,
): Promise<VisionTextResult> => {
  const fallback = FALLBACK_MODEL && FALLBACK_MODEL !== PRIMARY_MODEL ? FALLBACK_MODEL : null

  logger.info('vision.client', '开始识别', {
    model: PRIMARY_MODEL,
    mime,
    bytes: buffer.length,
  })

  try {
    return await callModel(PRIMARY_MODEL, buffer, mime, prompt)
  } catch (err) {
    const visionErr =
      err instanceof VisionError ? err : new VisionError('VISION_FAILED', String(err))
    if (!fallback || !visionErr.retryable) throw visionErr

    logger.warn('vision.client', '主模型失败，切换兜底模型重试', {
      from: PRIMARY_MODEL,
      to: fallback,
      code: visionErr.code,
      error: visionErr.message,
    })
    return callModel(fallback, buffer, mime, prompt)
  }
}
