"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  type LucideIcon,
} from "lucide-react";

type Group = {
  title?: string;
  links: {
    name: string;
    href: string;
    icon: LucideIcon;
  }[];
};

const preference = "motormate.sidebar.compact";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(preference, notify);

  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(preference, notify);
  };
}

let temporary: boolean | undefined;

function readPreference() {
  if (temporary !== undefined) return temporary;

  try {
    return localStorage.getItem(preference) === "true";
  } catch {
    return false;
  }
}

export default function PortalShell({
  groups,
  controls,
  children,
  portal,
}: {
  groups: Group[];
  controls: ReactNode;
  children: ReactNode;
  portal: string;
}) {
  const pathname = usePathname();
  const drawer = useRef<HTMLDialogElement>(null);

  const compact = useSyncExternalStore(
    subscribe,
    readPreference,
    () => false
  );

  const home = groups[0].links[0].href;

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 64rem)");
    const close = () => drawer.current?.close();

    desktop.addEventListener("change", close);

    return () => desktop.removeEventListener("change", close);
  }, []);

  useEffect(() => {
    drawer.current?.close();
  }, [pathname]);

  function toggle() {
    try {
      localStorage.setItem(preference, String(!compact));
      temporary = undefined;
    } catch {
      temporary = !compact;
    }

    window.dispatchEvent(new Event(preference));
  }

  function navigation(small: boolean) {
    return (
      <nav
        aria-label={portal}
        className={
          small
            ? "space-y-3 px-2 pb-6"
            : "space-y-3 px-3 pb-6"
        }
      >
        {groups.map(({ title, links }) => (
          <div
            key={links[0].href}
            className="space-y-1 border-t border-white/15 pt-3 first:border-0"
          >
            {title && !small && (
              <h2 className="mb-2 px-3 text-xs font-medium text-slate-300">
                {title}
              </h2>
            )}

            {links.map(({ name, href, icon: Icon }) => {
              const active =
                pathname === href ||
                (href !== home &&
                  pathname.startsWith(href + "/"));

              return (
                <Link
                  key={href}
                  href={href}
                  title={small ? name : undefined}
                  aria-current={active ? "page" : undefined}
                  onClick={() => drawer.current?.close()}
                  className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium ${
                    active
                      ? "bg-white text-[#001F3F]"
                      : "text-slate-100 hover:bg-white/10"
                  }`}
                >
                  <Icon size={20} aria-hidden="true" />

                  <span
                    className={small ? "sr-only" : undefined}
                  >
                    {name}
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    );
  }

  const brand = (
    <Link
      href={home}
      aria-label="MotorMate dashboard"
      onClick={() => drawer.current?.close()}
    >
      <Image
        src="/MotorMate_Logo.png"
        alt=""
        width={44}
        height={44}
        className="rounded-lg bg-white"
      />
    </Link>
  );

  const label = compact
    ? "Expand navigation"
    : "Collapse navigation";

  return (
    <div className="portal flex min-h-dvh bg-[#F5F7FA] text-[#172B40]">
      <aside
        className={`sticky top-0 hidden h-dvh shrink-0 overflow-y-auto [scrollbar-width:thin] bg-[#001F3F] text-white lg:block ${
          compact ? "w-[72px]" : "w-60"
        }`}
      >
        <div
          className={`flex items-center gap-2 p-3 ${
            compact ? "flex-col" : "justify-between"
          }`}
        >
          {brand}

          {!compact && (
            <span className="mr-auto font-semibold">
              MotorMate
            </span>
          )}

          <button
            type="button"
            aria-label={label}
            title={label}
            aria-expanded={!compact}
            onClick={toggle}
            className="grid size-11 place-items-center rounded-lg hover:bg-white/10"
          >
            {compact ? (
              <PanelLeftOpen />
            ) : (
              <PanelLeftClose />
            )}
          </button>
        </div>

        {navigation(compact)}
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-end gap-2 bg-[#001F3F] px-3 sm:px-6">
          <button
            type="button"
            aria-label="Open navigation"
            aria-haspopup="dialog"
            onClick={() => drawer.current?.showModal()}
            className="grid size-11 place-items-center text-white lg:hidden"
          >
            <Menu />
          </button>

          <span className="mr-auto font-semibold text-white lg:hidden">
            MotorMate
          </span>

          {controls}
        </header>

        <dialog
          ref={drawer}
          aria-label={portal}
          className="portal-drawer bg-[#001F3F] text-white backdrop:bg-slate-950/50"
        >
          <div className="flex items-center justify-between px-4 py-3">
            {brand}

            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => drawer.current?.close()}
              className="grid size-11 place-items-center"
            >
              <X />
            </button>
          </div>

          {navigation(false)}
        </dialog>

        <main className="min-w-0 [overflow-wrap:anywhere]">
          {children}
        </main>
      </div>
    </div>
  );
}
