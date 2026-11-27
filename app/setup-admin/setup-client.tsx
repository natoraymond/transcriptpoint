"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import UniversalNavbar from "../components/universal-navbar";

type Bank = { name: string; code: string; slug: string };

export default function AdminSetupClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";

  const [loading, setLoading] = useState(true);
  const [tokenError, setTokenError] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [defaultName, setDefaultName] = useState("");

  // Form states
  const [fullName, setFullName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [referralSlug, setReferralSlug] = useState("");
  const [banks, setBanks] = useState<Bank[]>([]);
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [selectedBankName, setSelectedBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountName, setAccountName] = useState("");
  const [isResolvingAccount, setIsResolvingAccount] = useState(false);
  const [resolveError, setResolveError] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Validate token on mount
  useEffect(() => {
    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
      setTokenError("Invalid or missing invitation token. Please check the setup link received in your email.");
      setLoading(false);
      return;
    }

    fetch(`/api/auth/setup-admin?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.valid) {
          throw new Error(data.error || "This invitation link is invalid or expired.");
        }
        setAdminEmail(data.email || "");
        setDefaultName(data.fullName || "");
        setFullName(data.fullName || "");
        if (data.referralSlug) {
          setReferralSlug(data.referralSlug);
        } else if (data.fullName) {
          setReferralSlug(data.fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
        }
      })
      .catch((err) => {
        setTokenError(err instanceof Error ? err.message : "Unable to validate setup token");
      })
      .finally(() => {
        setLoading(false);
      });

    // Load bank list
    fetch("/api/banks")
      .then(async (res) => {
        const data = await res.json();
        if (res.ok && Array.isArray(data.banks)) {
          setBanks(data.banks);
        }
      })
      .catch(() => {});
  }, [token]);

  // Handle bank change
  const handleBankChange = (code: string) => {
    setSelectedBankCode(code);
    const bank = banks.find((b) => b.code === code);
    setSelectedBankName(bank ? bank.name : "");
    setAccountName("");
    setResolveError("");
  };

  // Resolve account details
  const resolveBankAccount = async () => {
    if (!accountNumber || accountNumber.length !== 10 || !selectedBankCode) {
      setResolveError("Enter a 10-digit NUBAN account number and select your bank first.");
      return;
    }
    setIsResolvingAccount(true);
    setResolveError("");
    setAccountName("");

    try {
      const res = await fetch("/api/banks/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountNumber, bankCode: selectedBankCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.accountName) {
        throw new Error(data.error || "Unable to verify bank account.");
      }
      setAccountName(data.accountName);
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : "Account verification failed");
    } finally {
      setIsResolvingAccount(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError("");
    setSuccessMessage("");

    if (password.length < 9) {
      setSubmitError("Password must be at least 9 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError("Passwords do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/setup-admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          otp: otpCode.trim() || undefined,
          fullName,
          phoneNumber,
          password,
          confirmPassword,
          referralSlug: referralSlug || undefined,
          bankCode: selectedBankCode || undefined,
          bankName: selectedBankName || undefined,
          accountNumber: accountNumber || undefined,
          accountName: accountName || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to set up administrator account.");
      }

      setSuccessMessage("Administrator profile configured successfully! Redirecting to your Admin Dashboard...");
      setTimeout(() => {
        router.push("/admin?welcome=1");
        router.refresh();
      }, 1500);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "An unexpected error occurred.");
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f9fa]">
        <UniversalNavbar pageTitle="Admin Setup" badge="Invitation" theme="slate" />
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="text-center">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-[#173c5c] border-r-transparent"></div>
            <p className="mt-3 text-sm font-semibold text-slate-700">Verifying administrator setup token...</p>
          </div>
        </div>
      </div>
    );
  }

  if (tokenError) {
    return (
      <div className="min-h-screen flex flex-col bg-[#f8f9fa]">
        <UniversalNavbar pageTitle="Admin Setup" badge="Invitation" theme="slate" />
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-lg">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 text-xl font-bold">
              ✕
            </div>
            <h1 className="mt-4 text-xl font-bold text-slate-900">Setup Link Invalid</h1>
            <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">{tokenError}</p>
            <div className="mt-6 flex flex-col gap-2">
              <Link href="/sign-in" className="rounded-xl bg-[#173c5c] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-[#12314a]">
                Sign In to Existing Account
              </Link>
              <Link href="/" className="text-xs text-slate-500 hover:underline">
                Back to TranscriptPoint Home
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f8f9fa] text-slate-900">
      <UniversalNavbar pageTitle="Admin Setup" badge="Invitation" theme="slate" />

      <main className="flex-1 px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 sm:p-10 shadow-xl">
          <div className="border-b border-slate-100 pb-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 border border-emerald-200">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> Super Admin Invitation
            </span>
            <h1 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">Complete Administrator Profile</h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              You are invited as an Administrator for <strong>{adminEmail}</strong>. Fill in your details, secure password, and payout bank account to start processing student requests.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-6">
            {submitError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm text-rose-700 font-medium">
                {submitError}
              </div>
            )}
            {successMessage && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs sm:text-sm text-emerald-800 font-medium">
                {successMessage}
              </div>
            )}

            {/* 01: Profile Info */}
            <div className="space-y-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[10px] text-white">1</span>
                Personal Information
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Email Address (Read-only)</label>
                  <input
                    type="email"
                    value={adminEmail}
                    disabled
                    className="form-input mt-1.5 w-full bg-slate-50 text-slate-500 cursor-not-allowed text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Johnathan Doe"
                    maxLength={120}
                    className="form-input mt-1.5 w-full text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="e.g. +234 801 234 5678"
                    maxLength={30}
                    className="form-input mt-1.5 w-full text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Your Unique Referral Slug *
                  </label>
                  <div className="mt-1.5 flex rounded-xl border border-slate-300 focus-within:border-[#173c5c] bg-white overflow-hidden text-xs sm:text-sm">
                    <span className="bg-slate-100 px-2.5 py-2 text-slate-500 font-mono text-xs flex items-center">/r/</span>
                    <input
                      type="text"
                      required
                      value={referralSlug}
                      onChange={(e) => setReferralSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                      placeholder="your-name"
                      className="w-full px-2 py-2 outline-none font-mono text-xs sm:text-sm"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Your applicants will use: <span className="font-mono text-slate-700">transcriptpoint.com/r/{referralSlug || "your-slug"}</span>
                  </p>
                </div>
              </div>
            </div>

            {/* 02: Password Setup */}
            <div className="space-y-4 border-t border-slate-100 pt-5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[10px] text-white">2</span>
                Verification OTP &amp; Account Password
              </h2>

              <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-blue-900 mb-1">
                  6-Digit Verification OTP Code *
                </label>
                <p className="text-xs text-blue-700 mb-2.5">
                  Enter the 6-digit verification code sent to your email (<strong>{adminEmail}</strong>) by the Super Administrator.
                </p>
                <input
                  type="text"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="e.g. 123456"
                  className="w-full sm:w-64 rounded-xl border border-blue-300 bg-white px-3.5 py-2.5 text-base sm:text-lg font-mono font-bold tracking-[0.25em] text-blue-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100 text-center sm:text-left"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Password (Min 9 characters) *</label>
                  <input
                    type="password"
                    required
                    minLength={9}
                    maxLength={200}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="form-input mt-1.5 w-full text-xs sm:text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Confirm Password *</label>
                  <input
                    type="password"
                    required
                    minLength={9}
                    maxLength={200}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="form-input mt-1.5 w-full text-xs sm:text-sm"
                  />
                </div>
              </div>
            </div>

            {/* 03: Payout Bank Account (Paystack 95% / 5% Split) */}
            <div className="space-y-4 border-t border-slate-100 pt-5">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[10px] text-white">3</span>
                  Settlement Bank Account (For 95% Payouts)
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  When your students make payments through your unique link, <strong>95%</strong> is automatically routed to this Nigerian bank account via Paystack, while <strong>5%</strong> is remitted to TranscriptPoint.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700">Select Bank</label>
                  <select
                    value={selectedBankCode}
                    onChange={(e) => handleBankChange(e.target.value)}
                    className="form-input mt-1.5 w-full text-xs sm:text-sm"
                  >
                    <option value="">-- Choose your settlement bank --</option>
                    {banks.map((b) => (
                      <option key={`${b.code}-${b.slug}`} value={b.code}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">10-Digit NUBAN Account Number</label>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      maxLength={10}
                      value={accountNumber}
                      onChange={(e) => {
                        const val = e.target.value.replace(/\D/g, "");
                        setAccountNumber(val);
                        setAccountName("");
                      }}
                      placeholder="0123456789"
                      className="form-input flex-1 text-xs sm:text-sm font-mono"
                    />
                    <button
                      type="button"
                      disabled={isResolvingAccount || accountNumber.length !== 10 || !selectedBankCode}
                      onClick={resolveBankAccount}
                      className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {isResolvingAccount ? "Checking…" : "Verify"}
                    </button>
                  </div>
                  {resolveError && <p className="mt-1 text-xs text-rose-600">{resolveError}</p>}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">Verified Account Name</label>
                  <input
                    type="text"
                    disabled
                    value={accountName}
                    placeholder="Click 'Verify' to load name"
                    className="form-input mt-1.5 w-full bg-slate-50 text-slate-700 font-semibold text-xs sm:text-sm"
                  />
                  {accountName && (
                    <p className="mt-1 text-xs text-emerald-600 font-medium">✓ Bank account name verified with Paystack</p>
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-6 flex flex-col sm:flex-row items-center justify-between gap-3">
              <Link href="/sign-in" className="text-xs sm:text-sm font-semibold text-slate-600 hover:text-slate-900">
                Cancel &amp; return to sign in
              </Link>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto rounded-xl bg-[#173c5c] px-8 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-[#12314a] disabled:opacity-50"
              >
                {isSubmitting ? "Configuring Account..." : "Complete Setup & Access Dashboard →"}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

