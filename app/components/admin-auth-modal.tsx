"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: { fullName: string; email: string; role: string } | null;
};

export default function AdminAuthModal({ isOpen, onClose, currentUser }: Props) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  if (!isOpen) return null;

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.user) {
        throw new Error(data.error || "Failed to sign in");
      }

      onClose();
      if (data.user.role === "admin" || data.user.role === "super_admin") {
        router.push("/admin");
      } else {
        router.push("/dashboard");
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      onClose();
      router.push("/");
      router.refresh();
    } catch {
      setError("Unable to sign out.");
    } finally {
      setLoading(false);
    }
  };

  const isAdminSignedIn = currentUser && (currentUser.role === "admin" || currentUser.role === "super_admin");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm transition-all"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {isAdminSignedIn ? (
          <div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800 font-bold text-lg mb-4">
              🛡️
            </div>
            <h2 className="text-xl font-bold text-slate-900">Administrator Session</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              You are currently authenticated as <strong>{currentUser.fullName}</strong> ({currentUser.email}).
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  router.push("/admin");
                }}
                className="w-full rounded-xl bg-[#173c5c] px-4 py-3 text-sm font-semibold text-white hover:bg-[#12314a] transition"
              >
                Go to Admin Dashboard →
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={loading}
                className="w-full rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-100 transition disabled:opacity-50"
              >
                {loading ? "Signing out..." : "Sign Out of Admin Account"}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#173c5c]/10 text-[#173c5c] font-bold text-lg mb-3">
              🔐
            </div>
            <h2 className="text-xl font-bold text-slate-900">Admin Sign In</h2>
            <p className="mt-1 text-xs text-slate-500">
              Log in to your administrator dashboard to manage student transcript applications and payouts.
            </p>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSignIn} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="form-input mt-1.5 w-full text-xs sm:text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-[11px] text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="•••••••••"
                  className="form-input mt-1.5 w-full text-xs sm:text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#173c5c] px-4 py-3 text-sm font-bold text-white shadow-md hover:bg-[#12314a] transition disabled:opacity-50"
              >
                {loading ? "Signing In..." : "Sign In to Admin Portal"}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

