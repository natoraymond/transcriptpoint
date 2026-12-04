"use client";

import { useState, type FormEvent, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import UniversalNavbar from "./universal-navbar";
import AdminNewRequestModal from "./admin-new-request-modal";

function validateMatriculationNumber(value: string, levelOfStudy?: string): { isValid: boolean; errorMessage: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { isValid: false, errorMessage: "Matriculation number is required" };
  }

  // Undergraduate format: 4 digits / 5 to 7 digits, e.g. 2017/245323
  const isUndergrad = /^\d{4}\/\d{5,7}$/i.test(trimmed);

  // Postgraduate format: PG/... or Ph.D/... or PhD/... or MSc/... e.g. PG/M.SC/.../..., Ph.D/.../...
  const isPostgrad = /^(PG|PH\.?D|M\.?SC|M\.?ED|M\.?ENG|MBA|LLM|MA|MPA|MLS|MPH)\/[A-Z0-9.\-_/]+$/i.test(trimmed);

  const normalizedLevel = (levelOfStudy || "").toLowerCase();

  if (normalizedLevel.includes("postgraduate")) {
    if (!isPostgrad) {
      return {
        isValid: false,
        errorMessage: 'Please enter a valid matriculation number in the format for postgraduate like ("PG/M.SC/../......" Ph.D/.../....)',
      };
    }
    return { isValid: true, errorMessage: "" };
  }

  if (normalizedLevel.includes("undergraduate")) {
    if (!isUndergrad) {
      return {
        isValid: false,
        errorMessage: "Please enter a valid matriculation number in the format 2017/245323 for undergraduate.",
      };
    }
    return { isValid: true, errorMessage: "" };
  }

  if (!isUndergrad && !isPostgrad) {
    return {
      isValid: false,
      errorMessage: 'Please enter a valid matriculation number in the format 2017/245323 for undergraduate, or for postgraduate like ("PG/M.SC/../......" Ph.D/.../....)',
    };
  }

  return { isValid: true, errorMessage: "" };
}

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

export default function AdminReferralForm({ admin }: { admin: AdminInfo }) {
  const router = useRouter();
  const [matricNumber, setMatricNumber] = useState("");
  const [matricError, setMatricError] = useState("");
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [otherName, setOtherName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [department, setDepartment] = useState("Psychology");
  const [monthOfGraduation, setMonthOfGraduation] = useState("");
  const [yearOfGraduation, setYearOfGraduation] = useState("");
  const [recipientInstitution, setRecipientInstitution] = useState("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!matricNumber.trim() || !firstName.trim() || !surname.trim() || !email.trim() || !monthOfGraduation || !yearOfGraduation) {
      setError("Please fill in all required fields.");
      return;
    }

    const matricValidation = validateMatriculationNumber(matricNumber, "Undergraduate");
    if (!matricValidation.isValid) {
      setMatricError(matricValidation.errorMessage);
      setError(matricValidation.errorMessage);
      return;
    }
    setMatricError("");

    setSubmitting(true);
    setError("");

    try {
      const payload = {
        campus: "NSUKKA CAMPUS",
        transcriptFormat: "official-softcopy-nigeria",
        modeOfAdmission: "UTME",
        levelOfStudy: "Undergraduate",
        documentType: "Transcript",
        matriculationNumber: matricNumber.trim(),
        firstName: firstName.trim(),
        otherName: otherName.trim(),
        surname: surname.trim(),
        email: email.trim(),
        phoneNumber: phoneNumber.trim(),
        department: department.trim(),
        monthOfGraduation: monthOfGraduation.trim(),
        yearOfGraduation: yearOfGraduation.trim(),
        recipientInstitution: recipientInstitution.trim() || "Official Recipient",
        recipientAddress: recipientAddress.trim() || "Official Delivery Address",
        referenceNumber: referenceNumber.trim() || "N/A",
        receiverEmail: email.trim(),
        deliveryMethod: "email",
        adminId: admin.id,
        adminSlug: admin.referralSlug,
      };

      const res = await fetch("/api/transcript-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.id) {
        throw new Error(data.error || "Failed to create transcript request");
      }

      try {
        sessionStorage.setItem("last-transcript-request-id", data.id);
        sessionStorage.setItem("referred-admin-id", admin.id);
        sessionStorage.setItem("referred-admin-slug", admin.referralSlug);
        if (admin.customPricing) {
          sessionStorage.setItem("referred-custom-pricing", JSON.stringify(admin.customPricing));
        }
        sessionStorage.setItem(
          "transcript-request",
          JSON.stringify({
            ...payload,
            requestId: data.id,
            paystackSubaccountCode: data.paystackSubaccountCode ?? null,
          })
        );
      } catch {}

      router.push(`/payment?requestId=${encodeURIComponent(data.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f8f5] text-[#142a27]">
      <UniversalNavbar
        pageTitle="Request Portal"
        badge="Official Service"
        theme="emerald"
        hideUser={true}
        extraLinks={[{ label: "Track Request", href: "/dashboard" }]}
        onNewRequestClick={() => setIsRequestModalOpen(true)}
      />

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

      <div className="px-4 py-6 sm:px-6 lg:px-10">
        <div className="mx-auto max-w-3xl rounded-[28px] border border-white/60 bg-white shadow-[0_20px_60px_rgba(15,23,42,0.08)] p-6 sm:p-10">
          <div className="mb-6 border-b border-slate-100 pb-4">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl uppercase">
              TRANSCRIPT REQUEST FORM
            </h1>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              Complete and submit your transcript request through representative <strong>{admin.fullName}</strong>.
            </p>
          </div>

          {error && (
            <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5 text-xs sm:text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Matriculation number */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Matriculation number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={matricNumber}
                  onChange={(e) => {
                    setMatricNumber(e.target.value);
                    if (matricError) setMatricError("");
                  }}
                  placeholder="Enter matriculation number"
                  className={`w-full rounded-xl border ${matricError ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : "border-slate-300 focus:border-[#173d35] focus:ring-emerald-100"} px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2`}
                />
                {matricError && (
                  <span className="mt-1.5 block text-xs font-medium text-red-600">{matricError}</span>
                )}
              </div>

              {/* First name */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  First name: <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="Your first name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Surname */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Surname: <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={surname}
                  onChange={(e) => setSurname(e.target.value)}
                  placeholder="Your surname"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Other name */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Other name (Middle name)
                </label>
                <input
                  type="text"
                  value={otherName}
                  onChange={(e) => setOtherName(e.target.value)}
                  placeholder="Your middle / other name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* E-mail */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  E-mail <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Phone Number */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone Number: <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="Your phone number"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Department */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Department <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Psychology"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100 font-medium"
                />
              </div>

              {/* Month of graduation */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Month of graduation <span className="text-red-500">*</span>
                </label>
                <select
                  required
                  value={monthOfGraduation}
                  onChange={(e) => setMonthOfGraduation(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100 bg-white"
                >
                  <option value="">Select month</option>
                  {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>

              {/* Year of graduation */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Year of graduation <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={4}
                  value={yearOfGraduation}
                  onChange={(e) => setYearOfGraduation(e.target.value)}
                  placeholder="e.g. 2024"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Recipient Institution/Organization */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recipient Institution/Organization............( If you&apos;re sending it out )
                </label>
                <input
                  type="text"
                  value={recipientInstitution}
                  onChange={(e) => setRecipientInstitution(e.target.value)}
                  placeholder="Who should receive your transcript?"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Recipient Address */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Recipient Address:
                </label>
                <input
                  type="text"
                  value={recipientAddress}
                  onChange={(e) => setRecipientAddress(e.target.value)}
                  placeholder="Street, city, country"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {/* Reference Number */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reference Number (Optional):
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Reference number if applicable"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto inline-flex items-center justify-center rounded-xl bg-[#173d35] px-8 py-3 text-sm font-semibold text-white shadow-md hover:bg-[#22574b] transition disabled:opacity-50"
              >
                {submitting ? "Processing..." : "Proceed to Payment →"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <AdminNewRequestModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        adminId={admin.id}
      />
    </div>
  );
}
