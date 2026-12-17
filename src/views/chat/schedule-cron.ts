/**
 * 周期选项 ↔ 6 段 cron（秒 分 时 日 月 周）。
 */

export type ScheduleFreq = 'ONCE' | 'DAILY' | 'WEEKLY' | 'MONTHLY'

export interface ScheduleCycleValue {
  freq: ScheduleFreq
  /** ONCE：本地日期时间，格式 YYYY-MM-DDTHH:mm:ss */
  runAt?: string
  /** 时：0–23 */
  hour: number
  /** 分：0–59 */
  minute: number
  /** 周几：0=周日 … 6=周六（与 Spring cron 一致） */
  dayOfWeek?: number
  /** 每月几号：1–31 */
  dayOfMonth?: number
}

/** 组装 6 段 cron */
export function toCronExpr(cycle: ScheduleCycleValue): string | undefined {
  if (cycle.freq === 'ONCE') return undefined
  const sec = 0
  const min = cycle.minute
  const hour = cycle.hour
  if (cycle.freq === 'DAILY') {
    return `${sec} ${min} ${hour} * * *`
  }
  if (cycle.freq === 'WEEKLY') {
    const dow = cycle.dayOfWeek ?? 1
    return `${sec} ${min} ${hour} * * ${dow}`
  }
  const dom = cycle.dayOfMonth ?? 1
  return `${sec} ${min} ${hour} ${dom} * *`
}

/** 从 cron / runAt 解析回表单；无法识别时退回每天 9:00 */
export function fromTaskSchedule(input: {
  scheduleType?: string
  cronExpr?: string | null
  runAt?: string | null
}): ScheduleCycleValue {
  if (input.scheduleType === 'ONCE' && input.runAt) {
    const local = input.runAt.replace(' ', 'T').slice(0, 19)
    const d = new Date(local)
    return {
      freq: 'ONCE',
      runAt: local,
      hour: Number.isNaN(d.getTime()) ? 9 : d.getHours(),
      minute: Number.isNaN(d.getTime()) ? 0 : d.getMinutes(),
    }
  }
  const parts = (input.cronExpr ?? '').trim().split(/\s+/)
  if (parts.length === 6) {
    const minute = Number(parts[1])
    const hour = Number(parts[2])
    const day = parts[3]
    const week = parts[5]
    if (day === '*' && week === '*') {
      return { freq: 'DAILY', hour, minute }
    }
    if (day === '*' && week !== '*') {
      return { freq: 'WEEKLY', hour, minute, dayOfWeek: Number(week) }
    }
    if (day !== '*' && week === '*') {
      return { freq: 'MONTHLY', hour, minute, dayOfMonth: Number(day) }
    }
  }
  return { freq: 'DAILY', hour: 9, minute: 0 }
}

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}
