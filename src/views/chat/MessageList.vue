<template>
  <div class="message-list">
    <div v-if="loading" class="message-status">{{ $t('CS_CHAT_MSG_LOADING', '加载历史消息…') }}</div>

    <template v-else>
      <div v-if="loadingEarlier" class="message-edge">{{ $t('CS_CHAT_MSG_LOADING_EARLIER', '加载更早消息…') }}</div>
      <div v-else-if="messages.length && !hasEarlier" class="message-edge">{{ $t('CS_CHAT_MSG_NO_EARLIER', '没有更早的消息') }}</div>
      <div
        v-for="message in messages"
        :key="message.id"
        class="message-row"
        :class="message.role === 'USER' ? 'is-user' : 'is-agent'"
      >
        <div class="message-row__inner">
          <div class="message-bubble">
            <ProgressTimeline
              v-if="message.role !== 'USER' && message.progress?.length"
              :steps="message.progress"
              :elapsed-ms="message.elapsedMs"
              :trace-id="message.traceId"
              :default-expanded="message.progressExpanded"
            />
            <template v-if="message.role === 'USER'">
              <ReplyAttachments :attachments="message.attachments" />
              <pre class="message-text">{{ message.content }}</pre>
            </template>
            <template v-else>
              <div class="message-text markdown" v-html="renderMarkdown(bodyOf(message.content))" />
              <ReplyAttachments :attachments="message.attachments" />
              <div v-for="(notice, index) in noticesOf(message.content)" :key="index" class="message-notice">
                {{ notice }}
              </div>
            </template>
            <div class="message-actions">
              <span
                v-if="message.createdAtMs"
                class="message-meta"
                :title="formatFullTime(message.createdAtMs)"
              >
                {{ formatMessageTime(message.createdAtMs) }}
                <template v-if="message.role !== 'USER' && message.elapsedMs != null">
                  · {{ $t('G2_FIELD_DURATION', '耗时') }} {{ formatDuration(message.elapsedMs) }}
                </template>
                <template v-if="message.failed && message.traceId">
                  ·
                  <button
                    type="button"
                    class="trace-btn"
                    :title="copiedTraceId === message.id ? $t('G2_MSG_COPIED', '已复制') : $t('CS_CHAT_COPY_TRACE', '复制完整追踪号')"
                    @click="copyTrace(message)"
                  >
                    {{ $t('CS_CHAT_TRACE', '追踪号') }} {{ message.traceId.slice(-6) }}
                  </button>
                </template>
              </span>
              <button
                type="button"
                class="copy-btn"
                :title="copiedId === message.id ? $t('G2_MSG_COPIED', '已复制') : $t('G2_BTN_COPY', '复制')"
                :aria-label="copiedId === message.id ? $t('G2_MSG_COPIED', '已复制') : $t('G2_BTN_COPY', '复制')"
                @click="copyMessage(message)"
              >
                <CheckIcon v-if="copiedId === message.id" />
                <CopyIcon v-else />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-if="liveSteps" class="message-row is-agent">
        <div class="message-row__inner">
          <div class="message-bubble">
            <ProgressTimeline
              :steps="liveSteps"
              running
              :default-expanded="liveExpanded"
              @update:expanded="liveExpanded = $event"
            />
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { ChatApi } from './api'
import { ATTACHMENT_POLL_INTERVAL_MS } from './constants'
import { createMarkdown, renderSafe } from './markdown'
import type { ChatMessageItem, TurnStep } from './type'
import { formatDuration, formatFullTime, formatMessageTime } from './messages'
import CheckIcon from './icons/CheckIcon.vue'
import CopyIcon from './icons/CopyIcon.vue'
import ProgressTimeline from './ProgressTimeline.vue'
import ReplyAttachments from './ReplyAttachments.vue'

const props = defineProps<{
  messages: ChatMessageItem[]
  loading: boolean
  loadingEarlier?: boolean
  hasEarlier?: boolean
  /** 本轮执行中的步骤；不在执行时为 null */
  liveSteps: TurnStep[] | null
  /** 当前会话；离开会话时停止生成中附件轮询 */
  conversationId?: string | null
}>()

/** 执行中的时间线是否展开；出结果时由页面带到最终回复上 */
const liveExpanded = defineModel<boolean>('liveExpanded', { default: false })

let pollTimer: ReturnType<typeof setInterval> | null = null

function stopAttachmentPoll(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function messagesNeedingPoll(): ChatMessageItem[] {
  return props.messages.filter((message) =>
    message.attachments?.some((item) => item.status === 'GENERATING'),
  )
}

async function refreshGeneratingAttachments(): Promise<void> {
  const targets = messagesNeedingPoll()
  if (!targets.length) {
    stopAttachmentPoll()
    return
  }
  await Promise.all(
    targets.map(async (message) => {
      try {
        const next = await ChatApi.listMessageAttachments(message.id)
        message.attachments = next
      } catch {
        /* 单条失败下次再试 */
      }
    }),
  )
  if (!messagesNeedingPoll().length) stopAttachmentPoll()
}

function ensureAttachmentPoll(): void {
  if (!props.conversationId || !messagesNeedingPoll().length) {
    stopAttachmentPoll()
    return
  }
  if (pollTimer) return
  pollTimer = setInterval(() => {
    void refreshGeneratingAttachments()
  }, ATTACHMENT_POLL_INTERVAL_MS)
}

watch(
  () => [props.conversationId, props.messages] as const,
  () => {
    if (!props.conversationId) {
      stopAttachmentPoll()
      return
    }
    ensureAttachmentPoll()
  },
  { deep: true, immediate: true },
)

onBeforeUnmount(() => {
  stopAttachmentPoll()
})

/** AI 回复统一按 Markdown 渲染：不信任原始 HTML，只认 ``` 代码块 */
const markdown = createMarkdown()

/** 警告行标记：运行时在确认内容里以此开头的行是附加检查给出的警告，单独醒目展示 */
const NOTICE_MARK = '⚠'

function isNotice(line: string): boolean {
  return line.trimStart().startsWith(NOTICE_MARK)
}

/** 回复正文：去掉警告行 */
function bodyOf(content: string | null | undefined): string {
  return (content ?? '').split('\n').filter((line) => !isNotice(line)).join('\n')
}

/** 回复中的警告行 */
function noticesOf(content: string | null | undefined): string[] {
  return (content ?? '').split('\n').filter(isNotice).map((line) => line.trim())
}

function renderMarkdown(content: string | null | undefined): string {
  return renderSafe(markdown, content ?? '')
}

const copiedTraceId = ref<string | null>(null)

/** 失败回复的追踪号：展示末 6 位，复制完整值 */
async function copyTrace(message: ChatMessageItem): Promise<void> {
  if (!message.traceId) return
  try {
    await navigator.clipboard.writeText(message.traceId)
  } catch {
    return
  }
  copiedTraceId.value = message.id
  setTimeout(() => (copiedTraceId.value = null), 1500)
}

const copiedId = ref<string | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

async function copyMessage(message: ChatMessageItem): Promise<void> {
  const text = message.content?.trim()
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  copiedId.value = message.id
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => {
    copiedId.value = null
    copiedTimer = null
  }, 1500)
}
</script>

<style scoped>
.message-list {
  width: 100%;
  padding: 24px 0 0;
}

.message-status {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 200px;
  color: var(--g2-text-secondary);
  font-size: 14px;
}

.message-edge {
  padding: 8px 16px 16px;
  color: var(--g2-text-secondary);
  font-size: 12px;
  text-align: center;
}

/* 整行占满右侧宽度，便于用户消息 hover 出复制 */
.message-row {
  width: 100%;
  box-sizing: border-box;
  padding: 0 16px;
  margin-bottom: 22px;
}

.message-row__inner {
  width: min(100%, 768px);
  margin: 0 auto;
  display: flex;
}

.message-row.is-user .message-row__inner {
  justify-content: flex-end;
}

.message-row.is-agent .message-row__inner {
  justify-content: flex-start;
}

.message-bubble {
  max-width: min(680px, 100%);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.message-row.is-user .message-bubble {
  align-items: flex-end;
}

.message-row.is-user .message-text {
  padding: 10px 16px;
  border-radius: 22px;
  background: #e8f0fe;
  color: var(--g2-text-primary);
}

/* 用户消息：附件在文字上方，间距改到底边 */
.message-row.is-user :deep(.media-attachments) {
  margin-top: 0;
  margin-bottom: 4px;
}

/* 暗色：中性深灰底（对齐常见对话产品，如 DeepSeek rgb(44,44,46)）+ 浅字 */
:root[data-g2-theme='dark'] .message-row.is-user .message-text {
  background: #2c2c2e;
}

.message-row.is-agent .message-bubble {
  padding: 2px 0;
  background: transparent;
}

/* 时间 · 耗时：AI 回复常驻，用户消息随复制按钮悬停出现 */
.message-meta {
  margin: 0 4px;
  font-size: 12px;
  color: var(--g2-text-secondary, #8e8e8e);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.message-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 16px;
  line-height: 1.7;
  color: var(--g2-text-primary);
}

.message-notice {
  margin-top: 8px;
  padding: 6px 10px;
  border-left: 3px solid var(--g2-color-warning, #f29900);
  border-radius: 4px;
  background: var(--g2-color-warning-bg, #fef7e0);
  color: var(--g2-color-warning-text, #8a5300);
  white-space: pre-wrap;
}

/* Markdown 内容由 v-html 注入，需 :deep 穿透 scoped */
.message-text.markdown {
  white-space: normal;
}

.markdown :deep(> :first-child) {
  margin-top: 0;
}

.markdown :deep(> :last-child) {
  margin-bottom: 0;
}

.markdown :deep(p),
.markdown :deep(ul),
.markdown :deep(ol),
.markdown :deep(blockquote),
.markdown :deep(pre),
.markdown :deep(table) {
  margin: 0 0 12px;
}

.markdown :deep(h1),
.markdown :deep(h2),
.markdown :deep(h3),
.markdown :deep(h4) {
  margin: 20px 0 8px;
  font-weight: 600;
  line-height: 1.4;
}

.markdown :deep(h1) { font-size: 22px; }
.markdown :deep(h2) { font-size: 19px; }
.markdown :deep(h3) { font-size: 17px; }
.markdown :deep(h4) { font-size: 16px; }

.markdown :deep(ul),
.markdown :deep(ol) {
  padding-left: 24px;
}

.markdown :deep(li + li) {
  margin-top: 4px;
}

.markdown :deep(a) {
  color: var(--g2-color-primary, #1a73e8);
  text-decoration: none;
}

.markdown :deep(a:hover) {
  text-decoration: underline;
}

.markdown :deep(blockquote) {
  padding: 0 12px;
  border-left: 3px solid var(--g2-border-color, #e5e5e5);
  color: var(--g2-text-secondary);
}

.markdown :deep(code) {
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--g2-bg-muted, #f5f5f5);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875em;
}

.markdown :deep(pre) {
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--g2-bg-muted, #f5f5f5);
  overflow-x: auto;
  line-height: 1.5;
}

.markdown :deep(pre code) {
  padding: 0;
  background: transparent;
  font-size: 14px;
}

.markdown :deep(table) {
  display: block;
  max-width: 100%;
  overflow-x: auto;
  border-collapse: collapse;
  font-size: 14px;
}

.markdown :deep(th),
.markdown :deep(td) {
  padding: 6px 12px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  text-align: left;
}

.markdown :deep(th) {
  background: var(--g2-bg-muted, #f5f5f5);
  font-weight: 600;
}

.markdown :deep(hr) {
  margin: 16px 0;
  border: none;
  border-top: 1px solid var(--g2-border-color, #e5e5e5);
}

.message-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 28px;
  margin-top: 2px;
}

.message-row.is-user .message-actions {
  justify-content: flex-end;
}

.trace-btn {
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}

.trace-btn:hover {
  color: var(--g2-text-primary);
}

.copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--g2-text-secondary, #8e8e8e);
  cursor: pointer;
}

/* 用户消息：默认隐藏，滑过整行（含图标高度）才显示 */
.message-row.is-user .message-meta,
.message-row.is-user .copy-btn {
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.message-row.is-user:hover .message-meta,
.message-row.is-user:focus-within .message-meta,
.message-row.is-user:hover .copy-btn,
.message-row.is-user:focus-within .copy-btn {
  opacity: 1;
  pointer-events: auto;
}

.copy-btn:hover {
  background: var(--g2-bg-muted, #f5f5f5);
  color: var(--g2-text-primary);
}

/* 触屏没有悬停：用户消息的时间与复制按钮常显 */
@media (hover: none) {
  .message-row.is-user .message-meta,
  .message-row.is-user .copy-btn {
    opacity: 1;
    pointer-events: auto;
  }

  .copy-btn {
    width: 36px;
    height: 36px;
  }
}

/* 手机：边距收窄，用户气泡最宽 85% */
@media (max-width: 767px) {
  .message-row {
    padding: 0 12px;
    margin-bottom: 18px;
  }

  .message-row.is-user .message-bubble {
    max-width: 85%;
  }

  .message-row.is-user .message-text {
    padding: 9px 14px;
    border-radius: 18px;
  }
}
</style>
