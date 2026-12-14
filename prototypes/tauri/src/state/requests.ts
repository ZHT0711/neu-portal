import type { AccountRequestKey } from './model.ts';

/** Read/capture-only capabilities shared by account-scoped effects. Implemented once in app/session. */
export interface AccountReads {
  readEpoch(): number;
  readScope(): string;
  liveReady(): boolean;
  beginAccountRequest(key: AccountRequestKey): number;
  isCurrentAccountRequest(epoch: number, scope: string, key: AccountRequestKey, generation: number): boolean;
}
