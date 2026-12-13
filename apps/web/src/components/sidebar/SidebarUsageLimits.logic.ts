import type { LimitPoolWindow } from "@t3tools/shared/usageLimits";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Time until reset. Tight shows one unit: days from a day on, hours from an hour on, else minutes.
 * The default spells two units: "4d 8h", "4h 54m" or "28m".
 */
export function shortDuration(ms: number, tight = false): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (tight) {
    if (days > 0) return `${days}d`;
    if (hours > 0) return `${hours}h`;
    return `${minutes}m`;
  }
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** The soonest reset of a window that is still ahead, across the accounts pooled into it. */
export function nextReset(window: LimitPoolWindow, now: number) {
  return window.resets.filter((reset) => reset.at > now).sort((a, b) => a.at - b.at)[0];
}

/** The model family a window belongs to ("Gemini Models · Weekly" → "Gemini Models"), if its label names one. */
export function familyOf(label: string): string | null {
  const [family, rest] = label.split(" · ");
  return rest && family ? family : null;
}

export function toneClass(left: number): string {
  if (left <= 10) return "text-error-foreground";
  if (left <= 20) return "text-warning-foreground";
  return "text-foreground";
}

const SOON = 3 * DAY;

interface BankedCredits {
  readonly availableCount: number;
  readonly nextExpiresAt?: string | undefined;
  readonly options?:
    | ReadonlyArray<{ readonly availableCount: number; readonly expiresAt?: string | undefined }>
    | undefined;
}

/** Banked reset credits across accounts: how many, when the first lapses, and whether that is soon. */
export function bankedResets(credits: ReadonlyArray<BankedCredits | undefined>, now: number) {
  let count = 0;
  const expiries: number[] = [];
  for (const entry of credits) {
    if (!entry || entry.availableCount === 0) continue;
    count += entry.availableCount;
    const dates = entry.options
      ? entry.options
          .filter((option) => option.availableCount > 0)
          .map((option) => option.expiresAt)
      : [entry.nextExpiresAt];
    for (const date of dates) {
      const at = date ? Date.parse(date) : Number.NaN;
      if (at > now) expiries.push(at);
    }
  }
  const soonest = expiries.sort((a, b) => a - b)[0];
  return { count, soonest, expiresSoon: soonest !== undefined && soonest - now <= SOON };
}
