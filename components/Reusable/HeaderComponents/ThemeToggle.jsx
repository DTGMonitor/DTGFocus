"use client";
import React from "react";
import { useTheme } from "next-themes";
import { FiMoon, FiSun } from "react-icons/fi";

/** Day/night switch for the whole platform. Lives in the shared header (LogoSection). */
export default function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      title={dark ? "Switch to day" : "Switch to night"}
      aria-label={dark ? "Switch to day" : "Switch to night"}
      className="flex items-center justify-center w-8 h-8 rounded-full bg-transparent hover:bg-[var(--dtg-bg-hover)] text-[var(--dtg-text-primary)] cursor-pointer"
    >
      {dark ? <FiSun size={16} /> : <FiMoon size={16} />}
    </button>
  );
}
