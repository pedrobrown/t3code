import { useAtomValue } from "@effect/atom-react";
import {
  type LimitPoolWindow,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { ProviderDriverKind } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { ANTIGRAVITY_ICON_DATA_URL } from "../Icons";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { barColor } from "../usage/UsageLimits";

const STORAGE_KEY = "t3code:sidebar-usage-limits";
const Selection = Schema.Array(Schema.String);
const NONE: ReadonlyArray<string> = [];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact time until reset: "4d 8h", "4h 54m" or "28m". */
function shortDuration(ms: number): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

interface Group {
  readonly id: string;
  readonly driver: ProviderDriverKind;
  readonly provider: string;
  /** Tells apart quotas of one harness, such as Antigravity's Gemini and Claude/GPT pools. */
  readonly tag: string | null;
  readonly color: string;
  /** Set when another harness's color marks these windows, such as Claude models run through Antigravity. */
  readonly tinted: boolean;
  /** Windows from the shortest to the longest: the 5-hour session, then weekly or monthly. */
  readonly windows: readonly LimitPoolWindow[];
}

/** Antigravity runs Anthropic's models too, so that pool wears Claude's color. */
function tintedAs(driver: ProviderDriverKind, family: string): ProviderDriverKind {
  return driver === "antigravity" && family.startsWith("Claude")
    ? ProviderDriverKind.make("claudeAgent")
    : driver;
}

const KIND_ORDER = { session: 0, weekly: 1, monthly: 2, other: 3 } as const;

function familyOf(label: string): string | null {
  const [family, rest] = label.split(" · ");
  return rest && family ? family : null;
}

function toTone(left: number): string {
  if (left <= 10) return "text-error-foreground";
  if (left <= 20) return "text-warning-foreground";
  return "text-foreground";
}

/** Dense usage limits for the harnesses the user picked: an icon, then a 5-hour and a weekly line. */
export function SidebarUsageLimits() {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [selected, setSelected] = useLocalStorage(STORAGE_KEY, NONE, Selection);

  const groups: Group[] = collectLimitPools(collectLimitAccounts(presentations), now).flatMap(
    (pool) => {
      const byFamily = new Map<string, LimitPoolWindow[]>();
      for (const window of displayLimitWindows(pool)) {
        const family = familyOf(window.label) ?? "";
        byFamily.set(family, [...(byFamily.get(family) ?? []), window]);
      }
      return [...byFamily].map(([family, windows]) => ({
        id: family ? `${pool.driver}:${family}` : pool.driver,
        driver: pool.driver,
        provider: providerClients.get(pool.driver)?.label ?? String(pool.driver),
        tag: family ? family.replace(/ models?$/i, "") : null,
        color: barColor(tintedAs(pool.driver, family)),
        tinted: tintedAs(pool.driver, family) !== pool.driver,
        windows: [...windows].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]).slice(0, 2),
      }));
    },
  );
  if (groups.length === 0) return null;

  // Older versions stored one key per window ("driver:kind:id"), which still selects its group.
  const isSelected = (group: Group) =>
    selected.includes(group.id) ||
    group.windows.some((window) =>
      selected.includes(`${group.driver}:${window.kind}:${window.id}`),
    );
  const shown = groups.filter(isSelected);
  const toggle = (group: Group, checked: boolean) =>
    setSelected((current) => {
      const legacy = new Set(
        group.windows.map((window) => `${group.driver}:${window.kind}:${window.id}`),
      );
      const rest = current.filter((key) => key !== group.id && !legacy.has(key));
      return checked ? [...rest, group.id] : rest;
    });

  return (
    <div className="flex flex-col text-xs">
      <div className="flex items-center justify-between px-2 text-muted-foreground">
        <span>{gt`Usage limits`}</span>
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Choose limits`} />}
          >
            <SlidersHorizontalIcon />
          </MenuTrigger>
          <MenuPopup side="top" align="end">
            {groups.map((group) => (
              <MenuCheckboxItem
                key={group.id}
                checked={isSelected(group)}
                onCheckedChange={(checked) => toggle(group, checked)}
              >
                {group.tag ? `${group.provider} · ${group.tag}` : group.provider}
              </MenuCheckboxItem>
            ))}
          </MenuPopup>
        </Menu>
      </div>
      {shown.map((group) => {
        return (
          <Link
            key={group.id}
            to="/usage"
            title={[
              group.tag ? `${group.provider} · ${group.tag}` : group.provider,
              ...group.windows.map((window) => `${window.label}: ${window.remainingPercent}%`),
            ].join("\n")}
            className="flex gap-1 rounded-sm border-t px-2 py-1 hover:bg-muted/50"
          >
            <span
              className="flex shrink-0 flex-col items-center"
              style={{ width: "1.5rem" }}
              aria-hidden
            >
              {group.tinted ? (
                <span
                  className="size-4"
                  style={{
                    backgroundColor: group.color,
                    maskImage: `url(${ANTIGRAVITY_ICON_DATA_URL})`,
                    maskSize: "contain",
                    maskRepeat: "no-repeat",
                    maskPosition: "center",
                  }}
                />
              ) : (
                <ProviderInstanceIcon
                  driverKind={group.driver}
                  displayName={group.provider}
                  indicatorBackground="var(--background)"
                  className="size-4"
                  iconClassName="size-3.5"
                />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              {group.windows.map((window) => {
                const next = window.resets
                  .map((reset) => reset.at)
                  .filter((at) => at > now)
                  .sort((a, b) => a - b)[0];
                const label =
                  window.kind === "session" ? "5h" : window.kind === "weekly" ? gt`wk` : gt`mo`;
                return (
                  <span
                    key={`${window.kind}:${window.id}`}
                    className="grid items-center gap-1.5 tabular-nums"
                    style={{ gridTemplateColumns: "1.25rem minmax(0,1fr) 2rem 2.75rem" }}
                  >
                    <span className="text-muted-foreground">{label}</span>
                    <span className="relative h-[3px] rounded-full bg-muted">
                      <span
                        className="absolute inset-y-0 left-0 rounded-full"
                        style={{
                          width: `${window.remainingPercent}%`,
                          backgroundColor: group.color,
                        }}
                      />
                      {window.paceRemainingPercent !== null ? (
                        <span
                          aria-hidden
                          className="absolute -top-0.5 h-[7px] w-px bg-foreground"
                          style={{ left: `${window.paceRemainingPercent}%` }}
                        />
                      ) : null}
                    </span>
                    <span className={cn("text-end font-medium", toTone(window.remainingPercent))}>
                      {window.remainingPercent}%
                    </span>
                    <span className="text-end text-muted-foreground">
                      {next === undefined ? "" : shortDuration(next - now)}
                    </span>
                  </span>
                );
              })}
            </span>
          </Link>
        );
      })}
    </div>
  );
}
