"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Home from "../../page";
import UniversalNavbar from "../../components/universal-navbar";

type AdminInfo = {
  id: string;
  fullName: string;
  referralSlug: string;
  settlementBankName?: string;
  settlementAccountNumber?: string;
  settlementAccountName?: string;
  hasSubaccount?: boolean;
  customPricing?: Record<string, number>;
};

export default function AdminReferralClient({ slug }: { slug: string }) {
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/admin/by-slug/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.admin) {
          throw new Error(data.error || "Administrator portal not found");
        }
        setAdmin(data.admin);
        // Persist admin context in sessionStorage for checkout
        try {
          sessionStorage.setItem("referred-admin-id", data.admin.id);
          sessionStorage.setItem("referred-admin-slug", data.admin.referralSlug);
          if (data.admin.customPricing) {
            sessionStorage.setItem("referred-custom-pricing", JSON.stringify(data.admin.customPricing));
          }
        } catch {}
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load referral portal");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f8f5]">
        <UniversalNavbar pageTitle="Request Portal" badge="Official Service" theme="emerald" />
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="text-center">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-[#173d35] border-r-transparent"></div>
            <p className="mt-3 text-sm font-semibold text-slate-700">Connecting to administrator portal...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !admin) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f8f5]">
        <UniversalNavbar pageTitle="Request Portal" badge="Official Service" theme="emerald" />
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-lg">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 text-xl font-bold">
              !
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Portal Link Not Found</h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-600">
              The administrator referral link you used is invalid or no longer active.
            </p>
            <div className="mt-6">
              <Link href="/request" className="rounded-xl bg-[#173d35] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow hover:bg-[#245246]">
                Go to Main Request Form
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Top Admin Referral Banner */}
      <div className="bg-[#173d35] text-white px-4 py-2.5 text-xs sm:text-sm shadow-inner">
        <div className="mx-auto max-w-5xl flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400/20 text-emerald-300 text-xs font-bold">
              ✓
            </span>
            <span>
              Official Representative Portal: <strong>{admin.fullName}</strong>
            </span>
          </div>
          {admin.settlementBankName && admin.settlementAccountNumber && (
            <div className="text-[11px] sm:text-xs text-emerald-200 bg-emerald-900/40 px-3 py-1 rounded-full border border-emerald-500/20">
              Verified Settlement: {admin.settlementBankName} ({admin.settlementAccountNumber})
            </div>
          )}
        </div>
      </div>

      <Home />
    </div>
  );
}

