"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { markNotificationsRead, markNotificationsReadByIds } from "@/app/actions/player";
import { formatDate, formatTime } from "@/lib/format";

export type BellNotification = {
  id: string;
  title: string;
  body: string;
  created_at: number;
  read_at: number | null;
  tournament_name: string | null;
};

function BellIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d="M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9Z" />
      <path d="M10 18.5a2 2 0 0 0 4 0" />
    </svg>
  );
}

/**
 * Cloche de l'en-tête : compteur des notifications non lues, et panneau où l'on
 * coche celles que l'on veut marquer comme lues (ou tout d'un coup). Les actions
 * serveur ne touchent que les notifications du compte connecté.
 */
export function NotificationBell({ items, unread }: { items: BellNotification[]; unread: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [mounted, setMounted] = useState(false);
  const [pending, startTransition] = useTransition();

  // Le panneau est monté dans `document.body` : l'en-tête est `sticky` avec un
  // `backdrop-blur`, qui ferait de lui le référentiel d'un `fixed` et rognerait
  // la fenêtre.
  useEffect(() => setMounted(true), []);

  const unreadItems = items.filter((item) => item.read_at === null);

  useEffect(() => {
    if (!open) {
      setSelected([]);
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function toggle(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  function toggleAll() {
    setSelected((current) =>
      current.length === unreadItems.length ? [] : unreadItems.map((item) => item.id),
    );
  }

  function markSelection() {
    if (selected.length === 0 || pending) return;
    const ids = selected;
    startTransition(async () => {
      await markNotificationsReadByIds(ids);
      setOpen(false);
      setSelected([]);
      router.refresh();
    });
  }

  function markAll() {
    if (pending) return;
    startTransition(async () => {
      await markNotificationsRead();
      setOpen(false);
      setSelected([]);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? "s" : ""}` : "Notifications"}
        className="relative grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[#3b3f4a] hover:bg-canvas"
      >
        <BellIcon />
        {unread > 0 ? (
          <span className="absolute right-0 top-0 grid min-w-[18px] place-items-center rounded-full bg-danger px-1 text-[10.5px] font-bold leading-[18px] text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {mounted && open
        ? createPortal(
        <div
          role="presentation"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#14161c]/35 sm:items-center sm:p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-[460px] flex-col overflow-hidden rounded-t-2xl border border-line bg-card sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="text-[16px] font-semibold tracking-[-0.01em]">Notifications</h2>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  {unread > 0
                    ? `${unread} non lue${unread > 1 ? "s" : ""} sur ${items.length} affichée${items.length > 1 ? "s" : ""}`
                    : "Tout est lu"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-canvas"
                aria-label="Fermer"
              >
                ✕
              </button>
            </div>

            {items.length === 0 ? (
              <p className="px-5 py-8 text-center text-[13px] text-muted">
                Aucune notification pour le moment.
              </p>
            ) : (
              <>
                {unreadItems.length > 0 ? (
                  <label className="flex cursor-pointer items-center gap-2.5 border-b border-line-soft bg-canvas px-5 py-2.5 text-[12.5px] font-semibold text-[#41454f]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#2b4ad4]"
                      checked={selected.length === unreadItems.length}
                      onChange={toggleAll}
                    />
                    Tout sélectionner ({unreadItems.length})
                  </label>
                ) : null}

                <ul className="min-h-0 flex-1 overflow-y-auto">
                  {items.map((item) => {
                    const isUnread = item.read_at === null;
                    return (
                      <li key={item.id} className="border-b border-line-soft last:border-b-0">
                        <label className="flex cursor-pointer items-start gap-3 px-5 py-3.5 hover:bg-canvas">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 shrink-0 accent-[#2b4ad4]"
                            checked={selected.includes(item.id)}
                            onChange={() => toggle(item.id)}
                            disabled={!isUnread}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start gap-2">
                              <span className="min-w-0 flex-1 text-[14px] font-semibold">{item.title}</span>
                              {isUnread ? <span className="badge badge-accent shrink-0">Non lu</span> : null}
                            </span>
                            <span className="mt-0.5 block text-[13px] text-muted">{item.body}</span>
                            <span className="mt-1 block text-[11.5px] text-muted" suppressHydrationWarning>
                              {formatDate(item.created_at)} · {formatTime(item.created_at)}
                              {item.tournament_name ? ` · ${item.tournament_name}` : ""}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            <div className="flex flex-col gap-2 border-t border-line px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <Link href="/notifications" onClick={() => setOpen(false)} className="btn-quiet justify-center">
                Tout voir
              </Link>
              <div className="flex flex-col gap-2 sm:flex-row">
                {unread > 0 ? (
                  <button type="button" onClick={markAll} disabled={pending} className="btn-quiet justify-center">
                    Tout marquer comme lu
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={markSelection}
                  disabled={selected.length === 0 || pending}
                  className="btn-primary h-10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Marquer la sélection ({selected.length})
                </button>
              </div>
            </div>
          </div>
        </div>,
            document.body,
          )
        : null}
    </>
  );
}
