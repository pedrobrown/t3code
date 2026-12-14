import { useAtomValue } from "@effect/atom-react";
import { ProviderDriverKind } from "@t3tools/contracts";
import {
  type LimitAccount,
  type LimitPoolWindow,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { formatDuration, resetCreditChoices } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { SlidersHorizontalIcon, TicketIcon } from "lucide-react";
import { Fragment, type ReactNode, useId } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../ui/preview-card";
import { barColor } from "../usage/UsageLimits";
import {
  type ExpiryTone,
  bankedResets,
  creditExpiries,
  expiryTone,
  familyOf,
  windowFamily,
  nextReset,
  shortDuration,
  toneClass,
} from "./SidebarUsageLimits.logic";

const STORAGE_KEY = "t3code:sidebar-usage-limits";
const VIEW_STORAGE_KEY = "t3code:sidebar-usage-limits-view";
const TIMES_STORAGE_KEY = "t3code:sidebar-usage-limits-times";
const Selection = Schema.Array(Schema.String);
const NONE: ReadonlyArray<string> = [];
const View = Schema.Literals(["rows", "rings"]);
const RESET_STYLE_KEY = "t3code:sidebar-usage-limits-reset-style";
const ResetStyle = Schema.Literals(["cartridge", "discs", "bars"]);
type ResetStyle = typeof ResetStyle.Type;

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
  readonly accounts: readonly LimitAccount[];
}

/** Antigravity runs Anthropic's models too, so that pool wears Claude's color. */
function tintedAs(driver: ProviderDriverKind, family: string): ProviderDriverKind {
  return driver === "antigravity" && family.startsWith("Claude")
    ? ProviderDriverKind.make("claudeAgent")
    : driver;
}

const KIND_ORDER = { session: 0, weekly: 1, monthly: 2, other: 3 } as const;

function groupName(group: Group) {
  return group.tag ? `${group.provider} · ${group.tag}` : group.provider;
}

function iconFilter(group: Group): string {
  const halo = "drop-shadow(0 0 1.5px rgb(0 0 0 / 0.75))";
  return group.tinted ? `hue-rotate(160deg) saturate(0.9) ${halo}` : halo;
}

function useWindowLabel() {
  const gt = useGT();
  return (window: LimitPoolWindow) =>
    window.kind === "session"
      ? gt({ context: "abbreviation of the 5-hour usage limit" })`5h`
      : window.kind === "weekly"
        ? gt({ context: "abbreviation of the weekly usage limit" })`wk`
        : gt({ context: "abbreviation of the monthly usage limit" })`mo`;
}

function bankedOf(group: Group, now: number) {
  const credits = group.accounts.map((account) => account.limits.resetCredits);
  return {
    ...bankedResets(credits, now),
    expiries: creditExpiries(credits, now).map((at) => expiryTone(at, now)),
  };
}

const TONE_FILL: Record<ExpiryTone, string> = {
  error: "fill-error-foreground",
  warning: "fill-warning-foreground",
  ok: "fill-success-foreground",
  unknown: "fill-muted-foreground",
};
const TONE_STROKE: Record<ExpiryTone, string> = {
  error: "stroke-error-foreground",
  warning: "stroke-warning-foreground",
  ok: "stroke-success-foreground",
  unknown: "stroke-muted-foreground",
};
const TONE_TEXT: Record<ExpiryTone, string> = {
  error: "text-error-foreground",
  warning: "text-warning-foreground",
  ok: "text-success-foreground",
  unknown: "text-foreground",
};

function BankedBadge({ group, now }: { readonly group: Group; readonly now: number }) {
  const banked = bankedOf(group, now);
  if (banked.count === 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex items-center gap-0.5 text-3xs leading-none font-medium tabular-nums",
        banked.expiresSoon ? "text-warning-foreground" : "text-muted-foreground",
      )}
    >
      <TicketIcon className="size-3" />
      {banked.count}
    </span>
  );
}

/** What the hover card shows: plan, each window with its reset, and banked reset credits. */
function GroupDetails({ group, now }: { readonly group: Group; readonly now: number }) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const plans = [...new Set(group.accounts.flatMap((account) => account.plan ?? []))];
  const credits = group.accounts.flatMap((account) =>
    account.redeem && account.limits.resetCredits && account.limits.resetCredits.availableCount > 0
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m).map(
          (choice) => `${account.displayName ?? account.email ?? ""} ${choice.summary}`.trim(),
        )
      : [],
  );
  return (
    <div className="flex w-56 flex-col gap-2 p-3 text-xs">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-foreground">{groupName(group)}</span>
        {plans.length > 0 ? (
          <span className="truncate text-muted-foreground">{plans.join(", ")}</span>
        ) : null}
      </div>
      {group.windows.map((window) => {
        const next = nextReset(window, now);
        const resetsAt = next?.member.window.resetsAt;
        return (
          <div key={`${window.kind}:${window.id}`} className="flex flex-col gap-1">
            <div className="flex justify-between gap-2">
              <span className="truncate text-muted-foreground">{window.label}</span>
              <span className={cn("font-medium tabular-nums", toneClass(window.remainingPercent))}>
                {gt`${{ left: window.remainingPercent }}% left`}
              </span>
            </div>
            <span className="relative h-[3px] rounded-full bg-muted">
              <span
                className="absolute inset-y-0 left-0 rounded-full"
                style={{ width: `${window.remainingPercent}%`, backgroundColor: group.color }}
              />
              {window.paceRemainingPercent !== null ? (
                <span
                  aria-hidden
                  className="absolute -top-0.5 h-[7px] w-px bg-foreground"
                  style={{ left: `${window.paceRemainingPercent}%` }}
                />
              ) : null}
            </span>
            {next && resetsAt ? (
              <span className="text-muted-foreground">
                {gt`Resets in ${{ duration: formatDuration(next.at - now, m) }} · ${{ time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m) }}`}
              </span>
            ) : null}
          </div>
        );
      })}
      {credits.map((summary) => (
        <span key={summary} className="flex items-center gap-1 text-muted-foreground">
          <TicketIcon className="size-3 shrink-0" aria-hidden />
          {summary}
        </span>
      ))}
      <Button size="xs" variant="outline" render={<Link to="/usage" />}>
        {gt`Open usage`}
      </Button>
    </div>
  );
}

function GroupLink({
  group,
  now,
  className,
  style,
  children,
}: {
  readonly group: Group;
  readonly now: number;
  readonly className: string;
  readonly style?: React.CSSProperties;
  readonly children: ReactNode;
}) {
  const label = [
    groupName(group),
    ...group.windows.map((window) => `${window.label}: ${window.remainingPercent}%`),
  ].join(", ");
  return (
    <PreviewCard>
      <PreviewCardTrigger
        render={<Link to="/usage" aria-label={label} className={className} style={style} />}
      >
        {children}
      </PreviewCardTrigger>
      <PreviewCardPopup side="right" align="end" sideOffset={12}>
        <GroupDetails group={group} now={now} />
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function GroupIcon({ group }: { readonly group: Group }) {
  return (
    <span className="inline-flex" style={{ filter: iconFilter(group) }} aria-hidden>
      <ProviderInstanceIcon
        driverKind={group.driver}
        displayName={group.provider}
        indicatorBackground="var(--background)"
        className="size-4"
        iconClassName="size-3.5"
      />
    </span>
  );
}

function UsageRows({
  group,
  now,
  showTimes,
}: {
  readonly group: Group;
  readonly now: number;
  readonly showTimes: boolean;
}) {
  const windowLabel = useWindowLabel();
  return (
    <GroupLink
      group={group}
      now={now}
      className="flex gap-1 rounded-sm border-t px-2 py-1 hover:bg-muted/50"
    >
      <span
        className="flex shrink-0 flex-col items-center justify-center gap-0.5"
        style={{ width: "1.5rem" }}
      >
        <GroupIcon group={group} />
        <BankedBadge group={group} now={now} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {group.windows.map((window) => {
          const next = nextReset(window, now);
          return (
            <span
              key={`${window.kind}:${window.id}`}
              className="grid items-center gap-1.5 tabular-nums"
              style={{
                gridTemplateColumns: showTimes
                  ? "1.25rem minmax(0,1fr) 2rem 2.75rem"
                  : "1.25rem minmax(0,1fr) 2rem",
              }}
            >
              <span className="text-muted-foreground">{windowLabel(window)}</span>
              <span className="relative h-[3px] rounded-full bg-muted">
                <span
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{ width: `${window.remainingPercent}%`, backgroundColor: group.color }}
                />
                {window.paceRemainingPercent !== null ? (
                  <span
                    aria-hidden
                    className="absolute -top-0.5 h-[7px] w-px bg-foreground"
                    style={{ left: `${window.paceRemainingPercent}%` }}
                  />
                ) : null}
              </span>
              <span className={cn("text-end font-medium", toneClass(window.remainingPercent))}>
                {window.remainingPercent}%
              </span>
              {showTimes ? (
                <span className="text-end text-muted-foreground">
                  {next ? shortDuration(next.at - now) : ""}
                </span>
              ) : null}
            </span>
          );
        })}
      </span>
    </GroupLink>
  );
}

/** A 296° gauge whose opening at the bottom holds the banked-reset capsules. */
const CARTRIDGE_ARC = "M11.93 38.11A19 19 0 1 1 32.07 38.11";

/** One mark per banked reset, colored by how soon that credit lapses: discs behind the circle. */
function ReservedMarks({ tones }: { readonly tones: readonly ExpiryTone[] }) {
  if (tones.length === 0) return null;
  const shown = tones.slice(0, 3);
  return (
    <>
      {[...shown.entries()].reverse().map(([index, tone]) => (
        <circle
          key={index}
          cx={22 + (index + 1) * 2.6}
          cy="22"
          r="19"
          strokeWidth="1.6"
          style={{ fill: "var(--sidebar)" }}
          className={TONE_STROKE[tone]}
        />
      ))}
      <circle cx="22" cy="22" r="20.5" style={{ fill: "var(--sidebar)" }} />
    </>
  );
}

/** The 5-hour window drains the border and the weekly one drains the disc behind the icon. */
function UsageCircle({
  group,
  now,
  showTimes,
  resetStyle,
}: {
  readonly group: Group;
  readonly now: number;
  readonly showTimes: boolean;
  readonly resetStyle: ResetStyle;
}) {
  const id = useId();
  const banked = bankedOf(group, now);
  // The bars style lives in the time line's separator, so it needs the times.
  const marker = resetStyle === "bars" && !showTimes ? "discs" : resetStyle;
  const [ring, disc] = group.windows;
  if (!ring) return null;
  const level = disc ? 8 + (1 - disc.remainingPercent / 100) * 28 : null;
  return (
    <GroupLink
      group={group}
      now={now}
      className="flex min-w-0 flex-col items-center rounded-sm py-0.5 hover:bg-muted/50"
      style={{ width: "25%" }}
    >
      <span className="relative inline-flex" style={{ width: 44, height: 44 }}>
        <svg width="44" height="44" aria-hidden style={{ overflow: "visible" }}>
          <defs>
            <clipPath id={id}>
              <circle cx="22" cy="22" r="14" />
            </clipPath>
          </defs>
          {marker === "discs" ? <ReservedMarks tones={banked.expiries} /> : null}
          {marker === "cartridge" ? (
            <>
              <path
                d={CARTRIDGE_ARC}
                fill="none"
                strokeWidth="3"
                strokeLinecap="round"
                pathLength={100}
                className="stroke-muted"
              />
              {ring.remainingPercent > 0 ? (
                <path
                  d={CARTRIDGE_ARC}
                  fill="none"
                  strokeWidth="3"
                  stroke={group.color}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={`${ring.remainingPercent} 100`}
                />
              ) : null}
              {banked.expiries.slice(0, 3).map((tone, index, shown) => (
                <rect
                  // oxlint-disable-next-line react/no-array-index-key -- marks are positional and have no ids
                  key={index}
                  x="19.9"
                  y="38.5"
                  width="4.2"
                  height="5"
                  rx="1.2"
                  className={TONE_FILL[tone]}
                  transform={`rotate(${(index - (shown.length - 1) / 2) * 16} 22 22)`}
                />
              ))}
            </>
          ) : (
            <>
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
            </>
          )}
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
        <span className="absolute inset-0 flex items-center justify-center">
          <GroupIcon group={group} />
        </span>
      </span>
      {showTimes ? (
        <span className="mt-0.5 flex items-center gap-px text-3xs leading-3 tracking-tighter whitespace-nowrap tabular-nums">
          {group.windows.map((window, index) => {
            const next = nextReset(window, now);
            return (
              <Fragment key={`${window.kind}:${window.id}`}>
                {index > 0 ? (
                  <span className="flex">
                    {[undefined, ...(marker === "bars" ? banked.expiries.slice(0, 3) : [])].map(
                      (tone, bar) => (
                        <span
                          // oxlint-disable-next-line react/no-array-index-key -- slashes are positional and have no ids
                          key={bar}
                          className={
                            tone ? `${TONE_TEXT[tone]} opacity-70` : "text-muted-foreground"
                          }
                        >
                          /
                        </span>
                      ),
                    )}
                  </span>
                ) : null}
                <span
                  className={
                    window.remainingPercent <= 20
                      ? toneClass(window.remainingPercent)
                      : "text-muted-foreground"
                  }
                >
                  {next ? shortDuration(next.at - now, true) : "–"}
                </span>
              </Fragment>
            );
          })}
        </span>
      ) : null}
    </GroupLink>
  );
}

/** Usage limits for the harnesses the user picked, as dense rows or as circles. */
export function SidebarUsageLimits() {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [selected, setSelected] = useLocalStorage(STORAGE_KEY, NONE, Selection);
  const [view, setView] = useLocalStorage(VIEW_STORAGE_KEY, "rows", View);
  const [resetStyle, setResetStyle] = useLocalStorage(RESET_STYLE_KEY, "cartridge", ResetStyle);
  const [showTimes, setShowTimes] = useLocalStorage(TIMES_STORAGE_KEY, true, Schema.Boolean);

  const groups: Group[] = collectLimitPools(collectLimitAccounts(presentations), now).flatMap(
    (pool) => {
      const byFamily = new Map<string, LimitPoolWindow[]>();
      for (const window of displayLimitWindows(pool)) {
        const family =
          (pool.driver === "antigravity" ? windowFamily(window) : familyOf(window.label)) ?? "";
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
        accounts: [
          ...new Map(
            windows.flatMap((window) =>
              window.members.map(({ account }) => [account.key, account]),
            ),
          ).values(),
        ],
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
            <MenuGroup>
              <MenuGroupLabel>{gt`Reset marker`}</MenuGroupLabel>
              <MenuRadioGroup
                value={resetStyle}
                onValueChange={(value) =>
                  setResetStyle(
                    value === "bars" ? "bars" : value === "discs" ? "discs" : "cartridge",
                  )
                }
              >
                <MenuRadioItem value="cartridge">{gt`Cartridge`}</MenuRadioItem>
                <MenuRadioItem value="discs">{gt`Discs`}</MenuRadioItem>
                <MenuRadioItem value="bars">{gt`Bars`}</MenuRadioItem>
              </MenuRadioGroup>
            </MenuGroup>
            <MenuSeparator />
            <MenuCheckboxItem checked={showTimes} onCheckedChange={setShowTimes}>
              {gt`Reset times`}
            </MenuCheckboxItem>
            <MenuSeparator />
            {groups.map((group) => (
              <MenuCheckboxItem
                key={group.id}
                checked={isSelected(group)}
                onCheckedChange={(checked) => toggle(group, checked)}
              >
                {groupName(group)}
              </MenuCheckboxItem>
            ))}
          </MenuPopup>
        </Menu>
      </div>
      {view === "rings" ? (
        <div className="flex flex-wrap gap-y-1 border-t px-1 pt-1">
          {shown.map((group) => (
            <UsageCircle
              key={group.id}
              group={group}
              now={now}
              showTimes={showTimes}
              resetStyle={resetStyle}
            />
          ))}
        </div>
      ) : (
        shown.map((group) => (
          <UsageRows key={group.id} group={group} now={now} showTimes={showTimes} />
        ))
      )}
    </div>
  );
}
