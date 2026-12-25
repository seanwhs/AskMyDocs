import React from "react";
import { clsx } from "clsx";

export function Button({ children, className, variant = "primary", ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "outline" }) {
  const styles = {
    primary: "bg-teal text-white hover:bg-[#155a67]",
    ghost: "bg-transparent text-teal hover:bg-surface",
    outline: "border border-teal text-teal hover:bg-surface",
  }[variant];
  return <button {...rest} className={clsx("inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan disabled:opacity-50", styles, className)}>{children}</button>;
}
export function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={clsx("rounded-2xl border border-slate-200 bg-white p-5 shadow-sm", className)}>{children}</div>;
}
export function Badge({ children, tone = "teal" }: { children: React.ReactNode; tone?: "teal" | "amber" | "ink" | "cyan" }) {
  const tones = { teal: "bg-teal/10 text-teal", amber: "bg-amber-100 text-amber-800", ink: "bg-navy text-white", cyan: "bg-cyan/20 text-[#0d5c6b]" }[tone];
  return <span className={clsx("inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold", tones)}>{children}</span>;
}
export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div className="w-full">
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
        <div className="h-full rounded-full bg-teal transition-all" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 text-xs text-slate-500">{value} / {max} ({pct}%)</div>
    </div>
  );
}
export function SectionTitle({ kicker, title, children }: { kicker?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6">
      {kicker && <div className="text-xs font-bold uppercase tracking-widest text-teal">{kicker}</div>}
      <h1 className="mt-1 text-3xl font-bold text-navy">{title}</h1>
      {children && <p className="mt-3 max-w-3xl leading-7 text-slate-600">{children}</p>}
    </div>
  );
}
