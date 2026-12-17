/**
 * 定时任务周期、状态等展示文案。
 */

import { t } from '../../platform/i18n'
import { fromTaskSchedule, type ScheduleFreq } from './schedule-cron'
import type { ScheduleRunStatus, ScheduleTaskItem, ScheduleTaskStatus } from './type'

const pad = (n: number): string => String(n).padStart(2, '0')

function timeText(hour: number, minute: number): string {
  return `${pad(hour)}:${pad(minute)}`
}

function weekdayLabel(day: number): string {
  const keys = [
    'CS_SCH_WEEK_SUN',
    'CS_SCH_WEEK_MON',
    'CS_SCH_WEEK_TUE',
    'CS_SCH_WEEK_WED',
    'CS_SCH_WEEK_THU',
    'CS_SCH_WEEK_FRI',
    'CS_SCH_WEEK_SAT',
  ] as const
  const fallbacks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  const idx = ((day % 7) + 7) % 7
  return t(keys[idx], fallbacks[idx])
}

/** 周期列：仅一次 / 每天 / 每周几 / 每月几号 + 时间 */
export function formatScheduleCycle(task: Pick<ScheduleTaskItem, 'scheduleType' | 'cronExpr' | 'runAt'>): string {
  const cycle = fromTaskSchedule(task)
  const clock = timeText(cycle.hour, cycle.minute)
  if (cycle.freq === 'ONCE') {
    const at = (task.runAt ?? '').replace('T', ' ').slice(0, 16)
    return t('CS_SCH_CYCLE_ONCE_AT', { at }, '仅一次 · {at}')
  }
  if (cycle.freq === 'DAILY') {
    return t('CS_SCH_CYCLE_DAILY_AT', { time: clock }, '每天 {time}')
  }
  if (cycle.freq === 'WEEKLY') {
    return t(
      'CS_SCH_CYCLE_WEEKLY_AT',
      { day: weekdayLabel(cycle.dayOfWeek ?? 1), time: clock },
      '每{day} {time}',
    )
  }
  return t(
    'CS_SCH_CYCLE_MONTHLY_AT',
    { day: cycle.dayOfMonth ?? 1, time: clock },
    '每月 {day} 号 {time}',
  )
}

export function formatTaskStatus(status: ScheduleTaskStatus, pauseReason?: string | null): string {
  if (status === 'ACTIVE') return t('CS_SCH_STATUS_ACTIVE', '启用')
  if (status === 'ENDED') return t('CS_SCH_STATUS_ENDED', '已结束')
  const base = t('CS_SCH_STATUS_PAUSED', '已暂停')
  if (!pauseReason) return base
  // pauseReason 为错误码，优先走 i18n 包里的码文案
  const reason = t(pauseReason, pauseReason)
  return `${base}（${reason}）`
}

export function formatRunStatus(status: ScheduleRunStatus): string {
  if (status === 'RUNNING') return t('CS_SCH_RUN_RUNNING', '执行中')
  if (status === 'DONE') return t('CS_SCH_RUN_DONE', '已完成')
  if (status === 'WAITING') return t('CS_SCH_RUN_WAITING', '待你确认')
  if (status === 'FAILED') return t('CS_SCH_RUN_FAILED', '失败')
  return t('CS_SCH_RUN_SKIPPED', '已跳过')
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 19)
}

export function freqLabel(freq: ScheduleFreq): string {
  if (freq === 'ONCE') return t('CS_SCH_FREQ_ONCE', '仅一次')
  if (freq === 'DAILY') return t('CS_SCH_FREQ_DAILY', '每天')
  if (freq === 'WEEKLY') return t('CS_SCH_FREQ_WEEKLY', '每周')
  return t('CS_SCH_FREQ_MONTHLY', '每月')
}
