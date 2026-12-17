<template>
  <el-drawer
    :model-value="open"
    class="schedule-drawer"
    size="min(480px, 100vw)"
    direction="rtl"
    append-to-body
    destroy-on-close
    :title="$t('CS_SCH_TITLE', '定时任务')"
    @close="emit('close')"
  >
    <div class="schedule-panel">
      <div class="panel-toolbar">
        <button type="button" class="primary-btn" @click="openCreate">
          {{ $t('CS_SCH_BTN_CREATE', '新建任务') }}
        </button>
        <button type="button" class="ghost-btn" :disabled="loading" @click="reload">
          {{ $t('G2_BTN_REFRESH', '刷新') }}
        </button>
      </div>

      <p class="panel-hint">{{ $t('CS_SCH_WRITE_HINT', '该任务涉及的写操作会自动执行，不再逐次确认') }}</p>

      <div v-if="loading" class="panel-status">{{ $t('CS_CHAT_LIST_LOADING', '加载中…') }}</div>
      <div v-else-if="tasks.length === 0" class="panel-empty">{{ $t('CS_SCH_EMPTY', '暂无定时任务') }}</div>

      <ul v-else class="task-list">
        <li v-for="task in tasks" :key="task.id" class="task-card">
          <div class="task-card__head">
            <strong class="task-name">{{ task.taskName }}</strong>
            <span class="task-status">{{ formatTaskStatus(task.status, task.pauseReason) }}</span>
          </div>
          <div class="task-meta">{{ formatScheduleCycle(task) }}</div>
          <div class="task-meta">
            {{ $t('CS_SCH_NEXT', '下次执行') }}：{{ formatDateTime(task.nextFireAt) }}
          </div>
          <div class="task-meta">
            {{ $t('CS_SCH_LAST_RESULT', '最近结果') }}：{{ lastResultText(task) }}
          </div>
          <div class="task-actions">
            <button type="button" class="link-btn" @click="openEdit(task)">{{ $t('G2_BTN_EDIT', '编辑') }}</button>
            <button
              v-if="task.status === 'ACTIVE'"
              type="button"
              class="link-btn"
              @click="onPause(task)"
            >
              {{ $t('CS_SCH_BTN_PAUSE', '暂停') }}
            </button>
            <button
              v-else
              type="button"
              class="link-btn"
              @click="onResume(task)"
            >
              {{ $t('CS_SCH_BTN_RESUME', '恢复') }}
            </button>
            <button type="button" class="link-btn" @click="onRunNow(task)">{{ $t('CS_SCH_BTN_RUN_NOW', '立即执行') }}</button>
            <button type="button" class="link-btn" @click="openRuns(task)">{{ $t('CS_SCH_BTN_RUNS', '执行记录') }}</button>
            <button type="button" class="link-btn danger" @click="onDelete(task)">{{ $t('G2_BTN_DELETE', '删除') }}</button>
          </div>
        </li>
      </ul>
    </div>

    <!-- 新建 / 编辑 -->
    <el-dialog
      v-model="formVisible"
      :title="editingId == null ? $t('CS_SCH_BTN_CREATE', '新建任务') : $t('CS_SCH_EDIT_TITLE', '编辑任务')"
      width="440px"
      append-to-body
      destroy-on-close
      @closed="resetForm"
    >
      <p class="form-alert">{{ $t('CS_SCH_WRITE_HINT', '该任务涉及的写操作会自动执行，不再逐次确认') }}</p>
      <div class="form-grid">
        <label class="form-field">
          <span>{{ $t('CS_CHAT_AGENT', '数字员工') }}</span>
          <select v-model="form.agentId" class="form-control">
            <option disabled :value="0">{{ $t('CS_SCH_AGENT_PH', '请选择数字员工') }}</option>
            <option v-for="item in agents" :key="item.id" :value="item.id">{{ item.agentName }}</option>
          </select>
        </label>
        <label class="form-field">
          <span>{{ $t('CS_SCH_FIELD_NAME', '名称') }}</span>
          <input v-model="form.taskName" class="form-control" maxlength="128" />
        </label>
        <label class="form-field">
          <span>{{ $t('CS_SCH_FIELD_PROMPT', '发给数字员工的内容') }}</span>
          <textarea v-model="form.prompt" class="form-control form-textarea" rows="4" />
        </label>
        <label class="form-field">
          <span>{{ $t('CS_SCH_FIELD_FREQ', '周期') }}</span>
          <select v-model="form.freq" class="form-control">
            <option value="ONCE">{{ $t('CS_SCH_FREQ_ONCE', '仅一次') }}</option>
            <option value="DAILY">{{ $t('CS_SCH_FREQ_DAILY', '每天') }}</option>
            <option value="WEEKLY">{{ $t('CS_SCH_FREQ_WEEKLY', '每周') }}</option>
            <option value="MONTHLY">{{ $t('CS_SCH_FREQ_MONTHLY', '每月') }}</option>
          </select>
        </label>
        <label v-if="form.freq === 'ONCE'" class="form-field">
          <span>{{ $t('CS_SCH_FIELD_RUN_AT', '执行时间') }}</span>
          <input v-model="form.runAtLocal" type="datetime-local" class="form-control" step="60" />
        </label>
        <template v-else>
          <label v-if="form.freq === 'WEEKLY'" class="form-field">
            <span>{{ $t('CS_SCH_FIELD_WEEKDAY', '每周几') }}</span>
            <select v-model.number="form.dayOfWeek" class="form-control">
              <option v-for="d in weekDays" :key="d.value" :value="d.value">{{ d.label }}</option>
            </select>
          </label>
          <label v-if="form.freq === 'MONTHLY'" class="form-field">
            <span>{{ $t('CS_SCH_FIELD_MONTH_DAY', '每月几号') }}</span>
            <select v-model.number="form.dayOfMonth" class="form-control">
              <option v-for="d in 31" :key="d" :value="d">{{ d }}</option>
            </select>
          </label>
          <label class="form-field">
            <span>{{ $t('CS_SCH_FIELD_TIME', '时间') }}</span>
            <input v-model="form.timeLocal" type="time" class="form-control" step="60" />
          </label>
        </template>
      </div>
      <template #footer>
        <button type="button" class="ghost-btn" @click="formVisible = false">{{ $t('G2_BTN_CANCEL', '取消') }}</button>
        <button type="button" class="primary-btn" :disabled="saving" @click="submitForm">
          {{ $t('G2_BTN_SAVE', '保存') }}
        </button>
      </template>
    </el-dialog>

    <!-- 执行记录 -->
    <el-dialog
      v-model="runsVisible"
      :title="runsTask ? $t('CS_SCH_RUNS_TITLE', { name: runsTask.taskName }, '执行记录 · {name}') : $t('CS_SCH_BTN_RUNS', '执行记录')"
      width="560px"
      append-to-body
      destroy-on-close
    >
      <div v-if="runsLoading" class="panel-status">{{ $t('CS_CHAT_LIST_LOADING', '加载中…') }}</div>
      <div v-else-if="runs.length === 0" class="panel-empty">{{ $t('CS_SCH_RUNS_EMPTY', '暂无执行记录') }}</div>
      <ul v-else class="run-list">
        <li
          v-for="run in runs"
          :key="run.id"
          class="run-card"
          :class="{ waiting: run.status === 'WAITING' }"
          @click="onOpenRun(run)"
        >
          <div class="run-card__head">
            <span>{{ formatDateTime(run.fireAt) }}</span>
            <strong :class="{ 'is-waiting': run.status === 'WAITING' }">{{ formatRunStatus(run.status) }}</strong>
          </div>
          <div class="task-meta">
            {{ $t('CS_SCH_RUN_STARTED', '开始') }}：{{ formatDateTime(run.startedAt) }}
            · {{ $t('CS_SCH_RUN_ENDED', '结束') }}：{{ formatDateTime(run.endedAt) }}
          </div>
          <div v-if="run.errorCode || run.skipReason" class="task-meta danger-text">
            {{ run.errorCode ? t(run.errorCode, run.errorCode) : skipReasonText(run.skipReason) }}
          </div>
          <div v-if="run.conversationId" class="task-meta linkish">
            {{ $t('CS_SCH_OPEN_CONV', '打开会话') }}
          </div>
        </li>
      </ul>
      <div v-if="runsTotal > runs.length" class="panel-toolbar">
        <button type="button" class="ghost-btn" :disabled="runsLoading" @click="loadMoreRuns">
          {{ $t('CS_CHAT_LIST_LOADING_MORE', '加载更多…') }}
        </button>
      </div>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { t } from '../../platform/i18n'
import { ChatApi } from './api'
import { browserTimeZone, fromTaskSchedule, toCronExpr, type ScheduleFreq } from './schedule-cron'
import {
  formatDateTime,
  formatRunStatus,
  formatScheduleCycle,
  formatTaskStatus,
} from './schedule-label'
import type { AgentProfileItem, ScheduleRunItem, ScheduleTaskItem } from './type'

const props = defineProps<{
  open: boolean
  agents: AgentProfileItem[]
}>()

const emit = defineEmits<{
  close: []
  openConversation: [conversationId: string]
  unreadChanged: []
}>()

const loading = ref(false)
const saving = ref(false)
const tasks = ref<ScheduleTaskItem[]>([])
/** 任务最近一次执行状态，按 taskId */
const lastRunByTask = ref<Record<number, ScheduleRunItem | undefined>>({})

const formVisible = ref(false)
const editingId = ref<number | null>(null)
const form = reactive({
  agentId: 0 as number,
  taskName: '',
  prompt: '',
  freq: 'DAILY' as ScheduleFreq,
  runAtLocal: '',
  timeLocal: '09:00',
  dayOfWeek: 1,
  dayOfMonth: 1,
})

const runsVisible = ref(false)
const runsTask = ref<ScheduleTaskItem | null>(null)
const runs = ref<ScheduleRunItem[]>([])
const runsLoading = ref(false)
const runsPage = ref(1)
const runsTotal = ref(0)

const weekDays = computed(() => [
  { value: 0, label: t('CS_SCH_WEEK_SUN', '周日') },
  { value: 1, label: t('CS_SCH_WEEK_MON', '周一') },
  { value: 2, label: t('CS_SCH_WEEK_TUE', '周二') },
  { value: 3, label: t('CS_SCH_WEEK_WED', '周三') },
  { value: 4, label: t('CS_SCH_WEEK_THU', '周四') },
  { value: 5, label: t('CS_SCH_WEEK_FRI', '周五') },
  { value: 6, label: t('CS_SCH_WEEK_SAT', '周六') },
])

watch(
  () => props.open,
  (open) => {
    if (open) void reload()
  },
)

async function reload(): Promise<void> {
  loading.value = true
  try {
    tasks.value = await ChatApi.listMyScheduleTasks()
    const entries = await Promise.all(
      tasks.value.map(async (task) => {
        try {
          const page = await ChatApi.listScheduleRuns(task.id, 1, 1)
          return [task.id, page.records[0]] as const
        } catch {
          return [task.id, undefined] as const
        }
      }),
    )
    const map: Record<number, ScheduleRunItem | undefined> = {}
    for (const [id, run] of entries) map[id] = run
    lastRunByTask.value = map
  } catch {
    tasks.value = []
  } finally {
    loading.value = false
  }
}

function lastResultText(task: ScheduleTaskItem): string {
  const run = lastRunByTask.value[task.id]
  if (!run) return task.lastFireAt ? formatDateTime(task.lastFireAt) : '—'
  return `${formatRunStatus(run.status)} · ${formatDateTime(run.fireAt)}`
}

function openCreate(): void {
  editingId.value = null
  resetForm()
  if (props.agents[0]) form.agentId = props.agents[0].id
  formVisible.value = true
}

function openEdit(task: ScheduleTaskItem): void {
  editingId.value = task.id
  const cycle = fromTaskSchedule(task)
  form.agentId = task.agentId
  form.taskName = task.taskName
  form.prompt = task.prompt
  form.freq = cycle.freq
  form.dayOfWeek = cycle.dayOfWeek ?? 1
  form.dayOfMonth = cycle.dayOfMonth ?? 1
  form.timeLocal = `${String(cycle.hour).padStart(2, '0')}:${String(cycle.minute).padStart(2, '0')}`
  form.runAtLocal = cycle.runAt ? cycle.runAt.slice(0, 16) : ''
  formVisible.value = true
}

function resetForm(): void {
  form.agentId = 0
  form.taskName = ''
  form.prompt = ''
  form.freq = 'DAILY'
  form.runAtLocal = ''
  form.timeLocal = '09:00'
  form.dayOfWeek = 1
  form.dayOfMonth = 1
}

function parseTime(): { hour: number; minute: number } {
  const [h, m] = form.timeLocal.split(':').map(Number)
  return { hour: h || 0, minute: m || 0 }
}

async function submitForm(): Promise<void> {
  if (!form.agentId || !form.taskName.trim() || !form.prompt.trim()) {
    ElMessage.warning(t('CS_SCH_FORM_REQUIRED', '请填写数字员工、名称与内容'))
    return
  }
  const { hour, minute } = parseTime()
  const timeZone = browserTimeZone()
  const payload =
    form.freq === 'ONCE'
      ? {
          agentId: form.agentId,
          taskName: form.taskName.trim(),
          prompt: form.prompt.trim(),
          scheduleType: 'ONCE' as const,
          runAt: (form.runAtLocal || '').replace('T', ' ').length === 16
            ? `${form.runAtLocal.replace('T', ' ')}:00`
            : form.runAtLocal.replace('T', ' '),
          timeZone,
        }
      : {
          agentId: form.agentId,
          taskName: form.taskName.trim(),
          prompt: form.prompt.trim(),
          scheduleType: 'CRON' as const,
          cronExpr: toCronExpr({
            freq: form.freq,
            hour,
            minute,
            dayOfWeek: form.dayOfWeek,
            dayOfMonth: form.dayOfMonth,
          }),
          timeZone,
        }

  if (form.freq === 'ONCE' && !form.runAtLocal) {
    ElMessage.warning(t('CS_SCH_FORM_REQUIRED', '请填写数字员工、名称与内容'))
    return
  }

  saving.value = true
  try {
    if (editingId.value == null) {
      await ChatApi.createScheduleTask(payload)
    } else {
      await ChatApi.updateScheduleTask(editingId.value, payload)
    }
    formVisible.value = false
    await reload()
  } catch {
    // http 层已提示
  } finally {
    saving.value = false
  }
}

async function onPause(task: ScheduleTaskItem): Promise<void> {
  try {
    await ChatApi.pauseScheduleTask(task.id)
    await reload()
  } catch {
    /* notified */
  }
}

async function onResume(task: ScheduleTaskItem): Promise<void> {
  try {
    await ChatApi.resumeScheduleTask(task.id)
    await reload()
  } catch {
    /* notified */
  }
}

async function onRunNow(task: ScheduleTaskItem): Promise<void> {
  try {
    await ChatApi.runScheduleTaskNow(task.id)
    ElMessage.success(t('CS_SCH_RUN_NOW_OK', '已受理，稍后可在执行记录中查看'))
    emit('unreadChanged')
  } catch {
    /* notified */
  }
}

async function onDelete(task: ScheduleTaskItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      t('CS_SCH_DELETE_CONFIRM', { name: task.taskName }, '确定删除定时任务「{name}」吗？'),
      t('CS_SCH_DELETE_TITLE', '删除定时任务'),
      {
        type: 'warning',
        confirmButtonText: t('G2_BTN_DELETE', '删除'),
        cancelButtonText: t('G2_BTN_CANCEL', '取消'),
        confirmButtonClass: 'el-button--danger',
      },
    )
  } catch {
    return
  }
  try {
    await ChatApi.deleteScheduleTask(task.id)
    await reload()
    emit('unreadChanged')
  } catch {
    /* notified */
  }
}

async function openRuns(task: ScheduleTaskItem): Promise<void> {
  runsTask.value = task
  runsVisible.value = true
  runsPage.value = 1
  runs.value = []
  await loadRuns(true)
}

async function loadRuns(reset: boolean): Promise<void> {
  if (!runsTask.value) return
  runsLoading.value = true
  try {
    const page = await ChatApi.listScheduleRuns(runsTask.value.id, runsPage.value, 10)
    runsTotal.value = page.total
    runs.value = reset ? page.records : [...runs.value, ...page.records]
  } catch {
    if (reset) runs.value = []
  } finally {
    runsLoading.value = false
  }
}

async function loadMoreRuns(): Promise<void> {
  runsPage.value += 1
  await loadRuns(false)
}

function skipReasonText(code?: string | null): string {
  if (!code) return ''
  if (code === 'OVERLAP') return t('CS_SCH_SKIP_OVERLAP', '上次未结束')
  if (code === 'MISSED') return t('CS_SCH_SKIP_MISSED', '错过执行时间')
  return t(code, code)
}

async function onOpenRun(run: ScheduleRunItem): Promise<void> {
  try {
    await ChatApi.markScheduleRunRead(run.id)
    emit('unreadChanged')
  } catch {
    /* ignore */
  }
  if (run.conversationId) {
    runsVisible.value = false
    emit('close')
    emit('openConversation', run.conversationId)
  }
}
</script>

<style scoped>
.schedule-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 100%;
}

.panel-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.panel-hint,
.form-alert {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--g2-color-warning, #e6a23c) 16%, transparent);
  color: var(--g2-text-primary);
  font-size: 13px;
  line-height: 1.45;
}

.panel-status,
.panel-empty {
  color: var(--g2-text-secondary);
  font-size: 13px;
  padding: 24px 0;
  text-align: center;
}

.task-list,
.run-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}

.task-card,
.run-card {
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 12px;
  padding: 12px;
  background: var(--g2-bg-container, #fff);
}

.run-card {
  cursor: pointer;
}

.run-card.waiting {
  border-color: color-mix(in srgb, var(--g2-color-warning, #e6a23c) 55%, transparent);
  background: color-mix(in srgb, var(--g2-color-warning, #e6a23c) 10%, transparent);
}

.task-card__head,
.run-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.task-name {
  font-size: 14px;
  color: var(--g2-text-primary);
}

.task-status,
.task-meta {
  color: var(--g2-text-secondary);
  font-size: 12px;
  line-height: 1.5;
}

.task-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 10px;
}

.primary-btn,
.ghost-btn,
.link-btn {
  border: none;
  background: transparent;
  cursor: pointer;
  font-family: inherit;
}

.primary-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--g2-color-primary, #5b6cff);
  color: #fff;
  font-size: 13px;
}

.ghost-btn {
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  color: var(--g2-text-primary);
  font-size: 13px;
}

.ghost-btn:disabled,
.primary-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.link-btn {
  padding: 0;
  color: var(--g2-color-primary, #5b6cff);
  font-size: 12px;
}

.link-btn.danger,
.danger-text {
  color: var(--g2-color-danger, #f56c6c);
}

.is-waiting {
  color: var(--g2-color-warning, #e6a23c);
}

.linkish {
  color: var(--g2-color-primary, #5b6cff);
}

.form-grid {
  display: grid;
  gap: 12px;
}

.form-field {
  display: grid;
  gap: 6px;
  font-size: 13px;
  color: var(--g2-text-primary);
}

.form-control {
  box-sizing: border-box;
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--g2-border-color, #e5e5e5);
  border-radius: 10px;
  background: var(--g2-bg-container, #fff);
  color: var(--g2-text-primary);
  font: inherit;
}

.form-textarea {
  height: auto;
  padding: 8px 10px;
  resize: vertical;
}
</style>
