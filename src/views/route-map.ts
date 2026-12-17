/**
 * 视图路由映射
 *
 * 仅供 g2rain-app build-config 识别页面与扫描 v-permission；
 * 不接入 chat-shell 现有路由。
 */

export interface ViewRouteConfig {
  component: () => Promise<unknown>
  name?: string
  meta: {
    titleKey: string
    titleDefault: string
    requiresAuth: boolean
    showInHome?: boolean
  }
}

export const routeMap: Record<string, ViewRouteConfig> = {
  '/chat': {
    component: () => import('@/views/ChatPage.vue'),
    name: 'Chat',
    meta: {
      titleKey: 'CS_ROUTE_CHAT',
      titleDefault: '智能体会话',
      requiresAuth: true,
      showInHome: true,
    },
  },
};
