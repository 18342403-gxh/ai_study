/**
 * 岗位采集状态机
 *
 * 纯函数实现，不依赖 electron，便于独立校验：
 *   idle → navigating → extracting → page-done → … → done
 *   任意进行中阶段都可能进入 login / captcha（等待用户处理后 RESUME 回到 navigating）
 *   失败进入 error；用户停止进入 stopped；两者都不可直接继续。
 */

import type { JobCollectorPhase, JobCollectorState } from '../../shared/jobs.js'
import type { CollectorEvent } from './types.js'

/** 终态：不再接受推进事件 */
const TERMINAL: readonly JobCollectorPhase[] = ['done', 'error', 'stopped']

export const isTerminal = (phase: JobCollectorPhase): boolean => TERMINAL.includes(phase)

/** 初始状态 */
export const createInitialState = (): JobCollectorState => ({
  phase: 'idle',
  targetId: null,
  runId: null,
  keyword: null,
  keywordIndex: 0,
  keywordTotal: 0,
  page: 0,
  pageTotal: 0,
  collected: 0,
  inserted: 0,
  updated: 0,
  dropped: 0,
  message: '空闲',
  error: null,
  updatedAt: Date.now(),
})

/** 允许进入 login / captcha 的进行中阶段 */
const ACTIVE_PHASES: readonly JobCollectorPhase[] = [
  'navigating',
  'extracting',
  'page-done',
  'login',
  'captcha',
]

/**
 * 状态流转。非法事件原样返回旧状态，不抛错，
 * 保证采集流程中偶发事件不会中断已有进度。
 */
export const transition = (state: JobCollectorState, event: CollectorEvent): JobCollectorState => {
  const now = Date.now()

  switch (event.type) {
    case 'START':
      return {
        ...createInitialState(),
        phase: 'navigating',
        targetId: event.targetId,
        runId: event.runId,
        pageTotal: event.pageTotal,
        message: '已创建采集任务，准备打开搜索页',
        updatedAt: now,
      }

    case 'NAVIGATE':
      if (isTerminal(state.phase)) return state
      return {
        ...state,
        phase: 'navigating',
        keyword: event.keyword,
        keywordIndex: event.keywordIndex,
        keywordTotal: event.keywordTotal,
        page: event.page,
        message: `正在加载「${event.keyword}」第 ${event.page} 页`,
        error: null,
        updatedAt: now,
      }

    case 'EXTRACT':
      if (state.phase !== 'navigating') return state
      return {
        ...state,
        phase: 'extracting',
        message: `正在提取「${event.keyword}」第 ${event.page} 页岗位`,
        updatedAt: now,
      }

    case 'PAGE_DONE':
      if (state.phase !== 'extracting') return state
      return {
        ...state,
        phase: 'page-done',
        page: event.page,
        collected: event.collected,
        inserted: event.inserted,
        updated: event.updated,
        dropped: event.dropped,
        message: `第 ${event.page} 页完成，累计提取 ${event.collected} 条`,
        updatedAt: now,
      }

    case 'LOGIN':
      if (!ACTIVE_PHASES.includes(state.phase)) return state
      return {
        ...state,
        phase: 'login',
        message: event.message,
        updatedAt: now,
      }

    case 'CAPTCHA':
      if (!ACTIVE_PHASES.includes(state.phase)) return state
      return {
        ...state,
        phase: 'captcha',
        message: event.message,
        updatedAt: now,
      }

    case 'RESUME':
      if (state.phase !== 'login' && state.phase !== 'captcha') return state
      return {
        ...state,
        phase: 'navigating',
        message: '已继续采集',
        updatedAt: now,
      }

    case 'FINISH':
      if (!ACTIVE_PHASES.includes(state.phase)) return state
      return {
        ...state,
        phase: 'done',
        message: `采集完成，共提取 ${state.collected} 条`,
        updatedAt: now,
      }

    case 'FAIL':
      if (isTerminal(state.phase)) return state
      return {
        ...state,
        phase: 'error',
        error: event.error,
        message: `采集失败：${event.error}`,
        updatedAt: now,
      }

    case 'STOP':
      if (isTerminal(state.phase)) return state
      return {
        ...state,
        phase: 'stopped',
        message: '采集已停止',
        updatedAt: now,
      }

    default:
      return state
  }
}
