"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#2C2C2E] bg-[#121212] px-3 text-sm font-medium text-[#98989D] transition-colors duration-150 hover:bg-[#252525] hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
    >
      <LogOut className="h-4 w-4 shrink-0" strokeWidth={1.5} />
      <span>Keluar</span>
    </button>
  );
}
