/**
 * 应用资源类型：页面、页面元素、API 端点。
 */

import type { PageElementStatus } from '@g2rain/platform/permission'

export interface ResourcePage {
  pageName: string
  pageCode: string
  linkPath: string
}

export interface ResourcePageElement {
  parentId: number | null
  pageElementName: string
  pageElementCode: string
  pageElementType: string
  pageCode: string | null
  status?: PageElementStatus
}

export interface ResourceApiEndpoint {
  id?: number
  status?: string
  serviceName: string
  endpoint?: string
  routePrefix: string
  apiName: string
  method: string
  path: string
}

export function normalizeResourceApiEndpoint(raw: Record<string, unknown>): ResourceApiEndpoint {
  if (raw.routePrefix != null || raw.path != null || raw.method != null) {
    const routePrefix = String(raw.routePrefix ?? '').trim()
    let path = String(raw.path ?? '').trim()
    if (path && !path.startsWith('/')) {
      path = `/${path}`
    }
    if (!path) {
      path = '/'
    }
    return {
      id: raw.id != null ? Number(raw.id) : undefined,
      status: raw.status != null ? String(raw.status) : undefined,
      serviceName: String(raw.serviceName ?? ''),
      endpoint: raw.endpoint != null ? String(raw.endpoint) : undefined,
      routePrefix,
      apiName: String(raw.apiName ?? ''),
      method: String(raw.method ?? 'GET').toUpperCase(),
      path,
    }
  }

  const apiUrl = String(raw.apiUrl ?? '').trim()
  const method = String(raw.requestMethod ?? raw.method ?? 'GET').toUpperCase()
  const serviceName = String(raw.serviceName ?? raw.apiTag ?? '')
  const slash = apiUrl.indexOf('/', 1)
  const routePrefix = slash === -1 ? apiUrl : apiUrl.slice(0, slash)
  const path = slash === -1 ? '/' : apiUrl.slice(slash)

  return {
    id: raw.id != null ? Number(raw.id) : undefined,
    status: raw.status != null ? String(raw.status) : undefined,
    serviceName,
    endpoint: raw.endpoint != null ? String(raw.endpoint) : undefined,
    routePrefix,
    apiName: String(raw.apiName ?? ''),
    method,
    path,
  }
}

export interface ApplicationResources {
  pages: ResourcePage[]
  pageElements: ResourcePageElement[]
  apiEndpoints: ResourceApiEndpoint[]
}
