<template>
  <div
    class="chat-input"
    :class="{ 'is-empty': emptyLayout }"
    @dragover.prevent
    @drop.prevent="onDrop"
  >
    <div class="chat-input__inner">
      <div v-if="pendingActions" class="action-bar">
        <div v-if="pendingActions.suggestions.length" class="suggestions">
          <button
            v-for="item in pendingActions.suggestions"
            :key="item"
            type="button"
            class="suggestion-btn"
            :disabled="disabled"
            @click="emit('action', 'REPLY', item)"
          >
            {{ item }}
          </button>
        </div>
        <div class="action-buttons">
          <button
            v-for="action in visibleActions"
            :key="action.value"
            type="button"
            class="action-btn"
            :class="{ primary: action.value === 'CONFIRM' }"
            :disabled="disabled"
            @click="emit('action', action.value)"
          >
            {{ action.label }}
          </button>
        </div>
      </div>

      <div class="composer" :class="{ disabled }">
        <div v-if="pendingFiles.length" class="composer__files">
          <div v-for="item in pendingFiles" :key="item.localId" class="file-chip">
            <span class="file-chip__name">{{ item.voice ? $t('CS_CHAT_VOICE', '语音') : item.name }}</span>
            <span v-if="item.error" class="file-chip__err">{{ item.error }}</span>
            <span v-else-if="item.uploading && item.voice" class="file-chip__progress">
              {{ $t('CS_CHAT_VOICE_RECOGNIZING', '正在识别…') }}
            </span>
            <span v-else-if="item.uploading" class="file-chip__progress">{{ item.progress }}%</span>
            <button
              v-if="item.error && item.voice"
              type="button"
              class="file-chip__retry"
              :disabled="disabled"
              @click="recognize(item.localId)"
            >
              {{ $t('G2_BTN_RETRY', '重试') }}
            </button>
            <button
              type="button"
              class="file-chip__remove"
              :aria-label="$t('G2_BTN_REMOVE', '移除')"
              @click="removePending(item.localId)"
            >
              ×
            </button>
          </div>
        </div>
        <textarea
          ref="fieldRef"
          v-model="draft"
          class="composer__field"
          rows="1"
          :placeholder="$t('CS_CHAT_INPUT_PH', '有问题，随便问')"
          :disabled="disabled"
          @input="autoResize"
          @keydown.enter="onEnter"
          @compositionstart="composing = true"
          @compositionend="onCompositionEnd"
          @paste="onPaste"
        />
        <div v-if="recording" class="voice-bar" role="status">
          <span class="voice-bar__dot" aria-hidden="true" />
          <span class="voice-bar__text">{{ $t('CS_CHAT_VOICE_LISTENING', '正在听，请说话') }}</span>
          <span class="voice-bar__time" aria-hidden="true">{{ recordedSeconds }} / {{ VOICE_MAX_SECONDS }}s</span>
          <button type="button" class="voice-bar__btn" @click="cancelRecording">
            {{ $t('G2_BTN_CANCEL', '取消') }}
          </button>
          <button type="button" class="voice-bar__btn primary" @click="finishRecording">
            {{ $t('CS_CHAT_VOICE_DONE', '说完了') }}
          </button>
        </div>
        <div v-else class="composer__footer">
          <div class="composer__tools">
            <input
              ref="fileInputRef"
              type="file"
              class="composer__file-input"
              accept="image/*,video/*"
              multiple
              @change="onPickFiles"
            />
            <button
              v-permission="'chat:upload'"
              type="button"
              class="composer__upload"
              :disabled="disabled || pendingFiles.length >= MAX_ATTACHMENTS_PER_TURN"
              :title="$t('CS_CHAT_UPLOAD', '上传图片 / 视频')"
              :aria-label="$t('CS_CHAT_UPLOAD', '上传图片 / 视频')"
              @click="triggerPick"
            >
              <AttachIcon />
            </button>
            <label class="composer-select">
              <select
                class="composer-select__native"
                :value="agentId == null ? '' : String(agentId)"
                :disabled="disabled"
                :aria-label="$t('CS_CHAT_AGENT', '数字员工')"
                @change="agentId = parseSelectId($event)"
              >
                <option value="">{{ $t('CS_CHAT_AGENT_DEFAULT', '自动分配') }}</option>
                <option
                  v-for="item in agents"
                  :key="item.id"
                  :value="String(item.id)"
                >
                  {{ item.agentName }}
                </option>
              </select>
            </label>
            <label class="composer-select">
              <select
                class="composer-select__native"
                :value="model ?? ''"
                :disabled="disabled"
                :aria-label="$t('G2_FIELD_MODEL', '模型')"
                @change="model = parseSelectModel($event)"
              >
                <option value="">{{ $t('CS_CHAT_MODEL_DEFAULT', '默认模型') }}</option>
                <option
                  v-for="item in models"
                  :key="item.modelName"
                  :value="item.modelName"
                >
                  {{ item.displayName }}
                </option>
              </select>
            </label>
          </div>
          <!-- 权限加在外层：v-permission 直接作用于按钮时会清掉 disabled -->
          <span v-permission="'chat:voice'" class="composer__voice-slot">
            <button
              type="button"
              class="composer__voice"
              :disabled="!canRecord"
              :title="$t('CS_CHAT_VOICE_INPUT', '语音输入')"
              :aria-label="$t('CS_CHAT_VOICE_INPUT', '语音输入')"
              @click="startRecording"
            >
              <MicIcon />
            </button>
          </span>
          <button
            type="button"
            class="composer__send"
            :disabled="disabled || uploading || (!draft.trim() && !hasReadyMedia)"
            :aria-label="$t('CS_CHAT_SEND', '发送')"
            @click="submit"
          >
            <SendIcon />
          </button>
        </div>
      </div>
      <p class="disclaimer">{{ $t('CS_CHAT_DISCLAIMER', 'G2rain Chat 由 AI 生成内容，可能不准确。重要信息请核实后再使用。') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'
import { usePermission } from '@g2rain/platform/permission/vue'
import { t } from '../../platform/i18n'
import { useLocaleStore } from '../../platform/stores/locale.store'
import { DictItemApi } from '../dict/api'
import { ChatApi } from './api'
import { MAX_ATTACHMENTS_PER_TURN, VOICE_MAX_SECONDS } from './constants'
import { isNotified } from '../../runtime/http/notified'
import { useVoiceRecorder, VoiceError } from './voice-recorder'
import type {
  AgentProfileItem,
  ModelProfileItem,
  PendingTurnActions,
  ReplyAttachment,
  ResumeAction,
  ChatSendPayload,
} from './type'
import SendIcon from './icons/SendIcon.vue'
import AttachIcon from './icons/AttachIcon.vue'
import MicIcon from './icons/MicIcon.vue'

interface PendingFile {
  localId: string
  name: string
  contentType: string
  uploading: boolean
  progress: number
  fileId?: number
  error?: string
  /** 语音输入的录音；识别失败时保留，供重试 */
  voice?: File
}

const props = defineProps<{
  disabled: boolean
  pendingActions: PendingTurnActions | null
  emptyLayout?: boolean
  agents: AgentProfileItem[]
  models: ModelProfileItem[]
}>()

const agentId = defineModel<number | null>('agentId', { required: true })
const model = defineModel<string | null>('model', { required: true })

const emit = defineEmits<{
  send: [payload: ChatSendPayload]
  action: [action: ResumeAction, userInput?: string]
}>()

const draft = ref('')
const fieldRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const pendingFiles = ref<PendingFile[]>([])
const { locale: userLocale } = storeToRefs(useLocaleStore())

const permission = usePermission()
const uploading = computed(() => pendingFiles.value.some((item) => item.uploading))
const readyFileIds = computed(
  () => pendingFiles.value.filter((item) => item.fileId != null && !item.error).map((item) => item.fileId!),
)

/** 有可单独发送的图片或视频；录音不能脱离文字单独发送 */
const hasReadyMedia = computed(() =>
  pendingFiles.value.some((item) => item.fileId != null && !item.error && !item.voice),
)

const {
  recording,
  seconds: recordedSeconds,
  start: startRecorder,
  stop: stopRecorder,
  cancel: cancelRecording,
} = useVoiceRecorder(() => void finishRecording())
/** 等待麦克风授权中，避免重复点击 */
const startingRecorder = ref(false)
const canRecord = computed(
  () =>
    !props.disabled
    && !startingRecorder.value
    && !uploading.value
    && pendingFiles.value.length < MAX_ATTACHMENTS_PER_TURN,
)

/** RT_RESUME_ACTION 字典文案；按 locale 重载 */
const actionLabelMap = ref<Partial<Record<ResumeAction, string>>>({})

function actionLabelFallback(action: ResumeAction): string {
  if (action === 'CONFIRM') return t('G2_ACT_CONFIRM', '确认')
  if (action === 'REJECT') return t('CS_CHAT_ACT_REJECT', '拒绝')
  if (action === 'CANCEL') return t('G2_BTN_CANCEL', '取消')
  return t('CS_CHAT_ACT_REPLY', '回复')
}

async function loadActionLabels(): Promise<void> {
  try {
    const items = await DictItemApi.loadByUsageCode('RT_RESUME_ACTION')
    const next: Partial<Record<ResumeAction, string>> = {}
    for (const item of items) {
      const code = String(item.code ?? '').trim() as ResumeAction
      if (code && item.name) next[code] = String(item.name)
    }
    actionLabelMap.value = next
  } catch (error) {
    console.warn('[ChatInput] 加载恢复动作字典失败:', error)
    actionLabelMap.value = {}
  }
}

onMounted(() => {
  void loadActionLabels()
})

watch(userLocale, () => {
  DictItemApi.clearUsageCache('RT_RESUME_ACTION')
  void loadActionLabels()
})

const visibleActions = computed(() => {
  void userLocale.value
  if (!props.pendingActions) return []
  return props.pendingActions.actions
    .filter((action) => action !== 'REPLY')
    .map((action) => ({
      value: action,
      label: actionLabelMap.value[action] || actionLabelFallback(action),
    }))
})

function parseSelectId(event: Event): number | null {
  const value = (event.target as HTMLSelectElement).value
  return value === '' ? null : Number(value)
}

function parseSelectModel(event: Event): string | null {
  const value = (event.target as HTMLSelectElement).value
  return value === '' ? null : value
}

function autoResize(): void {
  const el = fieldRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 200)}px`
}

/** 输入法组合输入中（中文、日文等候选上屏前） */
const composing = ref(false)

/**
 * 组合结束后延到下一帧再清标记：部分浏览器先触发 compositionend、再触发确认上屏的那次 Enter。
 */
function onCompositionEnd(): void {
  requestAnimationFrame(() => {
    composing.value = false
  })
}

/** 触屏设备（手机、平板）：软键盘回车用于换行，靠发送按钮发送 */
function isTouchDevice(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches ?? false
}

/**
 * 回车发送；以下情况保留默认行为（上屏或换行），不发送：
 * <ul>
 *   <li>输入法组合中：isComposing（Chrome / Firefox），key 为 Process，以及组合事件兜底（Safari 确认上屏时 isComposing 已为 false）</li>
 *   <li>带修饰键：Shift / Option(Alt) + Enter 换行，Ctrl / Cmd + Enter 不做处理</li>
 *   <li>触屏设备</li>
 * </ul>
 */
function onEnter(event: KeyboardEvent): void {
  if (event.isComposing || event.key === 'Process' || composing.value) return
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return
  if (isTouchDevice()) return
  event.preventDefault()
  submit()
}

function canUpload(): boolean {
  return !props.disabled && permission.getPageElementStatus('chat:upload') === 'ENABLED'
}

function triggerPick(): void {
  if (!canUpload()) return
  fileInputRef.value?.click()
}

function removePending(localId: string): void {
  const removed = pendingFiles.value.find((item) => item.localId === localId)
  pendingFiles.value = pendingFiles.value.filter((item) => item.localId !== localId)
  // 录音没有发送就不保留；上传途中移除的由 recognize 删除
  if (removed?.voice && removed.fileId != null) void ChatApi.discardVoice(removed.fileId)
}

async function addFiles(files: File[]): Promise<void> {
  if (!files.length) return

  const room = MAX_ATTACHMENTS_PER_TURN - pendingFiles.value.length
  if (room <= 0) {
    ElMessage.warning(t('CS_CHAT_UPLOAD_LIMIT', { max: MAX_ATTACHMENTS_PER_TURN }, '每轮最多上传 {max} 个附件'))
    return
  }
  const selected = files.slice(0, room)
  if (files.length > room) {
    ElMessage.warning(t('CS_CHAT_UPLOAD_LIMIT', { max: MAX_ATTACHMENTS_PER_TURN }, '每轮最多上传 {max} 个附件'))
  }

  for (const file of selected) {
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      ElMessage.warning(t('CS_CHAT_UPLOAD_TYPE', '仅支持图片或视频'))
      continue
    }
    const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const pending: PendingFile = {
      localId,
      name: file.name,
      contentType: file.type,
      uploading: true,
      progress: 0,
    }
    pendingFiles.value = [...pendingFiles.value, pending]
    try {
      const uploaded = await ChatApi.uploadWorkspaceFile(file, (percent) => {
        const row = pendingFiles.value.find((item) => item.localId === localId)
        if (row) row.progress = percent
      })
      const row = pendingFiles.value.find((item) => item.localId === localId)
      if (!row) continue
      row.uploading = false
      row.progress = 100
      row.fileId = uploaded.id
    } catch (error) {
      const row = pendingFiles.value.find((item) => item.localId === localId)
      if (!row) continue
      row.uploading = false
      row.error = error instanceof Error ? error.message : t('CS_CHAT_UPLOAD_FAIL', '上传失败')
    }
  }
}

async function onPickFiles(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  await addFiles(files)
}

function voiceErrorText(error: unknown): string {
  const reason = error instanceof VoiceError ? error.reason : 'FAILED'
  if (reason === 'DENIED') return t('CS_CHAT_VOICE_DENIED', '没有麦克风权限，请在浏览器或手机设置里允许使用麦克风')
  if (reason === 'NO_DEVICE') return t('CS_CHAT_VOICE_NO_DEVICE', '没有找到麦克风')
  if (reason === 'UNSUPPORTED') return t('CS_CHAT_VOICE_UNSUPPORTED', '当前浏览器或网址不支持录音')
  return t('CS_CHAT_VOICE_FAIL', '录音失败，请重试')
}

async function startRecording(): Promise<void> {
  if (!canRecord.value || permission.getPageElementStatus('chat:voice') !== 'ENABLED') return
  startingRecorder.value = true
  try {
    await startRecorder()
  } catch (error) {
    ElMessage.warning(voiceErrorText(error))
  } finally {
    startingRecorder.value = false
  }
}

/** 结束录音并识别：文本追加到输入框，由用户确认后再发送 */
async function finishRecording(): Promise<void> {
  if (!recording.value) return
  let file: File | null
  try {
    file = await stopRecorder()
  } catch (error) {
    ElMessage.warning(voiceErrorText(error))
    return
  }
  if (!file) {
    ElMessage.warning(t('CS_CHAT_VOICE_EMPTY', '没有听清，请再说一次'))
    return
  }
  const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  pendingFiles.value = [
    ...pendingFiles.value,
    { localId, name: file.name, contentType: file.type, uploading: true, progress: 0, voice: file },
  ]
  await recognize(localId)
}

/** 上传录音（已上传过的不再传）并识别 */
async function recognize(localId: string): Promise<void> {
  // 途中可能被用户移除，每次都重新取
  const current = (): PendingFile | undefined => pendingFiles.value.find((item) => item.localId === localId)
  const row = current()
  if (!row?.voice) return
  row.uploading = true
  row.error = undefined
  try {
    const fileId = row.fileId ?? (await ChatApi.uploadWorkspaceFile(row.voice)).id
    const uploaded = current()
    if (!uploaded) {
      void ChatApi.discardVoice(fileId)
      return
    }
    uploaded.fileId = fileId
    const text = await ChatApi.transcribe(fileId)
    const done = current()
    if (!done) return
    if (!text) {
      removePending(localId)
      ElMessage.warning(t('CS_CHAT_VOICE_EMPTY', '没有听清，请再说一次'))
      return
    }
    done.uploading = false
    draft.value += text
    void nextTick(() => fieldRef.value?.focus())
  } catch (error) {
    const failed = current()
    if (!failed) return
    failed.uploading = false
    failed.error = t('CS_CHAT_VOICE_RECOGNIZE_FAIL', '识别失败')
    if (!isNotified(error)) ElMessage.error(failed.error)
  }
}

onBeforeUnmount(cancelRecording)

// 录音中开始了新一轮（如点了确认按钮）：放弃录音
watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) cancelRecording()
  },
)

function onDrop(event: DragEvent): void {
  if (!canUpload()) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  void addFiles(files)
}

function onPaste(event: ClipboardEvent): void {
  if (!canUpload()) return
  const files = Array.from(event.clipboardData?.files ?? [])
  if (!files.length) return
  event.preventDefault()
  void addFiles(files)
}

function attachmentTypeOf(contentType: string): ReplyAttachment['type'] {
  if (contentType.startsWith('audio/')) return 'AUDIO'
  return contentType.startsWith('video/') ? 'VIDEO' : 'IMAGE'
}

function submit(): void {
  const text = draft.value.trim()
  if (props.disabled || uploading.value || recording.value) return
  if (!text && !hasReadyMedia.value) return
  if (pendingFiles.value.some((item) => item.uploading || item.error)) return

  const attachments: ReplyAttachment[] = pendingFiles.value
    .filter((item) => item.fileId != null)
    .map((item) => ({
      type: attachmentTypeOf(item.contentType),
      title: item.name,
      content: '',
      fileId: item.fileId,
      status: 'READY',
    }))

  emit('send', {
    text,
    fileIds: readyFileIds.value.slice(),
    attachments,
  })
  draft.value = ''
  pendingFiles.value = []
  void nextTick(autoResize)
}

watch(draft, () => {
  void nextTick(autoResize)
})
</script>

<style scoped>
.chat-input {
  position: relative;
  flex-shrink: 0;
  padding: 0 16px;
  background: transparent;
}

.chat-input.is-empty {
  width: 100%;
  padding: 0;
}

.chat-input__inner {
  width: min(100%, 768px);
  margin: 0 auto;
}

/* 输入框下方提示：上 8px、下 10px 留白，叠在半透明层之上 */
.disclaimer {
  position: relative;
  z-index: 2;
  margin: 0;
  padding: 8px 0 10px;
  font-size: 12px;
  line-height: 18px;
  text-align: center;
  color: var(--g2-text-secondary, #8e8e8e);
}

/* 输入框底 → 面板底：半透明层随提示高度伸缩（手机换行、安全区都能盖住） */
.chat-input:not(.is-empty) .disclaimer {
  background: color-mix(in srgb, var(--g2-bg-container, #fff) 55%, transparent);
}

.action-bar {
  margin-bottom: 10px;
}

.suggestions,
.action-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.suggestions {
  margin-bottom: 8px;
}

/* 单行（34px 高）为胶囊；建议文字来自模型、长短不可控，换行后为圆角矩形并左对齐，不截断 */
.suggestion-btn,
.action-btn {
  max-width: 100%;
  border: 1px solid var(--g2-border-color);
  border-radius: 17px;
  background: var(--g2-bg-container);
  color: var(--g2-text-primary);
  padding: 6px 14px;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.action-btn.primary {
  background: var(--g2-color-primary);
  border-color: var(--g2-color-primary);
  color: #fff;
}

.suggestion-btn:disabled,
.action-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.composer {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 12px 10px 18px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 28px;
  background: var(--g2-bg-container, #fff);
  box-shadow: 0 2px 12px color-mix(in srgb, var(--g2-text-primary) 8%, transparent);
}

.composer.disabled {
  background: var(--g2-bg-muted, #f5f5f5);
  color: var(--g2-text-secondary, #8e8e8e);
}

.composer__field {
  box-sizing: border-box;
  width: 100%;
  min-height: 36px;
  max-height: 200px;
  resize: none;
  border: none;
  outline: none;
  background: transparent;
  color: var(--g2-text-primary);
  font-family: inherit;
  font-size: 16px;
  line-height: 22px;
  padding: 7px 0;
  overflow-y: auto;
}

.composer__field::placeholder {
  color: var(--g2-text-secondary);
}

.composer__field:disabled {
  cursor: not-allowed;
}

.composer__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.composer__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.composer__file-input {
  display: none;
}

.composer__files {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.file-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 8px;
  border-radius: 999px;
  background: var(--g2-bg-muted, #f5f5f5);
  color: var(--g2-text-secondary);
  font-size: 12px;
}

.file-chip__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 140px;
}

.file-chip__err {
  color: var(--g2-color-danger, #f56c6c);
}

.file-chip__remove {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}

.composer__upload {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 50%;
  background: transparent;
  color: var(--g2-text-secondary, #8e8e8e);
  cursor: pointer;
}

.composer__upload:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.file-chip__retry {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--g2-color-primary, #5b6cff);
  font-size: 12px;
  cursor: pointer;
}

.composer__voice-slot {
  flex-shrink: 0;
  margin-left: auto;
}

.composer__voice {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--g2-text-primary);
  cursor: pointer;
}

.composer__voice:not(:disabled):hover {
  background: color-mix(in srgb, var(--g2-text-primary) 8%, transparent);
}

.composer__voice:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

/* 录音中：占用工具栏位置，按钮放大便于点按 */
.voice-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-height: 44px;
}

.voice-bar__dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--g2-color-danger, #f56c6c);
  animation: voice-pulse 1.2s ease-in-out infinite;
}

.voice-bar__text {
  color: var(--g2-text-primary);
  font-size: 16px;
}

.voice-bar__time {
  margin-right: auto;
  color: var(--g2-text-secondary);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

.voice-bar__btn {
  height: 44px;
  padding: 0 20px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 22px;
  background: transparent;
  color: var(--g2-text-primary);
  font-size: 16px;
  cursor: pointer;
}

.voice-bar__btn.primary {
  border-color: var(--g2-color-primary, #5b6cff);
  background: var(--g2-color-primary, #5b6cff);
  color: #fff;
}

@keyframes voice-pulse {
  50% {
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .voice-bar__dot {
    animation: none;
  }
}

.composer-select {
  position: relative;
  flex-shrink: 0;
  min-width: 118px;
  max-width: 180px;
}

.composer-select__native {
  box-sizing: border-box;
  width: 100%;
  min-width: 118px;
  height: 28px;
  padding: 0 24px 0 12px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 999px;
  background: transparent;
  color: var(--g2-text-secondary, #8e8e8e);
  font-family: inherit;
  font-size: 12px;
  line-height: 26px;
  cursor: pointer;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238f8f8f' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 8px center;
}

.composer-select__native:hover:not(:disabled),
.composer-select__native:focus {
  border-color: color-mix(in srgb, var(--g2-text-primary) 28%, transparent);
  outline: none;
}

.composer-select__native:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.composer__send {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: var(--g2-color-primary, #5b6cff);
  color: #fff;
  cursor: pointer;
}

.composer__send:disabled {
  background: color-mix(in srgb, var(--g2-text-primary) 12%, transparent);
  color: color-mix(in srgb, var(--g2-text-primary) 42%, transparent);
  cursor: not-allowed;
}

.composer__send:not(:disabled):hover {
  filter: brightness(1.05);
}

/* 底部手势条、Home 指示条让出安全区 */
.disclaimer {
  padding-bottom: calc(10px + env(safe-area-inset-bottom));
}

/* 手机：边距收窄，两个下拉均分一行 */
@media (max-width: 767px) {
  .chat-input {
    padding: 0 12px;
  }

  /* 390 宽也能一行放下 */
  .disclaimer {
    font-size: 11px;
  }

  .composer__tools {
    flex: 1;
    flex-wrap: nowrap;
  }

  .composer-select {
    flex: 1 1 0;
    min-width: 0;
    max-width: none;
  }

  .composer-select__native {
    min-width: 0;
  }
}

/* 触屏：发送按钮点击区域加大 */
@media (hover: none) {
  .composer__voice,
  .composer__send {
    width: 40px;
    height: 40px;
  }
}
</style>
