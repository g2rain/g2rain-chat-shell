<template>
  <section class="chat-panel" :class="{ 'is-empty': isEmpty }">
    <div v-if="errorMessage" class="chat-error">
      <span>{{ errorMessage }}</span>
      <button v-if="canRetry" type="button" class="retry-btn" @click="emit('retry')">
        {{ $t('G2_BTN_RETRY', '重试') }}
      </button>
    </div>

    <div v-if="isEmpty" class="empty-state">
      <h1 class="empty-greeting">{{ $t('CS_CHAT_GREETING', '我能帮你什么忙吗') }}{{ greetingSuffix }}</h1>
      <div v-if="promptTemplates.length" class="prompt-templates" :aria-label="$t('CS_CHAT_PROMPT_TEMPLATES', '试试这样提问')">
        <button
          v-for="item in promptTemplates"
          :key="item.id"
          type="button"
          class="prompt-template"
          :disabled="streaming"
          @click="emit('send', { text: item.promptText, fileIds: [], attachments: [] })"
        >
          {{ item.promptText }}
        </button>
      </div>
      <ChatInput
        v-bind="composerBind"
        v-model:agent-id="agentId"
        v-model:model="model"
        empty-layout
        @send="onSend"
        @action="onAction"
      />
    </div>

    <template v-else>
      <div ref="scrollRef" class="chat-scroll" @scroll="onScroll">
        <MessageList
          :messages="messages"
          :loading="loadingMessages"
          :loading-earlier="loadingEarlier"
          :has-earlier="hasEarlier"
          :conversation-id="conversationId"
          v-model:live-expanded="liveExpanded"
          :live-steps="liveSteps"
        />
        <div class="scroll-spacer" :style="spacerStyle" aria-hidden="true" />
      </div>

      <div ref="dockRef" class="composer-dock">
        <button
          v-show="showJumpBottom"
          type="button"
          class="jump-bottom"
          :title="$t('CS_CHAT_JUMP_BOTTOM', '回到底部')"
          :aria-label="$t('CS_CHAT_JUMP_BOTTOM', '回到底部')"
          @click="scrollToBottom"
        >
          <ScrollDownIcon />
        </button>
        <ChatInput
          v-bind="composerBind"
          v-model:agent-id="agentId"
          v-model:model="model"
          @send="onSend"
          @action="onAction"
        />
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { t } from '../../platform/i18n'
import type {
  AgentProfileItem,
  ChatPromptTemplate,
  ChatMessageItem,
  ChatSendPayload,
  ModelProfileItem,
  PendingTurnActions,
  ResumeAction,
  TurnStep,
} from './type'
import ChatInput from './ChatInput.vue'
import MessageList from './MessageList.vue'
import ScrollDownIcon from './icons/ScrollDownIcon.vue'

/** 输入区上沿与最后一条消息之间的间距 */
const SPACER_GAP = 16

const props = defineProps<{
  messages: ChatMessageItem[]
  loadingMessages: boolean
  loadingEarlier?: boolean
  hasEarlier?: boolean
  conversationId?: string | null
  /** 本轮执行中的步骤；不在执行时为 null */
  liveSteps: TurnStep[] | null
  pendingActions: PendingTurnActions | null
  streaming: boolean
  errorMessage: string | null
  canRetry: boolean
  greetingName?: string | null
  agents: AgentProfileItem[]
  models: ModelProfileItem[]
  promptTemplates: ChatPromptTemplate[]
}>()

/** 执行中的时间线是否展开；透传给消息列表 */
const liveExpanded = defineModel<boolean>('liveExpanded', { default: false })

const agentId = defineModel<number | null>('agentId', { required: true })
const model = defineModel<string | null>('model', { required: true })

const emit = defineEmits<{
  send: [payload: ChatSendPayload]
  action: [action: ResumeAction, userInput?: string]
  retry: []
  loadEarlier: []
}>()

const scrollRef = ref<HTMLElement | null>(null)
const dockRef = ref<HTMLElement | null>(null)
const showJumpBottom = ref(false)
/** 向上加载更早消息前记下滚动高度，插入后抵消跳动 */
let pendingScrollPreserve: { height: number; top: number } | null = null

/** 浮动输入区的实际高度；未测得前为 null，留白用样式里的默认值 */
const dockHeight = ref<number | null>(null)

/** 消息列表底部留白跟随输入区高度，挂起动作、多行输入撑高输入区时最后一条消息不被盖住 */
const spacerStyle = computed(() =>
  dockHeight.value === null ? undefined : { height: `${dockHeight.value + SPACER_GAP}px` },
)

const isEmpty = computed(
  () => !props.loadingMessages && props.messages.length === 0 && !props.liveSteps,
)

const greetingSuffix = computed(() => {
  const name = props.greetingName?.trim()
  return name
    ? t('CS_CHAT_GREETING_NAME', { name }, '，{name}？')
    : t('CS_CHAT_GREETING_MARK', '？')
})

const composerBind = computed(() => ({
  disabled: props.streaming,
  pendingActions: props.pendingActions,
  agents: props.agents,
  models: props.models,
}))

function onSend(payload: ChatSendPayload): void {
  emit('send', payload)
}

function onAction(action: ResumeAction, userInput?: string): void {
  emit('action', action, userInput)
}

function isNearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80
}

function onScroll(): void {
  const el = scrollRef.value
  if (!el) return
  showJumpBottom.value = !isNearBottom(el)
  if (el.scrollTop < 48 && props.hasEarlier && !props.loadingEarlier && !props.loadingMessages) {
    pendingScrollPreserve = { height: el.scrollHeight, top: el.scrollTop }
    emit('loadEarlier')
  }
}

async function scrollToBottom(): Promise<void> {
  await nextTick()
  const el = scrollRef.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  showJumpBottom.value = false
}

/**
 * 监听输入区高度；原本停在底部时，高度变化后重新滚到底。
 * 输入区随空态切换重新挂载，按元素重新监听。
 */
watch(dockRef, (el, _, onCleanup) => {
  if (!el) {
    dockHeight.value = null
    return
  }
  const observer = new ResizeObserver(() => {
    const scroller = scrollRef.value
    const stick = !!scroller && isNearBottom(scroller)
    dockHeight.value = el.offsetHeight
    if (stick) void scrollToBottom()
  })
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})

watch(
  () =>
    [props.messages.length, props.liveSteps?.length, props.loadingMessages, props.loadingEarlier, isEmpty.value] as const,
  async (curr, prev) => {
    if (isEmpty.value) return
    const el = scrollRef.value
    const prevLen = prev?.[0]
    const currLen = curr[0]
    const wasLoadingEarlier = prev?.[3]
    const loadingEarlier = curr[3]
    // 更早消息插入后按高度差还原可视位置，避免跳动
    if (pendingScrollPreserve && el && currLen > (prevLen ?? 0)) {
      await nextTick()
      const preserve = pendingScrollPreserve
      pendingScrollPreserve = null
      if (preserve) {
        el.scrollTop = el.scrollHeight - preserve.height + preserve.top
        showJumpBottom.value = !isNearBottom(el)
      }
      return
    }
    // 本批为空或失败：条数不变，加载结束后丢掉锚点
    if (pendingScrollPreserve && wasLoadingEarlier && !loadingEarlier) {
      pendingScrollPreserve = null
    }
    if (pendingScrollPreserve) return
    if (!el || isNearBottom(el) || props.liveSteps) {
      await scrollToBottom()
    } else {
      onScroll()
    }
  },
)
</script>

<style scoped>
.chat-panel {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--g2-bg-container, #fff);
}

.chat-panel.is-empty {
  justify-content: center;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 28px;
  width: min(100%, 768px);
  margin: 0 auto;
  padding: 24px 16px 48px;
}

.empty-greeting {
  margin: 0;
  font-size: 28px;
  font-weight: 560;
  line-height: 1.35;
  color: var(--g2-text-primary);
  text-align: center;
}

.prompt-templates {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
  width: 100%;
}

.prompt-template {
  max-width: min(100%, 560px);
  padding: 10px 14px;
  border: 1px solid var(--g2-border-color, #dcdfe6);
  border-radius: 12px;
  background: var(--g2-bg-container, #fff);
  color: var(--g2-text-primary);
  font: inherit;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease;
}

.prompt-template:hover:not(:disabled),
.prompt-template:focus-visible {
  border-color: var(--g2-color-primary, #409eff);
  background: var(--g2-bg-muted, #f5f7fa);
  color: var(--g2-text-primary, #303133);
}

.prompt-template:focus-visible {
  outline: 2px solid var(--g2-color-primary, #409eff);
  outline-offset: 2px;
}

.prompt-template:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.chat-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.scroll-spacer {
  /* 测得输入区高度前的默认留白 */
  height: 160px;
}

.composer-dock {
  position: absolute;
  /* 右侧让出滚动条轨道，半透明底条不要盖上去 */
  right: 14px;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  background: transparent;
}

.composer-dock > * {
  pointer-events: auto;
}

.jump-bottom {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin-bottom: 10px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 50%;
  /* 略微透明，底下消息能透一点 */
  background: color-mix(in srgb, var(--g2-bg-container, #fff) 88%, transparent);
  color: var(--g2-text-primary);
  box-shadow: 0 2px 10px color-mix(in srgb, var(--g2-text-primary) 10%, transparent);
  cursor: pointer;
}

.jump-bottom:hover {
  background: color-mix(in srgb, var(--g2-bg-muted, #f5f5f5) 92%, transparent);
}

.composer-dock :deep(.chat-input) {
  width: 100%;
}

.chat-error {
  position: absolute;
  top: 12px;
  right: 16px;
  left: 16px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--g2-color-danger, #c45656) 10%, var(--g2-bg-container));
  color: var(--g2-color-danger, #c45656);
  font-size: 13px;
}

.retry-btn {
  border: 1px solid currentColor;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  padding: 4px 10px;
  cursor: pointer;
  font-size: 12px;
}

/* 触屏没有常驻滚动条，底条不用让出轨道 */
@media (hover: none) {
  .composer-dock {
    right: 0;
  }
}

@media (max-width: 767px) {
  .empty-state {
    gap: 20px;
    padding: 16px 12px 32px;
  }

  .empty-greeting {
    font-size: 22px;
  }

  .chat-error {
    right: 12px;
    left: 12px;
  }
}
</style>
