import { finiteNumber, isRecord, records, text } from './models.ts';
import { learningDate } from './learning.ts';
export interface CardBalance { balance: number; subsidy: number | null; status: string }
export interface CardBill { timeText: string; time: string | null; subject: string; amount: number; fee: number | null; balanceAfter: number | null; station: string }
export interface CardMonth { month: string; bills: CardBill[]; truncated: boolean }
export interface CardReport { balance: CardBalance | null; month: string; bills: CardBill[] | null; truncated: boolean; warnings: string[] }
export interface CardState { accountKey: string; balance: CardBalance | null; months: Record<string, CardMonth>; warnings: string[] }
export const cardPageLimit = 10;
/** Strict money grammar, shared with Flutter's browser bridge; masked/partial values are not zero. */
export function parseMoney(raw: unknown): number | null {
  const value = text(raw).replace(/[￥¥元\s]/g, '');
  return /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(value) ? finiteNumber(value.replace(/,/g, '')) : null;
}
export function parseCardBalance(raw: unknown): CardBalance {
  if (!isRecord(raw) || typeof raw.balance !== 'number' || !Number.isFinite(raw.balance)) throw new Error('主钱包余额未读取');
  return { balance: raw.balance, subsidy: typeof raw.subsidy === 'number' ? finiteNumber(raw.subsidy) : null, status: text(raw.status) };
}
export function parseCardBill(raw: unknown): CardBill {
  if (!isRecord(raw) || typeof raw.amount !== 'number' || !Number.isFinite(raw.amount)) throw new Error('流水金额无效');
  return { timeText: text(raw.timeText), time: learningDate(raw.timeText), subject: text(raw.subject), amount: raw.amount,
    fee: finiteNumber(raw.fee), balanceAfter: finiteNumber(raw.balanceAfter), station: text(raw.station) };
}
export function isCardMonth(month: string): boolean { return /^\d{4}-(0[1-9]|1[0-2])$/.test(month); }
export function shiftCardMonth(month: string, delta: number): string {
  if (!isCardMonth(month) || !Number.isInteger(delta)) throw new Error('月份无效');
  const [year, number] = month.split('-').map(Number), index = year * 12 + number - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(((index % 12) + 12) % 12 + 1).padStart(2, '0')}`;
}
export function cardMonthRange(month: string): { start: string; end: string } {
  if (!isCardMonth(month)) throw new Error('月份无效');
  const [year, number] = month.split('-').map(Number);
  return { start: `${month}-01`, end: `${month}-${new Date(Date.UTC(year, number, 0)).getUTCDate()}` };
}
export function parseCardReport(payload: unknown): CardReport {
  if (!isRecord(payload)) throw new Error('校园卡数据返回格式异常');
  if (payload.error != null) throw new Error(text(payload.error));
  const warnings = Array.isArray(payload.warnings) ? payload.warnings.map(v => text(v)) : [];
  const balance = isRecord(payload.balance) ? parseCardBalance(payload.balance) : null;
  const bills = Array.isArray(payload.bills) ? records(payload.bills).map(parseCardBill) : null;
  if (!balance && !bills) throw new Error(warnings.length ? warnings.join('\n') : '校园卡数据尚未读取');
  return { balance, bills, month: text(payload.month), truncated: payload.truncated === true, warnings };
}
/** Caller supplies the portal account identity; switching accounts never inherits a previous wallet/month. */
export function mergeCardReport(report: CardReport, accountKey: string, previous?: CardState | null): CardState {
  if (!accountKey) throw new Error('校园卡账号未确认');
  if (!report.balance && !report.bills) throw new Error(report.warnings.join('\n') || '校园卡数据尚未读取');
  const same = accountKey === previous?.accountKey;
  const months = same && previous ? { ...previous.months } : {};
  if (isCardMonth(report.month) && report.bills !== null) months[report.month] = { month: report.month, bills: [...report.bills], truncated: report.truncated };
  return { accountKey, balance: report.balance ?? (same && previous ? previous.balance : null), months, warnings: [...report.warnings] };
}
/** Normalize table amounts without losing legitimate duplicate transactions. */
export function normalizeCardTransaction(row: { timeText: string; subject: string; amount: unknown; fee?: unknown; balanceAfter?: unknown; station?: string }): CardBill | null {
  let amount = parseMoney(row.amount);
  if (amount === null || /物联网采集/.test(row.subject) || (/物联网采集/.test(row.station ?? '') && amount === 0)) return null;
  amount = /充值|转账|补助/.test(row.subject) ? Math.abs(amount) : -Math.abs(amount);
  return { timeText: row.timeText, time: learningDate(row.timeText), subject: row.subject, amount,
    fee: parseMoney(row.fee), balanceAfter: parseMoney(row.balanceAfter), station: row.station ?? '' };
}
/** Reader can feed sequentially fetched pages; reject a repeated page instead of claiming success. */
export function collectCardPages(month: string, pages: readonly (readonly CardBill[])[], pageCount: number): CardMonth {
  if (!isCardMonth(month)) throw new Error('月份无效');
  if (!Number.isInteger(pageCount) || pageCount < 1 || pages.length < Math.min(pageCount, cardPageLimit)) throw new Error('月流水未取全');
  const fingerprints = new Set<string>(), bills: CardBill[] = [];
  for (const page of pages.slice(0, cardPageLimit)) {
    const fingerprint = JSON.stringify(page);
    if (fingerprints.has(fingerprint)) throw new Error('流水翻页未推进，请在网页核对');
    fingerprints.add(fingerprint); bills.push(...page);
  }
  return { month, bills, truncated: pageCount > cardPageLimit };
}
export function cardMonthTotals(month: CardMonth): { income: number; expense: number; net: number } {
  let incomeCents = 0, expenseCents = 0;
  for (const bill of month.bills) {
    const cents = Math.round(bill.amount * 100);
    if (cents >= 0) incomeCents += cents; else expenseCents -= cents;
  }
  return { income: incomeCents / 100, expense: expenseCents / 100, net: (incomeCents - expenseCents) / 100 };
}
