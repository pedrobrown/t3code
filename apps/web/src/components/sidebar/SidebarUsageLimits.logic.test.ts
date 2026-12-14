import { describe, expect, it } from "vite-plus/test";

import {
  bankedResets,
  creditExpiries,
  expiryTone,
  familyOf,
  windowFamily,
  nextReset,
  shortDuration,
  toneClass,
} from "./SidebarUsageLimits.logic";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("shortDuration", () => {
  it("spells days, hours and minutes", () => {
    expect(shortDuration(4 * DAY + 8 * HOUR + 5 * MINUTE)).toBe("4d 8h");
    expect(shortDuration(4 * HOUR + 54 * MINUTE)).toBe("4h 54m");
    expect(shortDuration(28 * MINUTE)).toBe("28m");
  });

  it("shows one unit when tight: days, then hours, then minutes", () => {
    expect(shortDuration(7 * DAY, true)).toBe("7d");
    expect(shortDuration(4 * DAY + 8 * HOUR, true)).toBe("4d");
    expect(shortDuration(23 * HOUR + 59 * MINUTE, true)).toBe("23h");
    expect(shortDuration(4 * HOUR + 44 * MINUTE, true)).toBe("4h");
    expect(shortDuration(59 * MINUTE, true)).toBe("59m");
  });
});

describe("familyOf", () => {
  it("reads the family before the separator", () => {
    expect(familyOf("Gemini Models · 5-hour")).toBe("Gemini Models");
    expect(familyOf("Weekly")).toBeNull();
  });
});

describe("toneClass", () => {
  it("warns at 20% and errors at 10%", () => {
    expect(toneClass(50)).toBe("text-foreground");
    expect(toneClass(20)).toBe("text-warning-foreground");
    expect(toneClass(10)).toBe("text-error-foreground");
  });
});

describe("nextReset", () => {
  it("picks the soonest reset still ahead", () => {
    const reset = (at: number) => ({ at }) as never;
    const window = { resets: [reset(500), reset(100), reset(300)] } as never;
    expect(nextReset(window, 200)?.at).toBe(300);
    expect(nextReset(window, 600)).toBeUndefined();
  });
});

describe("bankedResets", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  const iso = (ms: number) => new Date(now + ms).toISOString();

  it("counts credits and flags one that lapses within three days", () => {
    const result = bankedResets(
      [
        { availableCount: 1, nextExpiresAt: iso(2 * DAY) },
        { availableCount: 2, nextExpiresAt: iso(9 * DAY) },
        undefined,
      ],
      now,
    );
    expect(result).toMatchObject({ count: 3, expiresSoon: true });
    expect(result.soonest).toBe(now + 2 * DAY);
  });

  it("reads per-kind options and ignores empty ones", () => {
    const result = bankedResets(
      [
        {
          availableCount: 1,
          options: [
            { availableCount: 0, expiresAt: iso(DAY) },
            { availableCount: 1, expiresAt: iso(10 * DAY) },
          ],
        },
      ],
      now,
    );
    expect(result).toMatchObject({ count: 1, expiresSoon: false });
  });

  it("reports nothing when no account has a credit", () => {
    expect(bankedResets([{ availableCount: 0 }], now)).toMatchObject({
      count: 0,
      expiresSoon: false,
    });
  });
});

describe("expiryTone", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  it("grades how soon a credit lapses", () => {
    expect(expiryTone(now + 12 * HOUR, now)).toBe("error");
    expect(expiryTone(now + 2 * DAY, now)).toBe("warning");
    expect(expiryTone(now + 9 * DAY, now)).toBe("ok");
    expect(expiryTone(undefined, now)).toBe("unknown");
  });
});

describe("creditExpiries", () => {
  const now = Date.parse("2026-12-12T12:00:00Z");
  const iso = (ms: number) => new Date(now + ms).toISOString();
  it("lists each credit soonest first, unknown last", () => {
    expect(
      creditExpiries(
        [
          { availableCount: 2, nextExpiresAt: iso(5 * DAY) },
          {
            availableCount: 1,
            options: [{ availableCount: 1, expiresAt: iso(DAY) }],
          },
        ],
        now,
      ),
    ).toEqual([now + DAY, now + 5 * DAY, undefined]);
  });
  it("ignores empty entries", () => {
    expect(creditExpiries([{ availableCount: 0 }, undefined], now)).toEqual([]);
  });
});

describe("windowFamily", () => {
  it("falls back to the id prefix when the label names no family", () => {
    expect(windowFamily({ id: "3p-5h", label: "Session" })).toBe("Claude and GPT models");
    expect(windowFamily({ id: "gemini-weekly", label: "Weekly" })).toBe("Gemini Models");
    expect(windowFamily({ id: "x", label: "Gemini Models · Weekly" })).toBe("Gemini Models");
    expect(windowFamily({ id: "x", label: "Weekly" })).toBeNull();
  });
});
