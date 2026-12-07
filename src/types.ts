/** 單一額度視窗（例如 5 小時或 7 天）的用量 */
export interface UsageWindow {
  /** 已使用百分比，0~100 */
  readonly usedPercent: number;
  /** 重置時間（ISO 字串）；未知或視窗尚未開始時為 null */
  readonly resetsAt: string | null;
}

/** 供應商查詢結果：以 status 區分成功與失敗 */
export type ProviderUsage =
  | {
      readonly status: 'ok';
      readonly fiveHour: UsageWindow | null;
      readonly sevenDay: UsageWindow | null;
      /** 額外說明，例如 Antigravity 選用的群組或資料來源 */
      readonly note?: string;
    }
  | {
      readonly status: 'error';
      /** 給使用者看的簡短錯誤訊息 */
      readonly message: string;
    };

/** 供應商定義 */
export interface Provider {
  readonly id: 'claude' | 'codex' | 'antigravity';
  readonly label: string;
  readonly emoji: string;
  fetchUsage(): Promise<ProviderUsage>;
}
