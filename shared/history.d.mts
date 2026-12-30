import type { Offer } from "./offers.mjs";

export interface HistoryEntry extends Offer {
  firstSeenAt: string;
}
export declare function mergeHistory(
  history: HistoryEntry[],
  offers: Offer[],
  seenAt: string,
): HistoryEntry[];
export declare function parseBrlPrice(label: string | null): number | null;
export declare function totalSavedBrl(entries: Offer[]): {
  total: number;
  priced: number;
  totalEntries: number;
};
export declare function searchHistory(
  entries: HistoryEntry[],
  query: string,
): HistoryEntry[];
