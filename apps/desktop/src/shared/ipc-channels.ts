/**
 * Electron 主进程 ↔ preload 共享的 IPC 频道名常量
 * 主进程注册 handlers、preload 调用 invoke 时都引用这里，
 * 避免字符串散落、拼写错误、命名空间冲突。
 */

// ── 桌面原生能力（方案 A Phase 1-3 预留） ──────────────────
export const DESKTOP = {
  CHOOSE_DIRECTORY: 'desktop:chooseDirectory',
  SAVE_FILE: 'desktop:saveFile',
  OPEN_EXTERNAL: 'desktop:openExternal',
  GET_APP_INFO: 'desktop:getAppInfo',
  SHOW_NOTIFICATION: 'desktop:showNotification',
  FILE_DROPPED: 'desktop:fileDropped',
} as const

// ── 服务进程控制（Phase 2+ 预留） ────────────────────────────
export const SERVER = {
  SET_API_KEY: 'server:setApiKey',
  GET_STATUS: 'server:getStatus',
} as const

// ── 岗位采集（BOSS 直聘） ────────────────────────────────────
export const JOBS = {
  /** 开始采集（invoke） */
  START_SEARCH: 'jobs:startSearch',
  /** 停止采集（invoke） */
  STOP_SEARCH: 'jobs:stopSearch',
  /** 打开登录窗口（invoke） */
  OPEN_LOGIN: 'jobs:openLogin',
  /** 用户处理完验证码/登录后继续（invoke） */
  RESUME: 'jobs:resume',
  /** 查询当前采集状态（invoke） */
  GET_STATE: 'jobs:getState',
  /** 采集进度推送（主进程 → 渲染进程） */
  STATUS: 'jobs:status',
} as const

export type IpcChannel =
  | (typeof DESKTOP)[keyof typeof DESKTOP]
  | (typeof SERVER)[keyof typeof SERVER]
  | (typeof JOBS)[keyof typeof JOBS]
