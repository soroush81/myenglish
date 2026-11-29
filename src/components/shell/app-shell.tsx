"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Menu, Play, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isActive, NAV_ITEMS } from "./nav-items";
import { ThemeToggle } from "./theme-toggle";

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid size-8 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">EF</span>
      <span>Fluency OS</span>
    </Link>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          onClick={onNavigate}
          aria-current={isActive(pathname, href) ? "page" : undefined}
          className={cn(
            "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
            isActive(pathname, href) && "bg-accent font-medium text-accent-foreground",
          )}
        >
          <Icon className="size-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function AppShell({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const immersive = pathname.startsWith("/session") || pathname.startsWith("/speaking");

  return (
    <div className="flex min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 border-r bg-card/50 p-4 lg:flex">
        <Logo />
        <Button asChild size="lg" className="w-full">
          <Link href="/session">
            <Play className="fill-current" /> Start session
          </Link>
        </Button>
        <NavLinks />
        <div className="mt-auto flex items-center justify-between">
          {footer}
          <ThemeToggle />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur lg:hidden">
          <Logo />
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Dialog.Root open={open} onOpenChange={setOpen}>
              <Dialog.Trigger asChild>
                <Button variant="ghost" size="icon" aria-label="Open menu">
                  <Menu />
                </Button>
              </Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
                <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col gap-6 border-l bg-background p-4 shadow-xl">
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="font-semibold">Menu</Dialog.Title>
                    <Dialog.Close asChild>
                      <Button variant="ghost" size="icon" aria-label="Close menu">
                        <X />
                      </Button>
                    </Dialog.Close>
                  </div>
                  <Dialog.Description className="sr-only">All sections of English Fluency OS</Dialog.Description>
                  <NavLinks onNavigate={() => setOpen(false)} />
                  <div className="mt-auto">{footer}</div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </header>

        <main className={cn("mx-auto w-full flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10", immersive ? "max-w-4xl" : "max-w-6xl", "pb-28 lg:pb-10")}>
          {children}
        </main>

        {/* Mobile bottom bar with a central Start button */}
        <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
          <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
            {NAV_ITEMS.filter((i) => i.mobile).slice(0, 2).map((item) => (
              <BottomLink key={item.href} {...item} active={isActive(pathname, item.href)} />
            ))}
            <Link href="/session" aria-label="Start daily session" className="mx-auto grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg">
              <Play className="size-5 fill-current" />
            </Link>
            {NAV_ITEMS.filter((i) => i.mobile).slice(2, 4).map((item) => (
              <BottomLink key={item.href} {...item} active={isActive(pathname, item.href)} />
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}

function BottomLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Play; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("flex flex-col items-center gap-0.5 text-[11px] text-muted-foreground", active && "text-primary")}
    >
      <Icon className="size-5" />
      {label}
    </Link>
  );
}
