import React, { useEffect } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { clsx } from "clsx";
import { BookOpen, GraduationCap, Gamepad2, FlaskConical, Library, Trophy, Download, ClipboardList, Home } from "lucide-react";
import { markVisited } from "../lib/store";

const NAV = [
  { to: "/", label: "Home", icon: Home },
  { to: "/read", label: "Read", icon: BookOpen },
  { to: "/tutorials", label: "Tutorials", icon: GraduationCap },
  { to: "/game", label: "3D Lab", icon: Gamepad2 },
  { to: "/playground", label: "Playground", icon: FlaskConical },
  { to: "/library", label: "Library", icon: Library },
  { to: "/tracker", label: "Tracker", icon: Trophy },
  { to: "/worksheet", label: "Worksheet", icon: ClipboardList },
  { to: "/downloads", label: "Downloads", icon: Download },
];

export default function Layout() {
  useEffect(() => { markVisited("site:home"); }, []);
  return (
    <div className="flex min-h-screen flex-col">
      <nav className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur no-print">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
          <NavLink to="/" className="mr-2 text-base font-extrabold tracking-tight text-navy">
            AI Engineering <span className="text-teal">→ Production</span>
          </NavLink>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className={({ isActive }) =>
              clsx("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium", isActive ? "bg-teal text-white" : "text-slate-600 hover:bg-surface hover:text-teal") }>
              <n.icon size={15} aria-hidden /> {n.label}
            </NavLink>
          ))}
          <span className="ml-auto rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-800">DRAFT EDITION</span>
        </div>
      </nav>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8"><Outlet /></main>
      <footer className="border-t border-slate-200 bg-surface no-print">
        <div className="mx-auto max-w-7xl px-4 py-6 text-sm text-slate-600">
          AI Engineering from Zero to Production — Draft Edition · Sean Wong · FOSS release (MIT code, CC BY-SA 4.0 text &amp; figures). Sample data notice: all NimbusCloud content, queries, timings and metrics are illustrative modeling parameters, not measurements of a real system.
          <span className="mt-1 block text-xs text-slate-400">bundle build {__BUILD_STAMP__} — if a page misbehaves, hard-refresh (Ctrl+Shift+R) to pick up the latest bundle.</span>
        </div>
      </footer>
    </div>
  );
}
