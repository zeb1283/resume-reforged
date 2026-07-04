"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

export interface DrawerApp {
  slug: string;
  label: string;
}

export interface DrawerGroup {
  slug: string;
  name: string;
  hasBase: boolean;
  apps: DrawerApp[];
}

interface Crumb {
  label: string;
  /** Omitted for the current page — only earlier segments are clickable. */
  href?: string;
}

/** `resume-reforged / <segment> / …`, derived from the current path. */
function crumbSegments(pathname: string): Crumb[] {
  if (pathname === "/") return [{ label: "dashboard" }];
  const parts = pathname.split("/").filter(Boolean);
  if (parts[0] === "groups") {
    const segments = parts.slice(1);
    return segments.map((p, i) => ({
      label: p === "base" ? "base.yaml" : p,
      href:
        i === segments.length - 1
          ? undefined
          : "/" + parts.slice(0, i + 2).join("/"),
    }));
  }
  if (parts[0] === "source") return [{ label: "source.yaml" }];
  return parts.map((p) => ({ label: p }));
}

export function AppShell({
  groups,
  dataDirLabel,
  children,
}: {
  groups: DrawerGroup[];
  dataDirLabel: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const segments = useMemo(() => crumbSegments(pathname), [pathname]);

  // Any link click inside the drawer navigates, so close it. The group-toggle
  // <button>s aren't anchors, so expanding the tree leaves the drawer open.
  function handleDrawerClick(event: React.MouseEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest("a")) setDrawerOpen(false);
  }

  return (
    <div className="bg-background text-foreground relative flex h-dvh flex-col overflow-hidden">
      {/* ============ TOP BAR ============ */}
      <header className="border-border bg-card flex h-13 shrink-0 items-center gap-4 border-b px-4">
        <button
          type="button"
          aria-label="Open navigation"
          onClick={() => setDrawerOpen(true)}
          className="border-forge-border-strong bg-forge-inset hover:bg-forge-hover hover:border-forge-border-hover grid size-[34px] place-content-center gap-[3px] rounded-[7px] border [grid-template-columns:repeat(3,4px)] [grid-template-rows:repeat(3,4px)]"
        >
          {Array.from({ length: 9 }).map((_, i) => (
            <span key={i} className="bg-forge-muted rounded-[1px]" />
          ))}
        </button>
        <nav
          aria-label="Breadcrumb"
          className="text-forge-ghost font-mono text-[11.5px]"
        >
          <Link href="/" className="hover:text-forge-muted">
            resume-reforged
          </Link>
          {segments.map((segment, i) => (
            <span key={i}>
              <span className="text-forge-border-hover"> / </span>
              {segment.href ? (
                <Link href={segment.href} className="text-forge-ghost hover:text-forge-muted">
                  {segment.label}
                </Link>
              ) : (
                <span
                  className={
                    i === segments.length - 1
                      ? "text-forge-muted"
                      : "text-forge-ghost"
                  }
                >
                  {segment.label}
                </span>
              )}
            </span>
          ))}
        </nav>
        <span className="text-forge-disabled ml-auto font-mono text-[10.5px]">
          {dataDirLabel} · local only
        </span>
      </header>

      {children}

      {/* ============ DRAWER ============ */}
      {drawerOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setDrawerOpen(false)}
          className="absolute inset-0 z-50 cursor-default bg-[var(--forge-scrim)]"
        />
      ) : null}
      <aside
        onClick={handleDrawerClick}
        className={cn(
          "border-forge-border-strong bg-card absolute inset-y-0 left-0 z-60 flex w-68 flex-col border-r py-3.5 shadow-[24px_0_64px_rgba(0,0,0,0.45)] transition-transform duration-220 ease-[cubic-bezier(0.32,0.72,0.32,1)]",
          drawerOpen ? "translate-x-0" : "-translate-x-[105%]",
        )}
      >
        <div className="border-border flex items-center gap-2.5 border-b px-[18px] pb-4">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setDrawerOpen(false)}
            className="border-forge-border-strong text-forge-muted hover:bg-forge-hover flex size-[30px] items-center justify-center rounded-md border text-sm"
          >
            ×
          </button>
          <div className="forge-logo-grad text-forge-on-orange flex size-[22px] items-center justify-center rounded-[5px] font-mono text-[9px] font-semibold">
            RR
          </div>
          <div className="text-forge-heading text-[13px] font-semibold">
            Resume Reforged
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <div className="forge-micro text-forge-ghost px-[18px] pt-4 pb-1.5">
            Library
          </div>
          <DrawerLink href="/" active={pathname === "/"}>
            dashboard
          </DrawerLink>
          <DrawerLink href="/source" active={pathname === "/source"}>
            source.yaml
          </DrawerLink>

          <div className="forge-micro text-forge-ghost px-[18px] pt-4 pb-1.5">
            Role groups
          </div>
          {groups.length === 0 ? (
            <p className="text-forge-ghost px-[18px] py-1.5 font-mono text-[11px]">
              none yet
            </p>
          ) : (
            groups.map((group) => (
              <DrawerGroupTree
                key={group.slug}
                group={group}
                pathname={pathname}
              />
            ))
          )}
        </div>

        <div className="border-border mt-auto flex flex-col gap-3 border-t px-[18px] pt-3.5 font-mono text-[12px]">
          <Link
            href="/applications/new"
            className="text-forge-orange-badge hover:brightness-110"
          >
            + new application
          </Link>
          <Link
            href="/settings"
            className="text-forge-faint hover:text-forge-muted"
          >
            settings
          </Link>
        </div>
      </aside>
    </div>
  );
}

function DrawerLink({
  href,
  active,
  indent,
  children,
}: {
  href: string;
  active?: boolean;
  indent?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "block py-1.5 font-mono text-[12px]",
        indent ? "pr-[18px] pl-[34px]" : "px-[18px]",
        active
          ? "text-forge-orange-badge bg-forge-orange-tint"
          : "text-forge-muted hover:bg-forge-popover",
      )}
    >
      {children}
    </Link>
  );
}

function DrawerGroupTree({
  group,
  pathname,
}: {
  group: DrawerGroup;
  pathname: string;
}) {
  const groupPrefix = `/groups/${group.slug}`;
  const onGroup = pathname === groupPrefix || pathname.startsWith(`${groupPrefix}/`);
  const [open, setOpen] = useState(onGroup);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-forge-muted hover:bg-forge-popover flex w-full items-center gap-1.5 px-[18px] py-1.5 text-left font-mono text-[12px]"
      >
        <span className="text-forge-ghost">{open ? "▾" : "▸"}</span>
        {group.slug}
      </button>
      {open ? (
        <>
          {group.hasBase ? (
            <DrawerLink
              href={`${groupPrefix}/base`}
              active={pathname === `${groupPrefix}/base`}
              indent
            >
              base.yaml
            </DrawerLink>
          ) : null}
          {group.apps.map((app) => (
            <DrawerLink
              key={app.slug}
              href={`${groupPrefix}/${app.slug}`}
              active={pathname === `${groupPrefix}/${app.slug}`}
              indent
            >
              {app.slug}
            </DrawerLink>
          ))}
        </>
      ) : null}
    </div>
  );
}
