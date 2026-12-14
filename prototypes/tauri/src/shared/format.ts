export function fmtDate(value: string, options: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', weekday: 'long' }): string {
  const date = new Date(`${value}T12:00:00`); return Number.isNaN(+date) ? value : new Intl.DateTimeFormat('zh-CN', options).format(date);
}
export function errText(error: unknown): string { return typeof error === 'string' ? error : error instanceof Error ? error.message : '操作暂未完成，请稍后重试。'; }
export function monthNow(): string { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`; }
