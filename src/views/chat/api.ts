import { getHttpClient } from '../../runtime/http'
import type { PageData } from '../../platform/types/api.type'
import type {
  AgentProfileItem,
  ChatPromptTemplate,
  ChatConversation,
  ChatMessageRecord,
  ConversationCursor,
  MessageCursor,
  ModelProfileItem,
  TurnEvent,
  TurnRequest,
} from './type'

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
}
