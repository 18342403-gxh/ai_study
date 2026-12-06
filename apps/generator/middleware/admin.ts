/**
 * 超管页面守卫：非超管访问 /jobs 时回到对话页。
 * 全局中间件已确保 authUser 已加载。
 */

import type { AuthUser } from '~/utils/api'

export default defineNuxtRouteMiddleware(() => {
  const auth = useState<AuthUser | null>('authUser', () => null)
  if (!auth.value || auth.value.role !== 'admin') {
    return navigateTo('/chat')
  }
})
