'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ChevronDown, Home, Plus, Shield, SlidersHorizontal } from 'lucide-react';
import { switchActorAction } from '@/modules/config/actions';
import type { Person } from '@/modules/config/types';

type AppShellProps = {
  actor: Person;
  appUsers: Person[];
  allowActorSwitch?: boolean;
  headerTitle?: string;
  headerHero?: React.ReactNode;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
};

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Home',
  '/add': 'Inbox',
  '/config': 'Configuration',
  '/admin': 'Admin & Logs',
};

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/config', label: 'Config', icon: 'config' },
  { href: '/add', label: 'Add', icon: 'add' },
  { href: '/admin', label: 'Admin', icon: 'admin' },
] as const;

export function AppShell({
  actor,
  appUsers,
  allowActorSwitch = false,
  headerTitle,
  headerHero,
  headerRight,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [switchError, setSwitchError] = useState<string | null>(null);

  const resolvedTitle = headerTitle ?? ROUTE_TITLES[pathname] ?? 'Splitt';
  const initial = (actor.name?.trim()[0] ?? 'U').toUpperCase();

  function handleActorChange(nextPersonId: string) {
    if (nextPersonId === actor.id) return;
    setSwitchError(null);
    startTransition(async () => {
      const result = await switchActorAction(nextPersonId);
      if (!result.ok) {
        setSwitchError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="min-h-dvh bg-[#0b0c0f] text-[var(--ink)] flex flex-col">
      {/* Obsidian architectural header */}
      <header className="relative overflow-hidden bg-[#0b0c0f] text-white pt-4 pb-10 sm:pt-5 sm:pb-11">
        {/* Monochrome geometric slabs matching IMG_5610 */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 280"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-50"
        >
          <defs>
            <radialGradient id="obsidianGlow" cx="50%" cy="15%" r="75%">
              <stop offset="0%" stopColor="#262934" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#0b0c0f" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="slabGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.065" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          <rect width="800" height="280" fill="url(#obsidianGlow)" />
          <polygon points="-20,160 155,70 155,280 -20,280" fill="url(#slabGrad)" />
          <polygon points="645,45 830,130 830,280 645,280" fill="url(#slabGrad)" />
          <path
            d="M0 128 L160 54 L160 280"
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="1"
          />
          <path
            d="M800 112 L640 42 L640 280"
            fill="none"
            stroke="rgba(255,255,255,0.05)"
            strokeWidth="1"
          />
        </svg>

        <div className="relative z-10 mx-auto max-w-[780px] px-4 sm:px-6">
          {/* Top navigation bar */}
          <div className="flex items-center justify-between gap-3">
            {/* Left: Avatar + Actor switcher */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/12 text-[14px] font-semibold text-white ring-1 ring-white/15"
              >
                {initial}
              </div>

              {allowActorSwitch && appUsers.length > 0 ? (
                <div className="relative flex items-center">
                  <select
                    aria-label="Active user"
                    value={actor.id}
                    disabled={isPending}
                    onChange={(e) => handleActorChange(e.target.value)}
                    className="appearance-none bg-transparent pr-6 py-1 font-medium text-white cursor-pointer focus:outline-none disabled:opacity-60"
                  >
                    {appUsers.map((user) => (
                      <option key={user.id} value={user.id} className="bg-[#0b0c0f] text-white">
                        {user.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    aria-hidden="true"
                    className="pointer-events-none absolute right-0.5 h-3.5 w-3.5 text-white/60"
                  />
                </div>
              ) : (
                <span className="truncate text-[15px] font-medium text-white">{actor.name}</span>
              )}
            </div>

            {/* Center: Desktop pill navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1 rounded-full bg-white/8 p-1 ring-1 ring-white/10 backdrop-blur-sm"
            >
              {NAV_ITEMS.map((item) => {
                const active = pathname === item.href;
                if (item.icon === 'add') {
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-label="Add Entry"
                      aria-current={active ? 'page' : undefined}
                      className={`mx-1 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-white text-[#0b0c0f] scale-105 shadow-sm'
                          : 'bg-white text-[#0b0c0f] hover:scale-105 opacity-95 hover:opacity-100'
                      }`}
                    >
                      <Plus className="h-4 w-4 stroke-[2.2]" />
                    </Link>
                  );
                }
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={`rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors duration-150 ${
                      active
                        ? 'bg-white text-[#0d0f14]'
                        : 'text-white/75 hover:text-white hover:bg-white/8'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            {/* Right slot: search / action or brand mark */}
            <div className="flex items-center gap-2 shrink-0">
              {headerRight ?? (
                <span className="rounded-full bg-white/8 px-3 py-1 text-[12px] font-medium tracking-wide text-white/75 ring-1 ring-white/10">
                  Splitt
                </span>
              )}
            </div>
          </div>

          {switchError ? (
            <p role="alert" className="mt-2 text-[13px] text-rose-300">
              {switchError}
            </p>
          ) : null}

          {/* Header Hero or Page Title */}
          <div className="mt-6 sm:mt-7">
            {headerHero ? (
              headerHero
            ) : (
              <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.018em] text-white">
                {resolvedTitle}
              </h1>
            )}
          </div>
        </div>
      </header>

      {/* Lifted curved white sheet */}
      <main className="relative -mt-5 flex-1 rounded-t-[28px] bg-white shadow-[0_-10px_34px_rgba(11,12,15,0.18)]">
        <div className="pt-3 pb-1 flex justify-center" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#e2e5ea]" />
        </div>
        <div className="mx-auto max-w-[780px] px-4 pt-3 pb-32 sm:px-6 sm:pb-14">{children}</div>
      </main>

      {/* Mobile floating obsidian pill dock */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-4 left-1/2 z-30 -translate-x-1/2 flex items-center gap-1 rounded-full bg-[#0b0c0f]/95 px-2.5 py-1.5 text-white shadow-[0_14px_34px_rgba(11,12,15,0.28)] ring-1 ring-white/12 backdrop-blur-md"
      >
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          if (item.icon === 'add') {
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-label="Add Entry"
                aria-current={active ? 'page' : undefined}
                className={`mx-1 flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#0b0c0f] shadow-md transition-transform duration-150 active:scale-95 ${
                  active ? 'ring-2 ring-white/40 scale-105' : ''
                }`}
              >
                <Plus className="h-5 w-5 stroke-[2.2]" />
              </Link>
            );
          }

          const Icon =
            item.icon === 'home' ? Home : item.icon === 'config' ? SlidersHorizontal : Shield;

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-semibold transition-all duration-150 active:scale-95 ${
                active ? 'bg-white/16 text-white' : 'text-white/70 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
