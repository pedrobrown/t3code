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
import { useId } from "react";
import { SlidersHorizontalIcon } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { barColor } from "../usage/UsageLimits";

const STORAGE_KEY = "t3code:sidebar-usage-limits";
const Selection = Schema.Array(Schema.String);
const NONE: ReadonlyArray<string> = [];
const VIEW_STORAGE_KEY = "t3code:sidebar-usage-limits-view";
const View = Schema.Literals(["rows", "rings"]);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact time until reset: "4d 8h", "4h 54m" or "28m"; tight drops the spaces and the minute unit. */
function shortDuration(ms: number, tight = false): string {
  const days = Math.floor(ms / DAY);
  const hours = Math.floor((ms % DAY) / HOUR);
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  if (tight) {
    if (days > 0) return `${days}d${hours}h`;
    if (hours > 0) return `${hours}h${String(minutes).padStart(2, "0")}`;
    return `${minutes}m`;
  }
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

function nextReset(window: LimitPoolWindow, now: number): number | undefined {
  return window.resets
    .map((reset) => reset.at)
    .filter((at) => at > now)
    .sort((a, b) => a - b)[0];
}

function iconFilter(group: Group): string {
  const halo = "drop-shadow(0 0 1.5px rgb(0 0 0 / 0.75))";
  return group.tinted ? `hue-rotate(160deg) saturate(0.9) ${halo}` : halo;
}

/** The 5-hour window drains the border and the weekly one drains the disc behind the icon. */
function UsageCircle({ group, now }: { readonly group: Group; readonly now: number }) {
  const id = useId();
  const [first, second] = group.windows;
  const ring = first;
  const disc = second;
  if (!ring) return null;
  const level = disc ? 8 + (1 - disc.remainingPercent / 100) * 28 : null;
  return (
    <Link
      to="/usage"
      title={[
        group.tag ? `${group.provider} · ${group.tag}` : group.provider,
        ...group.windows.map((window) => `${window.label}: ${window.remainingPercent}%`),
      ].join("\n")}
      className="flex min-w-0 flex-col items-center rounded-sm py-0.5 hover:bg-muted/50"
      style={{ width: "25%" }}
    >
      <span className="relative inline-flex" style={{ width: 44, height: 44 }}>
        <svg width="44" height="44" aria-hidden>
          <defs>
            <clipPath id={id}>
              <circle cx="22" cy="22" r="14" />
            </clipPath>
          </defs>
          <circle cx="22" cy="22" r="19" fill="none" strokeWidth="3" className="stroke-muted" />
          {ring.remainingPercent > 0 ? (
            <circle
              cx="22"
              cy="22"
              r="19"
              fill="none"
              strokeWidth="3"
              stroke={group.color}
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${ring.remainingPercent} 100`}
              transform="rotate(-90 22 22)"
            />
          ) : null}
          {level !== null ? (
            <>
              <circle cx="22" cy="22" r="14" className="fill-muted" opacity={0.5} />
              <rect
                x="8"
                y={level}
                width="28"
                height="28"
                fill={group.color}
                opacity={0.55}
                clipPath={`url(#${id})`}
              />
            </>
          ) : null}
        </svg>
        <span
          className="absolute inset-0 flex items-center justify-center"
          style={{ filter: iconFilter(group) }}
          aria-hidden
        >
          <ProviderInstanceIcon
            driverKind={group.driver}
            displayName={group.provider}
            indicatorBackground="var(--background)"
            className="size-4"
            iconClassName="size-3.5"
          />
        </span>
      </span>
      <span className="mt-0.5 flex flex-col items-center tabular-nums text-3xs leading-3">
        {group.windows.map((window) => {
          const next = nextReset(window, now);
          return (
            <span
              key={`${window.kind}:${window.id}`}
              className={
                window.remainingPercent <= 20
                  ? toTone(window.remainingPercent)
                  : "text-muted-foreground"
              }
            >
              {next === undefined ? "–" : shortDuration(next - now, true)}
            </span>
          );
        })}
      </span>
    </Link>
  );
}

/** Dense usage limits for the harnesses the user picked: an icon, then a 5-hour and a weekly line. */
export function SidebarUsageLimits() {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [selected, setSelected] = useLocalStorage(STORAGE_KEY, NONE, Selection);
  const [view, setView] = useLocalStorage(VIEW_STORAGE_KEY, "rows", View);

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
            <MenuRadioGroup
              value={view}
              onValueChange={(value) => setView(value === "rings" ? "rings" : "rows")}
            >
              <MenuRadioItem value="rows">{gt`Rows`}</MenuRadioItem>
              <MenuRadioItem value="rings">{gt`Circles`}</MenuRadioItem>
            </MenuRadioGroup>
            <MenuSeparator />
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
      {view === "rings" ? (
        <div className="flex flex-wrap gap-y-1 border-t px-1 pt-1">
          {shown.map((group) => (
            <UsageCircle key={group.id} group={group} now={now} />
          ))}
        </div>
      ) : null}
      {(view === "rows" ? shown : []).map((group) => {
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
              className="flex shrink-0 flex-col items-center justify-center"
              style={{ width: "1.5rem" }}
              aria-hidden
            >
              <span
                className="inline-flex"
                style={group.tinted ? { filter: "hue-rotate(160deg) saturate(0.9)" } : undefined}
              >
                <ProviderInstanceIcon
                  driverKind={group.driver}
                  displayName={group.provider}
                  indicatorBackground="var(--background)"
                  className="size-4"
                  iconClassName="size-3.5"
                />
              </span>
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
