import type { Offer } from "./offers.mjs";

export declare function newOffersToNotify(
  offers: Offer[],
  options?: { seenKeys?: string[]; stores?: string[] | null },
): Offer[];

export declare function expiryRemindersDue(
  offers: Offer[],
  options?: {
    now?: number;
    remindHours?: number;
    notifiedKeys?: string[];
    stores?: string[] | null;
    claimedKeys?: string[];
  },
): Offer[];

export declare function offersToAtom(
  offers: Offer[],
  options: { siteUrl: string; updatedAt: string },
): string;
