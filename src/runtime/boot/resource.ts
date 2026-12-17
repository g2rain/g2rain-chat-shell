/**
 * 应用资源：启动时拉页面元素，供按钮权限判断。
 */

import type { PageElementStatus, PermissionProvider } from '@g2rain/platform/permission'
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

const resourcePermissionProvider: PermissionProvider = {
  hasPageElementPermission: (elementCode) => resourceManager.hasPageElementPermission(elementCode),
  getPageElementStatus: (elementCode) => resourceManager.getPageElementStatus(elementCode),
  hasApiPermission: (apiUrl, requestMethod) => resourceManager.hasApiPermission(apiUrl, requestMethod),
}

/** 匿名会话查不到页面元素，前端固定放开的元素 */
const ANONYMOUS_ENABLED_ELEMENTS: ReadonlySet<string> = new Set(['chat:upload'])

/**
 * 匿名会话：{@link ANONYMOUS_ENABLED_ELEMENTS} 中的元素 ENABLED，其余 VISIBLE（显示不可点）；登录用户走资源权限。
 */
export const permissionProvider: PermissionProvider = {
  hasPageElementPermission: (elementCode) =>
    resourcePermissionProvider.hasPageElementPermission(elementCode),
  getPageElementStatus: (elementCode) => {
    try {
      if (useAccessTokenStore().isAnonymous) {
        return ANONYMOUS_ENABLED_ELEMENTS.has(elementCode) ? 'ENABLED' : 'VISIBLE'
      }
    } catch {
      // Pinia 尚未就绪时按真实权限
    }
    return resourcePermissionProvider.getPageElementStatus(elementCode)
  },
  hasApiPermission: (apiUrl, requestMethod) =>
    resourcePermissionProvider.hasApiPermission(apiUrl, requestMethod),
}
