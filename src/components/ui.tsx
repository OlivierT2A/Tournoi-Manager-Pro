import type { ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function CardBody({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`p-5 ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle ? <p className="page-sub">{subtitle}</p> : null}
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-8 mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[13px] font-semibold text-[#41454f]">{children}</h2>
      {action}
    </div>
  );
}

export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: string;
}) {
  return (
    <div className="card px-5 py-4">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1.5 text-2xl font-semibold tracking-[-0.02em]">{value}</div>
      {note ? <div className="mt-1 text-[12.5px] text-muted">{note}</div> : null}
    </div>
  );
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "ok" | "warn" | "accent";
}) {
  const toneClass =
    tone === "ok" ? "badge badge-ok" : tone === "warn" ? "badge badge-warn" : tone === "accent" ? "badge badge-accent" : "badge";
  return <span className={toneClass}>{children}</span>;
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="px-5 py-9 text-center">
      <p className="text-sm font-semibold">{title}</p>
      {hint ? <p className="mt-1.5 text-[13px] text-muted">{hint}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return (
    <div className="grid h-9 w-9 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent-dark">
      {initials || "?"}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Advanced({ children }: { children: ReactNode }) {
  return (
    <details className="mt-4 border-t border-line-soft pt-3.5">
      <summary className="flex cursor-pointer items-center gap-2 text-[13.5px] font-semibold text-[#41454f]">
        Options avancées
      </summary>
      <div className="mt-3.5 grid gap-3.5">{children}</div>
    </details>
  );
}

export function Notice({
  children,
  tone = "warn",
}: {
  children: ReactNode;
  tone?: "warn" | "info";
}) {
  const className =
    tone === "warn"
      ? "border-[#f2e0c9] bg-warn-soft text-[#7a4409]"
      : "border-[#dbe1fb] bg-accent-soft text-accent-dark";
  return <div className={`rounded-xl border px-4 py-3.5 text-[13.5px] ${className}`}>{children}</div>;
}
