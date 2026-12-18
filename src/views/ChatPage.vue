<template>
  <div class="chat-page" :class="{ 'is-compact': compact }">
    <ConversationList
      :conversations="conversations"
      :active-conversation-id="activeConversationId"
      :active-nav-key="activeNavKey"
      :loading="loadingConversations"
      :loading-more="loadingMoreConversations"
      :has-more="conversationsHasMore"
      :end-reached="conversationsEndReached"
      :streaming="streaming"
      :collapsed="!compact && sidebarCollapsed"
      :drawer="compact"
      :open="drawerOpen"
      :typing-id="typingId"
      :unread-count="scheduleUnreadCount"
      @new-chat="startNewChat"
      @select="selectConversation"
      @delete="deleteConversation"
      @load-more="loadMoreConversations"
      @collapse="compact ? (drawerOpen = false) : (sidebarCollapsed = true)"
      @expand="sidebarCollapsed = false"
      @open-schedule="openSchedulePanel"
    />
    <SchedulePanel
      :open="scheduleOpen"
      :agents="agents"
      @close="scheduleOpen = false"
      @open-conversation="selectConversation"
      @unread-changed="refreshScheduleUnread"
    />
    <Transition name="mask">
      <div v-if="compact && drawerOpen" class="drawer-mask" aria-hidden="true" @click="drawerOpen = false" />
    </Transition>
    <div class="chat-main">
      <!-- 紧凑布局（手机、平板竖屏）：侧栏收进抽屉，顶栏提供入口 -->
      <header v-if="compact" class="mobile-bar">
        <button
          type="button"
          class="bar-btn"
          :title="$t('CS_CHAT_OPEN_SIDEBAR', '打开侧栏')"
          :aria-label="$t('CS_CHAT_OPEN_SIDEBAR', '打开侧栏')"
          @click="drawerOpen = true"
        >
          <SidebarIcon />
        </button>
        <span class="bar-title">{{ activeTitle || baseTitle }}</span>
        <button
          type="button"
          class="bar-btn"
          :disabled="streaming"
          :title="$t('CS_CHAT_NEW', '新对话')"
          :aria-label="$t('CS_CHAT_NEW', '新对话')"
          @click="startNewChat"
        >
          <ComposeIcon />
        </button>
      </header>
      <ChatPanel
        :messages="messages"
        :loading-messages="loadingMessages"
        :loading-earlier="loadingEarlierMessages"
        :has-earlier="messagesHasEarlier"
        :conversation-id="activeConversationId"
        v-model:live-expanded="liveExpanded"
        :live-steps="liveSteps"
        :pending-actions="pendingActions"
        :streaming="streaming"
        :error-message="errorMessage"
        :can-retry="!!lastUserInput"
        :greeting-name="greetingName"
        :agents="agents"
        :models="models"
        :prompt-templates="promptTemplates"
        v-model:agent-id="selectedAgentId"
        v-model:model="selectedModel"
        @send="sendUserInput"
        @action="sendAction"
        @retry="retryLast"
        @load-earlier="loadEarlierMessages"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { G2rainHttpError } from '@g2rain/http'
import { t } from '../platform/i18n'
import { Generator } from '../shared/id'
import { useAccessTokenStore } from '../platform/stores/token.store'
import { useSessionStore } from '../platform/stores/session.store'
import { ChatApi } from './chat/api'
import { historyToChatItems, mergeStep } from './chat/messages'
import { baseTitle, useDocumentTitle } from './chat/document-title'
import { useCompact } from './chat/viewport'
import ComposeIcon from './chat/icons/ComposeIcon.vue'
import SidebarIcon from './chat/icons/SidebarIcon.vue'
import type {
  AgentProfileItem,
  ChatConversation,
  ChatMessageItem,
  ChatPromptTemplate,
  ChatSendPayload,
  MessageCursor,
  ModelProfileItem,
  PendingTurnActions,
  ResumeAction,
  TurnEvent,
  TurnRequest,
  TurnStep,
} from './chat/type'
import ConversationList from './chat/ConversationList.vue'
import ChatPanel from './chat/ChatPanel.vue'
import SchedulePanel from './chat/SchedulePanel.vue'

/** 发送中断线后续传：最多 6 次，间隔 1s、2s、4s…上限 30s */
const RESUME_MAX_ATTEMPTS = 6
const RESUME_BASE_DELAY_MS = 1000
const RESUME_MAX_DELAY_MS = 30_000

const sessionStore = useSessionStore()
const { user } = storeToRefs(sessionStore)
// 访客没有员工身份（user 为空），问候语不带名字
const greetingName = computed(() => user.value?.displayName ?? null)

const sidebarCollapsed = ref(false)
/** 紧凑布局下侧栏抽屉是否打开；转回宽屏时自动收起 */
const compact = useCompact()
const drawerOpen = ref(false)
watch(compact, () => (drawerOpen.value = false))
/** 上半区导航激活项；仅点击后设置，默认无底色 */
const activeNavKey = ref<string | null>(null)
const conversations = ref<ChatConversation[]>([])
const activeConversationId = ref<string | null>(null)
/** 刚由 TITLE 事件生成标题的会话：列表标题以打字机效果出现一次 */
const typingId = ref<string | null>(null)

/** 页面标题跟随当前会话；没有当前会话时还原页面原始标题 */
const activeTitle = computed(
  () => conversations.value.find((item) => item.conversationId === activeConversationId.value)?.title,
)
const documentTitle = useDocumentTitle(activeTitle)
const messages = ref<ChatMessageItem[]>([])
const loadingConversations = ref(false)
const loadingMoreConversations = ref(false)
const conversationsHasMore = ref(true)
/** 向下翻页确认已到底：只在加载更多返回为空时置位，列表初始为空或新增会话时不提示「没有更多」 */
const conversationsEndReached = ref(false)
const loadingMessages = ref(false)
const loadingEarlierMessages = ref(false)
const messagesHasEarlier = ref(false)
/** 向上翻页游标：当前批次最早一条的排序键 */
let messageCursor: MessageCursor | null = null
const streaming = ref(false)
/** 本轮执行中的步骤；不在执行时为 null */
const liveSteps = ref<TurnStep[] | null>(null)
/** 执行中的时间线是否展开；出结果后带到最终回复上，保持展开 */
const liveExpanded = ref(false)
const pendingActions = ref<PendingTurnActions | null>(null)
const lastUserInput = ref<string | null>(null)
const errorMessage = ref<string | null>(null)
/** null = 默认路由 / 默认模型 */
const selectedAgentId = ref<number | null>(null)
const selectedModel = ref<string | null>(null)
const agents = ref<AgentProfileItem[]>([])
const models = ref<ModelProfileItem[]>([])
const promptTemplates = ref<ChatPromptTemplate[]>([])
const scheduleOpen = ref(false)
const scheduleUnreadCount = ref(0)
const tokenStore = useAccessTokenStore()

let abortController: AbortController | null = null

function openSchedulePanel(): void {
  if (streaming.value) return
  drawerOpen.value = false
  activeNavKey.value = 'schedule'
  scheduleOpen.value = true
}

async function refreshScheduleUnread(): Promise<void> {
  if (!tokenStore.isLogin || tokenStore.isAnonymous) {
    scheduleUnreadCount.value = 0
    return
  }
  try {
    const rows = await ChatApi.listUnreadScheduleRuns()
    scheduleUnreadCount.value = rows.length
  } catch {
    scheduleUnreadCount.value = 0
  }
}

function resumeDelayMs(attempt: number): number {
  return Math.min(RESUME_BASE_DELAY_MS * 2 ** attempt, RESUME_MAX_DELAY_MS)
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => resolve(), ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function rememberEventMeta(
  event: TurnEvent,
  state: { conversationId: string | null; lastEventId: string | undefined },
): void {
  if (event.conversationId) state.conversationId = event.conversationId
  if (event.eventId) state.lastEventId = event.eventId
}

function messageCursorFromRows(rows: { id?: number; createdAtMs?: number }[]): MessageCursor | null {
  const first = rows[0]
  if (first?.id == null || first.createdAtMs == null) return null
  return { beforeMs: first.createdAtMs, beforeId: first.id }
}

function toErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function clearTurnUi(options?: { clearError?: boolean }): void {
  pendingActions.value = null
  liveSteps.value = null
  if (options?.clearError) {
    errorMessage.value = null
  }
}

function withComposerSelection(req: TurnRequest): TurnRequest {
  if (selectedAgentId.value != null) {
    req.agentId = selectedAgentId.value
  }
  if (selectedModel.value != null) {
    req.model = selectedModel.value
  }
  return req
}

async function loadConversations(): Promise<void> {
  loadingConversations.value = true
  errorMessage.value = null
  conversationsHasMore.value = true
  conversationsEndReached.value = false
  try {
    conversations.value = await ChatApi.listConversations()
    if (conversations.value.length === 0) conversationsHasMore.value = false
  } catch (error) {
    errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_LIST', '加载会话列表失败'))
  } finally {
    loadingConversations.value = false
  }
}

async function loadMoreConversations(): Promise<void> {
  if (loadingConversations.value || loadingMoreConversations.value || !conversationsHasMore.value) return
  const last = conversations.value[conversations.value.length - 1]
  // beforeTime 原样回传 lastMessageTime 字符串，不做时间转换
  if (!last?.lastMessageTime || last.id == null) {
    conversationsHasMore.value = false
    return
  }
  loadingMoreConversations.value = true
  try {
    const more = await ChatApi.listConversations({
      beforeTime: last.lastMessageTime,
      beforeId: last.id,
    })
    if (more.length === 0) {
      conversationsHasMore.value = false
      conversationsEndReached.value = true
      return
    }
    const seen = new Set(conversations.value.map((item) => item.conversationId))
    const appended = more.filter((item) => !seen.has(item.conversationId))
    if (appended.length === 0) {
      conversationsHasMore.value = false
      conversationsEndReached.value = true
      return
    }
    conversations.value = [...conversations.value, ...appended]
  } catch (error) {
    errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_LIST', '加载会话列表失败'))
  } finally {
    loadingMoreConversations.value = false
  }
}

async function loadComposerOptions(): Promise<void> {
  const [agentResult, modelResult, promptResult] = await Promise.allSettled([
    ChatApi.listAgents(),
    ChatApi.listModels(),
    ChatApi.listPromptTemplates(),
  ])
  agents.value = agentResult.status === 'fulfilled' ? agentResult.value : []
  models.value = modelResult.status === 'fulfilled' ? modelResult.value : []
  promptTemplates.value = promptResult.status === 'fulfilled' ? promptResult.value : []
}

async function selectConversation(conversationId: string): Promise<void> {
  if (streaming.value) return
  drawerOpen.value = false
  activeNavKey.value = null
  activeConversationId.value = conversationId
  clearTurnUi()
  await loadMessages(conversationId)
  await probeActiveTurn(conversationId)
}

async function loadMessages(conversationId: string): Promise<void> {
  loadingMessages.value = true
  errorMessage.value = null
  messageCursor = null
  messagesHasEarlier.value = false
  try {
    const rows = await ChatApi.listMessages(conversationId)
    messages.value = historyToChatItems(rows)
    messageCursor = messageCursorFromRows(rows)
    messagesHasEarlier.value = rows.length > 0
  } catch (error) {
    errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_HISTORY', '加载历史消息失败'))
    messages.value = []
    messageCursor = null
    messagesHasEarlier.value = false
  } finally {
    loadingMessages.value = false
  }
}

async function loadEarlierMessages(): Promise<void> {
  const conversationId = activeConversationId.value
  if (
    !conversationId
    || loadingMessages.value
    || loadingEarlierMessages.value
    || !messagesHasEarlier.value
    || !messageCursor
  ) {
    return
  }
  loadingEarlierMessages.value = true
  try {
    const rows = await ChatApi.listMessages(conversationId, messageCursor)
    if (rows.length === 0) {
      messagesHasEarlier.value = false
      return
    }
    messageCursor = messageCursorFromRows(rows)
    const earlier = historyToChatItems(rows)
    const seen = new Set(messages.value.map((item) => item.id))
    const prepended = earlier.filter((item) => !seen.has(item.id))
    if (prepended.length === 0) {
      messagesHasEarlier.value = false
      return
    }
    messages.value = [...prepended, ...messages.value]
  } catch (error) {
    errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_HISTORY', '加载历史消息失败'))
  } finally {
    loadingEarlierMessages.value = false
  }
}

function startNewChat(): void {
  if (streaming.value) return
  drawerOpen.value = false
  activeNavKey.value = 'new'
  activeConversationId.value = null
  messages.value = []
  messageCursor = null
  messagesHasEarlier.value = false
  clearTurnUi({ clearError: true })
}

async function deleteConversation(conversationId: string): Promise<void> {
  try {
    await ChatApi.deleteConversation(conversationId)
  } catch (error) {
    errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_DELETE', '删除会话失败'))
    return
  }
  conversations.value = conversations.value.filter((item) => item.conversationId !== conversationId)
  if (activeConversationId.value === conversationId) {
    startNewChat()
  }
}

/** 新会话生成标题：插到列表顶部并以打字机效果展示，页面标题同步；不再拉取会话列表 */
function applyTitle(event: TurnEvent): void {
  const conversationId = event.conversationId
  const title = event.text?.trim()
  if (!conversationId || !title) return
  // 先启动页面标题动画，随后的会话切换遇到同一标题不会打断它
  documentTitle.play(title)
  typingId.value = conversationId
  const existing = conversations.value.find((item) => item.conversationId === conversationId)
  if (existing) {
    existing.title = title
  } else {
    conversations.value = [{ conversationId, title }, ...conversations.value]
  }
  activeConversationId.value = conversationId
}

/** 本轮结束：当前会话移到列表顶部，代替重新拉取列表 */
function touchConversation(conversationId: string | null): void {
  if (!conversationId) return
  const index = conversations.value.findIndex((item) => item.conversationId === conversationId)
  if (index <= 0) return
  const next = conversations.value.slice()
  const [current] = next.splice(index, 1)
  conversations.value = [current, ...next]
}

function appendMessage(role: 'USER' | 'AGENT', content: string, extra?: Partial<ChatMessageItem>): void {
  messages.value.push({
    id: Generator.random(),
    role,
    content,
    ...extra,
    createdAtMs: extra?.createdAtMs ?? Date.now(),
  })
}

function hasGeneratingAttachments(attachments?: ChatMessageItem['attachments']): boolean {
  return !!attachments?.some((item) => item.status === 'GENERATING')
}

function applyProgress(event: TurnEvent): void {
  if (event.step) {
    liveSteps.value = mergeStep(liveSteps.value ?? [], event.step)
  }
  if (event.conversationId && !activeConversationId.value) {
    activeConversationId.value = event.conversationId
  }
}

function applyResult(event: TurnEvent, startedAt: number, fallbackTraceId?: string): void {
  const steps = liveSteps.value ?? []
  liveSteps.value = null
  if (event.conversationId) {
    activeConversationId.value = event.conversationId
  }
  if (event.text) {
    // 优先服务端时间与耗时（与入库一致），缺失时用本地兜底；执行过程定格到这条回复上
    appendMessage('AGENT', event.text, {
      createdAtMs: event.createdAtMs,
      elapsedMs: event.elapsedMs ?? Date.now() - startedAt,
      progress: steps.length ? steps : undefined,
      traceId: event.traceId ?? fallbackTraceId,
      failed: event.status === 'FAILED',
      progressExpanded: liveExpanded.value,
      attachments: event.attachments,
    })
  }
  pendingActions.value =
    event.status === 'WAITING' && event.actions?.length
      ? { actions: event.actions, suggestions: event.suggestions ?? [] }
      : null
  // 生成中附件需要 messageId 才能轮询；有 GENERATING 时重载历史以拿到业务 messageId
  if (hasGeneratingAttachments(event.attachments) && event.conversationId) {
    void loadMessages(event.conversationId)
  }
}

/** 发送中断线：按退避调续传；RESULT 正常收口，GONE / 用尽则重载消息 */
async function resumeAfterDisconnect(
  conversationId: string,
  lastEventId: string | undefined,
  startedAt: number,
  signal: AbortSignal,
): Promise<'RESULT' | 'GONE' | 'EXHAUSTED'> {
  for (let attempt = 0; attempt < RESUME_MAX_ATTEMPTS; attempt++) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
    await sleep(resumeDelayMs(attempt), signal)
    try {
      const terminal = await ChatApi.resumeTurn(
        conversationId,
        lastEventId,
        (event) => {
          if (event.eventId) lastEventId = event.eventId
          applyProgress(event)
        },
        (event) => {
          if (event.eventId) lastEventId = event.eventId
          applyTitle(event)
        },
        (event) => {
          if (event.eventId) lastEventId = event.eventId
          applyResult(event, startedAt)
        },
        () => undefined,
        signal,
      )
      return terminal
    } catch (error) {
      if (signal.aborted) throw error
      // 失败则继续退避；循环结束后返回 EXHAUSTED
    }
  }
  return 'EXHAUSTED'
}

/** 打开或刷新会话：加载消息后试一次续传（不带 lastEventId）；GONE / 失败不改界面 */
async function probeActiveTurn(conversationId: string): Promise<void> {
  if (streaming.value) return
  abortController?.abort()
  const controller = new AbortController()
  abortController = controller
  let startedAt = 0
  let activated = false

  const ensureLiveUi = (): void => {
    if (activated) return
    activated = true
    streaming.value = true
    liveSteps.value = []
    liveExpanded.value = false
    startedAt = Date.now()
  }

  try {
    const terminal = await ChatApi.resumeTurn(
      conversationId,
      undefined,
      (event) => {
        ensureLiveUi()
        applyProgress(event)
      },
      (event) => {
        ensureLiveUi()
        applyTitle(event)
      },
      (event) => {
        ensureLiveUi()
        applyResult(event, startedAt)
      },
      () => undefined,
      controller.signal,
    )
    if (terminal === 'RESULT') {
      touchConversation(conversationId)
    }
  } catch {
    // GONE 已在上方忽略；请求失败不改界面
  } finally {
    if (activated) streaming.value = false
    if (abortController === controller) abortController = null
  }
}

async function submitTurn(
  req: TurnRequest,
  optimistic?: { text: string; attachments?: ChatMessageItem['attachments'] },
): Promise<void> {
  if (streaming.value) return

  if (optimistic) {
    lastUserInput.value = optimistic.text
    appendMessage('USER', optimistic.text, {
      attachments: optimistic.attachments?.length ? optimistic.attachments : undefined,
    })
  }

  streaming.value = true
  clearTurnUi({ clearError: true })
  liveSteps.value = []
  liveExpanded.value = false
  const startedAt = Date.now()

  abortController?.abort()
  const controller = new AbortController()
  abortController = controller
  const traceId = Generator.random()
  const meta = {
    conversationId: req.conversationId ?? activeConversationId.value ?? null as string | null,
    lastEventId: undefined as string | undefined,
  }

  try {
    await ChatApi.sendTurn(
      req,
      traceId,
      (event) => {
        rememberEventMeta(event, meta)
        applyProgress(event)
      },
      (event) => {
        rememberEventMeta(event, meta)
        applyTitle(event)
      },
      (event) => {
        rememberEventMeta(event, meta)
        applyResult(event, startedAt, traceId)
      },
      controller.signal,
    )
    touchConversation(activeConversationId.value)
  } catch (error) {
    // 主动取消（切换会话、新一轮开始）不算失败
    if (controller.signal.aborted) {
      return
    }
    // 新会话尚无 conversationId，或后端业务/登录/客户端错误：显示错误，不续传
    const nonNetworkHttp =
      error instanceof G2rainHttpError && error.source !== 'network'
    if (!meta.conversationId || nonNetworkHttp) {
      errorMessage.value = toErrorMessage(error, t('CS_CHAT_ERR_SEND', '发送失败'))
      return
    }
    // 网络错误，或流在 RESULT 前结束：退避续传
    try {
      const terminal = await resumeAfterDisconnect(
        meta.conversationId,
        meta.lastEventId,
        startedAt,
        controller.signal,
      )
      if (terminal === 'RESULT') {
        touchConversation(meta.conversationId)
        return
      }
    } catch {
      if (controller.signal.aborted) return
    }
    await loadMessages(meta.conversationId)
  } finally {
    streaming.value = false
    liveSteps.value = null
    abortController = null
  }
}

async function sendUserInput(payload: ChatSendPayload): Promise<void> {
  const trimmed = payload.text.trim()
  if (!trimmed && !payload.fileIds.length) return

  const req = withComposerSelection({
    channel: 'web',
    userInput: trimmed || undefined,
    ...(payload.fileIds.length ? { fileIds: payload.fileIds } : {}),
    ...(activeConversationId.value ? { conversationId: activeConversationId.value } : {}),
    ...(pendingActions.value?.actions.includes('REPLY') ? { action: 'REPLY' as const } : {}),
  })
  await submitTurn(req, {
    text: trimmed,
    attachments: payload.attachments,
  })
}

async function sendAction(action: ResumeAction, userInput?: string): Promise<void> {
  if (!activeConversationId.value) return

  const req = withComposerSelection({
    channel: 'web',
    conversationId: activeConversationId.value,
    action,
    ...(userInput ? { userInput } : {}),
  })
  await submitTurn(req, userInput ? { text: userInput } : undefined)
}

async function retryLast(): Promise<void> {
  if (!lastUserInput.value) return
  await sendUserInput({ text: lastUserInput.value, fileIds: [], attachments: [] })
}

onMounted(() => {
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('replyAttachmentDemo')) {
    activeNavKey.value = 'new'
    void import('./chat/attachment-demo').then(({ attachmentDemoMessage }) => {
      messages.value = [attachmentDemoMessage]
    })
  }
  void loadConversations()
  void loadComposerOptions()
  void refreshScheduleUnread()
})
</script>

<style scoped>
.chat-page {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  background: var(--g2-bg-container, #fff);
}

.chat-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.chat-page.is-compact {
  position: relative;
}

.mobile-bar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
  height: 48px;
  padding: env(safe-area-inset-top) 6px 0;
  box-sizing: content-box;
  border-bottom: 1px solid var(--g2-border-color-light, #ececec);
  background: var(--g2-bg-container, #fff);
}

.bar-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--g2-text-primary);
  font-size: 15px;
  font-weight: 560;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bar-btn {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--g2-text-primary);
  cursor: pointer;
}

.bar-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.drawer-mask {
  position: fixed;
  inset: 0;
  z-index: 19;
  background: rgb(0 0 0 / 32%);
}

.mask-enter-active,
.mask-leave-active {
  transition: opacity 0.24s ease;
}

.mask-enter-from,
.mask-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .mask-enter-active,
  .mask-leave-active {
    transition: none;
  }
}
</style>
