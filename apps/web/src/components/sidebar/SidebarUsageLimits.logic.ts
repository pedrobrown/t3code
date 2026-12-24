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

/** The model family of a window: its label prefix, or for Antigravity the id prefix (`3p-5h`, `gemini-weekly`). */
export function windowFamily(window: {
  readonly id: string;
  readonly label: string;
}): string | null {
  const fromLabel = familyOf(window.label);
  if (fromLabel) return fromLabel;
  const prefix = window.id.match(/^(.+)-[^-]+$/)?.[1]?.toLowerCase();
  // oxlint-disable-next-line t3code/no-untranslated-copy -- stands in for the provider-reported group name
  if (prefix === "3p") return "Claude and GPT models";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- stands in for the provider-reported group name
  if (prefix === "gemini") return "Gemini Models";
  return null;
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

export type ExpiryTone = "error" | "warning" | "ok" | "unknown";

/** How close a credit is to lapsing: a day or less, three days or less, later, or no date known. */
export function expiryTone(at: number | undefined, now: number): ExpiryTone {
  if (at === undefined) return "unknown";
  if (at - now <= DAY) return "error";
  if (at - now <= SOON) return "warning";
  return "ok";
}

/** One entry per banked credit, soonest first; a credit with no known expiry sorts last. */
export function creditExpiries(
  credits: ReadonlyArray<BankedCredits | undefined>,
  now: number,
): ReadonlyArray<number | undefined> {
  const parse = (date: string | undefined) => {
    const at = date ? Date.parse(date) : Number.NaN;
    return at > now ? at : undefined;
  };
  const list: Array<number | undefined> = [];
  for (const entry of credits) {
    if (!entry || entry.availableCount === 0) continue;
    if (entry.options) {
      for (const option of entry.options) {
        for (let copy = 0; copy < option.availableCount; copy += 1) {
          list.push(parse(option.expiresAt));
        }
      }
    } else {
      for (let copy = 0; copy < entry.availableCount; copy += 1) {
        list.push(copy === 0 ? parse(entry.nextExpiresAt) : undefined);
      }
    }
  }
  return list.sort((a, b) => (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY));
}
