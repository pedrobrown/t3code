import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { SlidersHorizontalIcon } from "lucide-react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useNowMinute } from "../../hooks/useNowMinute";
import { environmentPresentations } from "../../state/presentation";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { barColor } from "../usage/UsageLimits";

const STORAGE_KEY = "t3code:sidebar-usage-limits";
const Selection = Schema.Array(Schema.String);
const NONE: ReadonlyArray<string> = [];

/** Bars for the limit windows the user picked, pinned above the sidebar's utility buttons. */
export function SidebarUsageLimits() {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [selected, setSelected] = useLocalStorage(STORAGE_KEY, NONE, Selection);
  const options = collectLimitPools(
    collectLimitAccounts(presentations),
    Date.parse(`${nowMinute}:00Z`),
  ).flatMap((pool) =>
    displayLimitWindows(pool).map((window) => ({
      key: `${pool.driver}:${window.kind}:${window.id}`,
      provider: providerClients.get(pool.driver)?.label ?? String(pool.driver),
      color: barColor(pool.driver),
      window,
    })),
  );
  if (options.length === 0) return null;
  const shown = options.filter((option) => selected.includes(option.key));

  return (
    <div className="flex flex-col gap-1.5 px-2 text-xs">
      <div className="flex items-center justify-between text-muted-foreground">
        <span>{gt`Usage limits`}</span>
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost-muted" aria-label={gt`Choose limits`} />}
          >
            <SlidersHorizontalIcon />
          </MenuTrigger>
          <MenuPopup side="top" align="end">
            {options.map((option) => (
              <MenuCheckboxItem
                key={option.key}
                checked={selected.includes(option.key)}
                onCheckedChange={(checked) =>
                  setSelected((current) =>
                    checked
                      ? [...current, option.key]
                      : current.filter((key) => key !== option.key),
                  )
                }
              >
                {option.provider} · {option.window.label}
              </MenuCheckboxItem>
            ))}
          </MenuPopup>
        </Menu>
      </div>
      {shown.map(({ key, provider, color, window }) => (
        <Link key={key} to="/usage" className="flex flex-col gap-1 rounded-sm hover:bg-muted/50">
          <span className="flex justify-between gap-2">
            <span className="truncate text-muted-foreground">
              {provider} · {window.label}
            </span>
            <span className="shrink-0 font-medium tabular-nums">{window.remainingPercent}%</span>
          </span>
          <span className="relative h-1 rounded-full bg-muted">
            <span
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${window.remainingPercent}%`, backgroundColor: color }}
            />
            {window.paceRemainingPercent !== null ? (
              <span
                aria-hidden
                className="absolute -inset-y-0.5 w-px bg-foreground"
                style={{ left: `${window.paceRemainingPercent}%` }}
              />
            ) : null}
          </span>
        </Link>
      ))}
    </div>
  );
}
