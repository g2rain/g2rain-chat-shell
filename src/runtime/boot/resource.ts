/**
 * 应用资源：启动时拉页面元素，供按钮权限判断。
 */

import type { PageElementStatus, PermissionProvider } from '@g2rain/platform/permission'
import { readonly, ref, watch, type WatchStopHandle } from 'vue'
import { useAccessTokenStore } from '../../platform/stores/token.store'
import { getHttpClient } from '../http'
import { getApplicationCode } from '../../shared/env'
import type { ApplicationResources, ResourcePageElement } from './types'
import { normalizeResourceApiEndpoint } from './types'

export const RESOURCES_API_PATH = '/basis/authority/resources'

class ResourceManager {
  private resources: ApplicationResources | null = null
  private initialized = false

  async init(): Promise<void> {
    await this.loadResources()
    this.initialized = true
  }

  private async loadResources(): Promise<void> {
    if (!getApplicationCode()) {
      throw new Error('应用编码未设置，请检查环境变量 VITE_APPLICATION_CODE')
    }

    try {
      const http = getHttpClient()
      const response = await http.client.get<ApplicationResources>(RESOURCES_API_PATH)
      this.resources = {
        pages: response.data?.pages || [],
        pageElements: response.data?.pageElements || [],
        apiEndpoints: (response.data?.apiEndpoints || []).map((item) =>
          normalizeResourceApiEndpoint(item as unknown as Record<string, unknown>),
        ),
      }
    } catch (error) {
      console.error('[ResourceManager] 资源加载失败:', error)
      throw error
    }
  }

  getPageElementByCode(elementCode: string): ResourcePageElement | undefined {
    return this.resources?.pageElements.find((e) => e.pageElementCode === elementCode)
  }

  hasPageElementPermission(elementCode: string): boolean {
    return this.getPageElementByCode(elementCode) !== undefined
  }

  getPageElementStatus(elementCode: string): PageElementStatus | undefined {
    return this.getPageElementByCode(elementCode)?.status
  }

  hasApiPermission(_apiUrl: string, _requestMethod: string): boolean {
    return true
  }

  async refresh(): Promise<void> {
    if (this.initialized) {
      await this.loadResources()
    }
  }

  clear(): void {
    this.resources = null
    this.initialized = false
  }
}

export const resourceManager = new ResourceManager()

/**
 * 页面元素启动：与 main-shell 的 page.boot 一致，启动时按当前身份加载一次，
 * 之后监听身份变化（SSO 回调换到 token、退出、切换为访客、切换机构或用户）重新加载或清空。
 */
class PageElementBoot {
  private stopWatch: WatchStopHandle | null = null
  private readonly revision = ref(0)

  /** 页面元素每次加载或清空后递增；页面以它为 key 重新挂载，使 v-permission 按新状态计算 */
  readonly version = readonly(this.revision)

  async start(): Promise<void> {
    this.stop()
    const tokenStore = useAccessTokenStore()
    await this.sync()
    // 逐项监听而不是监听返回数组的函数：后者每次都是新数组，普通的 token 刷新也会触发，导致整页重新挂载
    this.stopWatch = watch(
      [
        () => tokenStore.isLogin,
        () => tokenStore.token?.sessionType,
        () => tokenStore.token?.organId,
        () => tokenStore.token?.userId,
      ],
      () => {
        void this.sync()
      },
    )
  }

  stop(): void {
    if (this.stopWatch) {
      this.stopWatch()
      this.stopWatch = null
    }
  }

  /** 已登录（含匿名/会员）拉取资源权限；未登录清空 */
  private async sync(): Promise<void> {
    const tokenStore = useAccessTokenStore()
    if (!tokenStore.isLogin) {
      resourceManager.clear()
    } else {
      try {
        await resourceManager.init()
      } catch (error) {
        console.warn('[PageElementBoot] 页面元素权限加载失败:', error)
      }
    }
    this.revision.value++
  }
}

export const pageElementBoot = new PageElementBoot()

export const permissionProvider: PermissionProvider = {
  hasPageElementPermission: (elementCode) => resourceManager.hasPageElementPermission(elementCode),
  getPageElementStatus: (elementCode) => resourceManager.getPageElementStatus(elementCode),
  hasApiPermission: (apiUrl, requestMethod) => resourceManager.hasApiPermission(apiUrl, requestMethod),
}
