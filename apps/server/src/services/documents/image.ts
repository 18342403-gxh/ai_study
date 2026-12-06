/**
 * 图片解析：视觉模型识别 → Markdown（概述 + OCR 全文 + 关键信息）
 *
 * 解析器只返回文本与元信息，后续分块 / 向量化复用现有文档链路。
 * 这里再校验一次魔数，防止上传时绕过校验或文件被篡改。
 */

import type { ParseOutput } from './types.js'
import { detectImageMime } from './detect.js'
import { recognizeImage } from '../vision/index.js'

export const parseImage = async (buffer: Buffer): Promise<ParseOutput> => {
  const mime = detectImageMime(buffer)
  if (!mime) {
    throw new Error('文件内容不是有效的图片（仅支持 PNG / JPEG / WEBP / GIF，不支持 SVG）')
  }

  const result = await recognizeImage(buffer, mime)
  return {
    text: result.text,
    warnings: result.warnings,
    meta: { mime, bytes: buffer.length, visionModel: result.model },
  }
}
