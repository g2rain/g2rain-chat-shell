/**
 * 页面内文件授权链接缓存：过期前不重复取。
 */

import { ChatApi } from './api'
import { FILE_LINK_TTL_MS } from './constants'

interface CacheEntry {
  url: string
  expiresAt: number
  promise?: Promise<string>
}

const cache = new Map<number, CacheEntry>()

/** 取授权链接；同 fileId 并发共用一次请求 */
export async function getFileLink(fileId: number): Promise<string> {
  const now = Date.now()
  const existing = cache.get(fileId)
  if (existing && existing.expiresAt > now && existing.url) {
    return existing.url
  }
  if (existing?.promise) {
    return existing.promise
  }

  const promise = ChatApi.createFileLink(fileId)
    .then((url) => {
      cache.set(fileId, { url, expiresAt: Date.now() + FILE_LINK_TTL_MS })
      return url
    })
    .catch((error) => {
      cache.delete(fileId)
      throw error
    })

  cache.set(fileId, { url: '', expiresAt: 0, promise })
  return promise
}

export function clearFileLinkCache(): void {
  cache.clear()
}
