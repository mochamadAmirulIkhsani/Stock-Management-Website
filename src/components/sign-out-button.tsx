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
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#1f1b16]/12 bg-[#fdfbf7] px-3 text-sm font-medium text-[#5e554a] transition-colors duration-150 ease-out hover:bg-[#efe9df] hover:text-[#1f1b16] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#166534] disabled:cursor-not-allowed disabled:opacity-60"
    >
      <LogOut className="h-4 w-4 shrink-0 text-[#7b7266]" strokeWidth={1.5} />
      <span>{loading ? "Keluar" : "Keluar"}</span>
    </button>
  );
}
