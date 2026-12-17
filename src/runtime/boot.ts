import { createApp, type App } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import { G2rainUi } from '@g2rain/ui'
import { G2rainPlatformUi } from '@g2rain/ui/platform'
import { isPageElementEnabled } from '@g2rain/platform/permission'
import { createPermissionPlugin } from '@g2rain/platform/permission/vue'
import type { MainPublicProps } from '@g2rain/platform/main'
import AppRoot from '../App.vue'
import {
  emitDirectedMessage,
  openAuthBridge,
  startRequestTokenHandler,
  startRouteChangeHandler,
  startTokenInvalidHandler,
} from '../components/micro-app'
import { i18n, t } from '../platform/i18n'
import { initMainPlatform } from '../platform/main-platform'
import { initThemeController } from '../platform/theme'
import { useAccessTokenStore } from '../platform/stores/token.store'
import { useLocaleStore } from '../platform/stores/locale.store'
import { useRuntimeStore } from '../platform/stores/runtime.store'
import { useSessionStore } from '../platform/stores/session.store'
import { awaitRuntimeEnvConfig } from '../shared/env'
import { DictItemApi } from '../views/dict/api'
import { createShellRouter } from './router'
import { initHttpClient } from './http'
import { silenceNotified } from './http/notified'
import { sso } from './auth/sso'
import { startLocaleBoot } from './boot/locale.boot'
import { permissionProvider, resourceManager } from './boot/resource'
// chat 壳只承载对话 UI，不需要侧栏菜单 / 权限菜单拉数，故不启 menu.boot。
// import { startMenuBoot, setMenuBootRouter } from './boot/menu.boot'
import { ensureQiankunStarted } from '../platform/apps/qiankun-adapter'
import { rewriteMicroDeepLinkToGateway } from './navigation/sub-app-redirect'
import { installShellExtensions } from './shell-extensions'

/**
 * Target boot order (contract):
 * Vue App → Store / i18n / UI → Theme → HTTP → Session/SSO → MicroApp → Tab → mount
 */
export async function boot(): Promise<App> {
  // Wait for env-config.js (runtime SSO) before any SSO redirect
  await awaitRuntimeEnvConfig()

  // Must run before Vue Router: outside-base micro URLs would be rewritten to
  // /{context}/member/... by createHref on the first navigation.
  rewriteMicroDeepLinkToGateway()

  const app = createApp(AppRoot)
  silenceNotified(app)
  const pinia = createPinia()
  app.use(pinia)

  const localeStore = useLocaleStore()
  app.use(i18n)
  app.use(ElementPlus)
  app.use(G2rainUi, {
    translate: (key, fallback) => t(key, fallback ?? key),
    locale: () => localeStore.locale,
  })
  app.use(G2rainPlatformUi, {
    // 匿名会话经 permissionProvider 包装后为 VISIBLE，isPageElementEnabled 为 false
    permission: { isEnabled: (code) => isPageElementEnabled(permissionProvider, code) },
    onMissingProvider: (name) => {
      if ((import.meta.env as { DEV?: boolean }).DEV) {
        console.warn(`[G2rainUi] missing data provider: ${name}`)
      }
    },
    dataProviders: {
      dict: {
        loadOptions: async (params) => {
          const usageCode = params.usageCode?.trim() || params.dictCode?.trim()
          const code = params.code?.trim()
          const key = params.key?.trim() || undefined
          return DictItemApi.select({
            usageCode,
            code,
            key,
          })
        },
      },
    },
  })
  app.use(createPermissionPlugin({ provider: permissionProvider }))

  initThemeController()
  initHttpClient()

  const runtimeStore = useRuntimeStore()
  initMainPlatform({
    async updateInstanceProps(instanceId, props: Readonly<MainPublicProps>) {
      await runtimeStore.updateInstanceProps(instanceId, props)
    },
    emit(message) {
      emitDirectedMessage(message)
    },
  })

  // Optional overlay (e.g. --with-legacy) installs AdapterResolver / bridges here.
  installShellExtensions()

  startTokenInvalidHandler()
  startRequestTokenHandler()
  startRouteChangeHandler()
  openAuthBridge()
  ensureQiankunStarted()

  const router = createShellRouter()
  // chat 壳无菜单：不注入 menu.boot 的 router，也不 startMenuBoot。
  // setMenuBootRouter(router)
  app.use(router)

  sso.start()
  await useSessionStore().bootstrapSession()
  // 匿名会话不拉页面元素；登录员工才加载 chat:schedule / chat:upload 等权限
  const tokenStore = useAccessTokenStore()
  if (tokenStore.isLogin && !tokenStore.isAnonymous) {
    try {
      await resourceManager.init()
    } catch (error) {
      console.warn('[boot] 页面元素权限加载失败:', error)
    }
  } else {
    resourceManager.clear()
  }
  startLocaleBoot()
  // startMenuBoot()
  await router.isReady()
  app.mount('#app')
  return app
}
