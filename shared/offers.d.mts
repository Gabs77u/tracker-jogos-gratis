export interface Offer {
  title: string;
  store: "epic_pc" | "epic_mobile" | "steam" | "gog";
  endsAt: string;
  claimUrl: string;
  effort: string;
  note: string | null;
  originalPriceLabel: string | null;
  imageUrl: string | null;
  source?: string;
}
export const STORES: Record<Offer["store"], string>;
export function offerKey(offer: Offer): string;
export function dedupeOffers(offers: Offer[]): Offer[];
export function splitByExpiry(
  offers: Offer[],
  now?: number,
): { active: Offer[]; expired: Offer[] };
export function formatCountdown(endsAt: string, now?: number): string;
export function formatDeadlineBRT(endsAt: string): string;
