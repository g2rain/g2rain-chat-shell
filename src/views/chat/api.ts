import { getHttpClient } from '../../runtime/http'
import type { PageData } from '../../platform/types/api.type'
import { DIRECT_UPLOAD_MAX_BYTES } from './constants'
import type {
  AgentProfileItem,
  ChatPromptTemplate,
  ChatConversation,
  ChatMessageRecord,
  ConversationCursor,
  FileObjectItem,
  MessageCursor,
  ModelProfileItem,
  ReplyAttachment,
  ScheduleRunItem,
  ScheduleTaskForm,
  ScheduleTaskItem,
  TurnEvent,
  TurnRequest,
} from './type'

const MULTIPART_HEADERS = { 'Content-Type': 'multipart/form-data' }
const PART_RETRIES = 2
/** 语音识别等待上限：略大于 model-nexus 的 transcription-timeout（60s），覆盖客户端缺省的 10s */
const TRANSCRIBE_TIMEOUT_MS = 65_000

interface FileUploadInit {
  uploadToken: string
  partSize: number
}

interface FilePart {
  partNumber: number
  size: number
}

/** PROGRESS / TITLE / RESULT 分发；GONE 交给可选回调。返回是否已到终态。 */
function dispatchTurnEvent(
  event: TurnEvent,
  onProgress: (event: TurnEvent) => void,
  onTitle: (event: TurnEvent) => void,
  onResult: (event: TurnEvent) => void,
  onGone?: () => void,
): 'RESULT' | 'GONE' | undefined {
  if (event.type === 'PROGRESS') {
    onProgress(event)
    return undefined
  }
  if (event.type === 'TITLE') {
    onTitle(event)
    return undefined
  }
  if (event.type === 'RESULT') {
    onResult(event)
    return 'RESULT'
  }
  if (event.type === 'GONE') {
    onGone?.()
    return 'GONE'
  }
  return undefined
}

export class ChatApi {
  /** 查询当前租户启用的问题模板，按配置顺序取前五条。租户标识由服务端从登录上下文注入。 */
  static async listPromptTemplates(): Promise<ChatPromptTemplate[]> {
    const http = getHttpClient()
    const res = await http.client.get<PageData<ChatPromptTemplate>>('/studio/chat_prompt_template/page', {
      pageNum: 1,
      pageSize: 5,
      status: 'ACTIVE',
      sorts: ['sortOrder,asc', 'id,asc'],
    })
    return res.data?.records ?? []
  }

  /** g2rain-agent-studio：ACTIVE 数字员工下拉（id + agentName） */
  static async listAgents(): Promise<AgentProfileItem[]> {
    const http = getHttpClient()
    const res = await http.client.get<AgentProfileItem[]>('/studio/agent_profile/options')
    return (res.data ?? []).filter((item) => item.id != null && item.agentName)
  }

  /** g2rain-model-nexus：ACTIVE 模型下拉（value 用 modelName，展示用 displayName） */
  static async listModels(): Promise<ModelProfileItem[]> {
    const http = getHttpClient()
    const res = await http.client.get<ModelProfileItem[]>('/model/model_service_profile/options')
    return (res.data ?? []).filter((item) => item.modelName)
  }

  static async listConversations(cursor?: ConversationCursor): Promise<ChatConversation[]> {
    const http = getHttpClient()
    // 只返回当前员工或访客自己的会话，服务端已按最近消息时间倒序；不传 size，用后端缺省
    const res = await http.client.get<ChatConversation[]>('/harness/chat/conversation/list', {
      ...(cursor
        ? {
            beforeTime: cursor.beforeTime,
            beforeId: cursor.beforeId,
          }
        : {}),
    })
    return res.data ?? []
  }

  static async listMessages(conversationId: string, cursor?: MessageCursor): Promise<ChatMessageRecord[]> {
    const http = getHttpClient()
    const res = await http.client.get<ChatMessageRecord[]>('/harness/chat/message/list', {
      conversationId,
      ...(cursor
        ? {
            beforeMs: cursor.beforeMs,
            beforeId: cursor.beforeId,
          }
        : {}),
    })
    return res.data ?? []
  }

  /** DELETE /harness/chat/conversation/{id} — 主键 id，非 conversationId；只能删除自己的会话 */
  static async deleteConversation(conversationId: string): Promise<void> {
    const http = getHttpClient()
    await http.client.delete(`/harness/chat/conversation/${encodeURIComponent(conversationId)}`)
  }

  /** 发起一轮对话：SSE 与普通请求共用认证（Bearer、DPoP、401 刷新重放），按事件类型分发 */
  static async sendTurn(
    req: TurnRequest,
    traceId: string,
    onProgress: (event: TurnEvent) => void,
    onTitle: (event: TurnEvent) => void,
    onResult: (event: TurnEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const http = getHttpClient()
    let gotResult = false
    const payload: TurnRequest = {
      ...req,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
    await http.client.sse<TurnEvent, TurnRequest>(
      '/harness/v1/chat/completions',
      payload,
      (event) => {
        if (dispatchTurnEvent(event, onProgress, onTitle, onResult) === 'RESULT') {
          gotResult = true
        }
      },
      { headers: { 'X-TRACE-ID': traceId }, signal },
    )
    if (!gotResult) {
      throw new Error('stream closed before RESULT')
    }
  }

  /**
   * 断线续传：GET /harness/v1/chat/stream。
   * lastEventId 可空（从头）；收到 RESULT 或 GONE 正常结束。
   */
  static async resumeTurn(
    conversationId: string,
    lastEventId: string | undefined,
    onProgress: (event: TurnEvent) => void,
    onTitle: (event: TurnEvent) => void,
    onResult: (event: TurnEvent) => void,
    onGone: () => void,
    signal?: AbortSignal,
  ): Promise<'RESULT' | 'GONE'> {
    const http = getHttpClient()
    let terminal: 'RESULT' | 'GONE' | undefined
    await http.client.sse<TurnEvent, undefined>(
      '/harness/v1/chat/stream',
      undefined,
      (event) => {
        const ended = dispatchTurnEvent(event, onProgress, onTitle, onResult, onGone)
        if (ended) terminal = ended
      },
      {
        method: 'GET',
        params: {
          conversationId,
          ...(lastEventId ? { lastEventId } : {}),
        },
        signal,
      },
    )
    if (terminal) return terminal
    throw new Error('stream closed before RESULT')
  }

  /** 刷新某条消息的附件（生成中轮询） */
  static async listMessageAttachments(messageId: string): Promise<ReplyAttachment[]> {
    const http = getHttpClient()
    const res = await http.client.get<ReplyAttachment[]>('/harness/chat/message/attachments', {
      messageId,
    })
    return res.data ?? []
  }

  // —— 定时任务 ——

  static async listMyScheduleTasks(): Promise<ScheduleTaskItem[]> {
    const http = getHttpClient()
    const res = await http.client.get<ScheduleTaskItem[]>('/harness/schedule_task/mine')
    return res.data ?? []
  }

  static async createScheduleTask(form: ScheduleTaskForm): Promise<number> {
    const http = getHttpClient()
    const res = await http.client.post<number>('/harness/schedule_task/create', form)
    return res.data
  }

  static async updateScheduleTask(id: number, form: ScheduleTaskForm): Promise<number> {
    const http = getHttpClient()
    const res = await http.client.post<number>(`/harness/schedule_task/${id}/update`, form)
    return res.data
  }

  static async pauseScheduleTask(id: number): Promise<void> {
    const http = getHttpClient()
    await http.client.post(`/harness/schedule_task/${id}/pause`)
  }

  static async resumeScheduleTask(id: number): Promise<void> {
    const http = getHttpClient()
    await http.client.post(`/harness/schedule_task/${id}/resume`)
  }

  static async runScheduleTaskNow(id: number): Promise<void> {
    const http = getHttpClient()
    await http.client.post(`/harness/schedule_task/${id}/run_now`)
  }

  static async deleteScheduleTask(id: number): Promise<void> {
    const http = getHttpClient()
    await http.client.delete(`/harness/schedule_task/${id}`)
  }

  static async listScheduleRuns(
    taskId: number,
    pageNum: number,
    pageSize: number,
  ): Promise<PageData<ScheduleRunItem>> {
    const http = getHttpClient()
    const res = await http.client.get<PageData<ScheduleRunItem>>('/harness/schedule_run/mine', {
      pageNum,
      pageSize,
      'query.taskId': taskId,
    })
    return res.data ?? { pageNum, pageSize, total: 0, totalPages: 0, records: [] }
  }

  static async listUnreadScheduleRuns(): Promise<ScheduleRunItem[]> {
    const http = getHttpClient()
    const res = await http.client.get<ScheduleRunItem[]>('/harness/schedule_run/unread')
    return res.data ?? []
  }

  static async markScheduleRunRead(id: number): Promise<void> {
    const http = getHttpClient()
    await http.client.post(`/harness/schedule_run/${id}/read`)
  }

  // —— 文件上传 / 授权链接 ——

  /** 工作区上传：小文件直传，大文件分片；不传 storageId */
  static async uploadWorkspaceFile(
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<FileObjectItem> {
    if (file.size <= DIRECT_UPLOAD_MAX_BYTES) {
      return ChatApi.uploadDirect(file, onProgress)
    }
    return ChatApi.uploadMultipart(file, onProgress)
  }

  /** 删除未发送的录音；没有删除权限或失败时不提示，由文件库到期清理 */
  static async discardVoice(fileId: number): Promise<void> {
    const http = getHttpClient()
    await http.axios.delete(`/basis/file_object/${fileId}`).catch(() => undefined)
  }

  /** 识别已上传的录音；没有人声时返回空串 */
  static async transcribe(fileId: number): Promise<string> {
    const http = getHttpClient()
    const res = await http.client.post<{ text?: string }>('/harness/chat/transcription', undefined, {
      params: { fileId },
      timeout: TRANSCRIBE_TIMEOUT_MS,
    })
    return (res.data?.text ?? '').trim()
  }

  static async createFileLink(fileId: number): Promise<string> {
    const http = getHttpClient()
    const res = await http.client.post<string>(`/basis/file_object/${fileId}/link`)
    return res.data
  }

  private static async uploadDirect(
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<FileObjectItem> {
    const http = getHttpClient()
    const form = new FormData()
    form.append('file', file)
    form.append('source', 'UPLOAD')
    onProgress?.(0)
    const res = await http.client.post<FileObjectItem>('/basis/file_object/upload', form, {
      headers: MULTIPART_HEADERS,
      onUploadProgress: (event) => {
        if (!event.total) return
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      },
    })
    onProgress?.(100)
    return res.data
  }

  private static async uploadMultipart(
    file: File,
    onProgress?: (percent: number) => void,
  ): Promise<FileObjectItem> {
    const http = getHttpClient()
    const initRes = await http.client.post<FileUploadInit>('/basis/file_object/multipart/initiate', {
      name: file.name,
      size: file.size,
    })
    const init = initRes.data
    try {
      await ChatApi.uploadParts(file, init, onProgress)
    } catch (error) {
      await http.client
        .post('/basis/file_object/multipart/abort', undefined, { params: { uploadToken: init.uploadToken } })
        .catch(() => undefined)
      throw error
    }
    const res = await http.client.post<FileObjectItem>('/basis/file_object/multipart/complete', {
      uploadToken: init.uploadToken,
      source: 'UPLOAD',
    })
    return res.data
  }

  private static async uploadParts(
    file: File,
    init: FileUploadInit,
    onProgress?: (percent: number) => void,
  ): Promise<void> {
    const http = getHttpClient()
    const total = Math.max(1, Math.ceil(file.size / init.partSize))
    let done = new Set<number>()
    for (let attempt = 0; attempt <= PART_RETRIES; attempt++) {
      try {
        for (let partNumber = 1; partNumber <= total; partNumber++) {
          if (done.has(partNumber)) continue
          const start = (partNumber - 1) * init.partSize
          const form = new FormData()
          form.append('uploadToken', init.uploadToken)
          form.append('partNumber', String(partNumber))
          form.append('file', file.slice(start, start + init.partSize))
          await http.client.post('/basis/file_object/multipart/part', form, {
            headers: MULTIPART_HEADERS,
          })
          done.add(partNumber)
          onProgress?.(Math.round((done.size / total) * 100))
        }
        return
      } catch (error) {
        if (attempt === PART_RETRIES) throw error
        const partsRes = await http.client.get<FilePart[]>('/basis/file_object/multipart/parts', {
          uploadToken: init.uploadToken,
        })
        done = new Set((partsRes.data ?? []).map((part) => part.partNumber))
      }
    }
  }
}
