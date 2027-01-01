export type TurnStatus = 'DONE' | 'WAITING' | 'FAILED' | 'CANCELLED'
export type ResumeAction = 'REPLY' | 'CONFIRM' | 'REJECT' | 'CANCEL'

export type StepStage = 'ROUTE' | 'PLAN' | 'NODE' | 'ROUND' | 'MODEL' | 'TOOL' | 'VERIFY'

/** 工具种类；仅 TOOL 环节有值，决定步骤图标 */
export type ToolKind =
  | 'CONTROL'
  | 'ENV'
  | 'SESSION'
  | 'NODE'
  | 'SEARCH'
  | 'FETCH'
  | 'IMPORT'
  | 'ANALYZE'
  | 'REPORT'
  | 'BUSINESS'
export type ReplyAttachmentType = 'REPORT' | 'TABLE' | 'IMAGE' | 'VIDEO' | 'AUDIO'
export type AttachmentStatus = 'GENERATING' | 'READY' | 'FAILED'

/** 表格附件正文。rows 可能只是前若干行，total 为真实行数 */
export interface TableAttachmentContent {
  columns: string[]
  rows: unknown[][]
  total: number
}

export interface ReplyAttachment {
  type: ReplyAttachmentType
  title: string
  content: string
  /** 文件库 ID；图片 / 视频可空（生成中） */
  fileId?: number | null
  /** 异步生成记录 ID */
  generationId?: number | null
  /** 生成状态；读出时按 generationId 回填 */
  status?: AttachmentStatus | null
}
/** WARN：已完成，但附带须让用户知道的警告（detail 为警告说明） */
export type StepStatus = 'RUNNING' | 'DONE' | 'WARN' | 'FAILED'

/** 执行步骤；同一步骤的开始与结束共用 stepId，按 parentStepId 组成层级 */
export interface TurnStep {
  stepId: string
  parentStepId?: string
  stage: StepStage
  toolKind?: ToolKind
  status: StepStatus
  title: string
  detail?: string
  nodeId?: string
  round?: number
  elapsedMs?: number
  errorCode?: string
}

export interface TurnEvent {
  type: 'PROGRESS' | 'TITLE' | 'RESULT' | 'GONE'
  conversationId: string
  /** Redis Stream entry id；断线续传用；追加失败时可空 */
  eventId?: string
  traceId?: string
  /** 执行步骤；仅 PROGRESS */
  step?: TurnStep
  text?: string
  status?: TurnStatus
  actions?: ResumeAction[]
  suggestions?: string[]
  /** 最终回复的发言时间 epoch ms，与入库一致；仅 RESULT */
  createdAtMs?: number
  /** 本轮耗时毫秒，与入库一致；仅 RESULT */
  elapsedMs?: number
  /** 失败时的业务错误码；仅 RESULT 且 FAILED */
  errorCode?: string
  attachments?: ReplyAttachment[]
}

/** 会话列表下一页游标：上一批最后一条的 lastMessageTime 原串 + 行主键 */
export interface ConversationCursor {
  beforeTime: string
  beforeId: number
}

/** 消息列表向上翻页游标：当前最早一条的 createdAtMs + 行主键 */
export interface MessageCursor {
  beforeMs: number
  beforeId: number
}

export interface TurnRequest {
  channel: string
  conversationId?: string
  agentId?: number
  /** 本轮选用的模型名；空则由模型服务按默认路由 */
  model?: string
  userInput?: string
  action?: ResumeAction
  /** 用户时区（IANA 名），可空 */
  timeZone?: string
  /** 本轮用户上传的文件 ID（图片 / 视频 / 录音）；只有录音时须带 userInput */
  fileIds?: number[]
}

/** 对应 studio `/agent_profile/options`（仅 id + 名称） */
export interface AgentProfileItem {
  id: number
  agentName: string
}

/** 对应 model `/model_service_profile/options`；下拉 value 用 modelName，展示用 displayName */
export interface ModelProfileItem {
  id?: number
  modelName: string
  displayName: string
}

/** Chat 首页展示的租户问题模板。 */
export interface ChatPromptTemplate {
  id: number
  promptText: string
  sortOrder: number
  status: 'ACTIVE' | 'INACTIVE'
}

export interface ChatConversation {
  id?: number
  conversationId: string
  title?: string
  lastMessageTime?: string
}

export interface ChatMessageRecord {
  id?: number
  messageId?: string
  conversationId?: string
  role?: string
  messageType?: string
  nodeId?: string
  content?: string
  createdAtMs?: number
  /** 本轮耗时毫秒；仅最终回复 */
  elapsedMs?: number
  traceId?: string
  /** 本轮执行步骤；仅最终回复 */
  progress?: TurnStep[]
  attachments?: ReplyAttachment[]
}

export interface ChatMessageItem {
  id: string
  role: 'USER' | 'AGENT'
  content: string
  createdAtMs?: number
  /** 本轮执行耗时；仅 AGENT 最终回复，旧消息为空 */
  elapsedMs?: number
  /** 本轮执行步骤；仅 AGENT 最终回复 */
  progress?: TurnStep[]
  attachments?: ReplyAttachment[]
  /** 本轮追踪号；失败时展示末 6 位 */
  traceId?: string
  /** 本轮是否失败 */
  failed?: boolean
  /** 执行过程是否展开；执行中展开过，出结果后保持展开 */
  progressExpanded?: boolean
}

export interface PendingTurnActions {
  actions: ResumeAction[]
  suggestions: string[]
}

/** 输入框发送载荷：正文可空（仅附件时），fileIds 为已上传完成的文件 */
export interface ChatSendPayload {
  text: string
  fileIds: number[]
  attachments: ReplyAttachment[]
}

/** 定时任务 */
export type ScheduleTaskStatus = 'ACTIVE' | 'PAUSED' | 'ENDED'
export type ScheduleRunStatus = 'RUNNING' | 'DONE' | 'WAITING' | 'FAILED' | 'SKIPPED'

export interface ScheduleTaskItem {
  id: number
  agentId: number
  taskName: string
  prompt: string
  scheduleType: 'ONCE' | 'CRON'
  cronExpr?: string | null
  runAt?: string | null
  status: ScheduleTaskStatus
  pauseReason?: string | null
  nextFireAt?: string | null
  lastFireAt?: string | null
  runCount?: number | null
  timeZone?: string | null
}

export interface ScheduleTaskForm {
  agentId: number
  taskName: string
  prompt: string
  scheduleType: 'ONCE' | 'CRON'
  cronExpr?: string
  runAt?: string
  timeZone: string
}

export interface ScheduleRunItem {
  id: number
  taskId: number
  fireAt?: string | null
  status: ScheduleRunStatus
  conversationId?: string | null
  traceId?: string | null
  startedAt?: string | null
  endedAt?: string | null
  errorCode?: string | null
  skipReason?: string | null
  readFlag?: number | null
}

export interface FileObjectItem {
  id: number
  name: string
  contentType: string
  size: number
}
