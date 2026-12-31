"use client";

import { Bell, Bookmark, LayoutDashboard, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { T } from "@/components/i18n/t";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { authClient } from "@/lib/auth/client";
import { useT } from "@/lib/i18n/store";
import { hasPermission, isRole, roleLabels } from "@/lib/auth/roles";

/**
 * Account control in the header. It reads the session in the browser, so public pages keep their
 * prerendered static shell. What it shows is a convenience only; the server enforces access.
 */
export function UserMenu() {
  const { t } = useT();
  const { data, isPending } = authClient.useSession();

  if (isPending) {
    return <span aria-hidden className="size-9 animate-pulse rounded-full bg-muted" />;
  }

  if (!data?.user) {
    return (
      <Button size="sm" asChild>
        <Link href="/sign-in" aria-label={t("Sign in")}>
          {/* Some languages need more room than the smallest phones have. */}
          <UserRound className="min-[420px]:hidden" aria-hidden />
          <span className="hidden min-[420px]:inline">
            <T>Sign in</T>
          </span>
        </Link>
      </Button>
    );
  }

  return <SignedInMenu user={data.user} />;
}

/** Rendered in the browser only, once the session is known, so it may read the current page. */
function SignedInMenu({
  user,
}: {
  user: { id: string; name: string; email: string; role?: string | null };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useT();
  const [unread, setUnread] = useState(0);

  // Asked again on every page change, so the dot goes away after the messages are read.
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/me/notifications", { signal: abort.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { unread: 0 }))
      .then((body: { unread: number }) => setUnread(body.unread))
      .catch(() => {});
    return () => abort.abort();
  }, [user.id, pathname]);

  const role = isRole(user.role) ? user.role : "USER";
  const initial = (user.name || user.email).trim().charAt(0).toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={unread > 0 ? `${t("Account menu")} (${unread} new)` : t("Account menu")}
          className="relative grid size-9 place-items-center rounded-full bg-gradient-to-br from-primary to-pink font-display text-sm font-extrabold text-[oklch(0.99_0_0)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60"
        >
          {initial}
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 size-3 rounded-full border-2 border-background bg-lime"
            />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block truncate font-semibold">{user.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          <span className="mt-1.5 inline-block rounded-full bg-lime px-2 py-0.5 font-mono text-[0.65rem] font-medium text-lime-foreground">
            {roleLabels[role].toLowerCase()}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserRound aria-hidden /> <T>Profile</T>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/bookmarks">
            <Bookmark aria-hidden /> <T>Your library</T>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications">
            <Bell aria-hidden /> <T>Notifications</T>
            {unread > 0 && (
              <span className="ml-auto rounded-full bg-lime px-2 font-mono text-xs font-medium text-lime-foreground">
                {unread} new
              </span>
            )}
          </Link>
        </DropdownMenuItem>
        {hasPermission(role, "studio:access") && (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <LayoutDashboard aria-hidden /> AI Studio
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={async () => {
            await authClient.signOut();
            router.push("/");
            router.refresh();
          }}
        >
          <LogOut aria-hidden /> <T>Sign out</T>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
