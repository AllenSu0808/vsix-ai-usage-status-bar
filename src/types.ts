/** 單一額度視窗（例如 5 小時或 7 天）的用量 */
export interface UsageWindow {
  /** 已使用百分比，0~100 */
  readonly usedPercent: number;
  /** 重置時間（ISO 字串）；未知或視窗尚未開始時為 null */
  readonly resetsAt: string | null;
}

/** 額外的額度明細（例如 Antigravity 未顯示在狀態列的其他群組），只出現在 tooltip */
export interface UsageDetail {
  readonly name: string;
  readonly fiveHour: UsageWindow | null;
  readonly sevenDay: UsageWindow | null;
}

/** 供應商查詢結果：以 status 區分成功與失敗 */
export type ProviderUsage =
  | {
      readonly status: 'ok';
      readonly fiveHour: UsageWindow | null;
      readonly sevenDay: UsageWindow | null;
      /** 額外說明，例如 Antigravity 選用的群組或資料來源 */
      readonly note?: string;
      /** tooltip 中列在主列下方的其他額度明細 */
      readonly details?: readonly UsageDetail[];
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
  /** 狀態列圖示 ID（定義於 package.json 的 contributes.icons），以 $(id) 語法顯示 */
  readonly icon: string;
  /** 狀態列圖示的品牌色（與 scripts/icons/*.svg 的 fill 一致） */
  readonly color: string;
  fetchUsage(): Promise<ProviderUsage>;
}
