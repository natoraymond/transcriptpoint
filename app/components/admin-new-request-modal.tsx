"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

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

type Props = {
  isOpen: boolean;
  onClose: () => void;
  adminId?: string;
};

export default function AdminNewRequestModal({ isOpen, onClose, adminId }: Props) {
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
  const [isReviewStep, setIsReviewStep] = useState(false);

  if (!isOpen) return null;

  const closeModal = () => {
    setIsReviewStep(false);
    setError("");
    onClose();
  };

  const handleReview = (e: FormEvent) => {
    e.preventDefault();
    if (!matricNumber.trim() || !firstName.trim() || !surname.trim() || !email.trim() || !phoneNumber.trim() || !department.trim() || !monthOfGraduation || !yearOfGraduation) {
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
    setError("");
    setIsReviewStep(true);
  };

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
        adminId: adminId || undefined,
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

      // Store in session and forward to payment
      try {
        sessionStorage.setItem("last-transcript-request-id", data.id);
        sessionStorage.setItem("transcript-request", JSON.stringify({
          ...payload,
          requestId: data.id,
          paystackSubaccountCode: data.paystackSubaccountCode ?? null,
        }));
      } catch {}

      onClose();
      router.push(`/payment?requestId=${encodeURIComponent(data.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit request");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-6 backdrop-blur-sm overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-request-modal-title"
        className="my-auto w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl border border-slate-200"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-[#173d35] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-400/20 text-emerald-300 font-bold text-sm">
              📄
            </span>
            <div>
              <h2 id="new-request-modal-title" className="text-base font-bold uppercase tracking-wide">
                TRANSCRIPT REQUEST FORM
              </h2>
              <p className="text-[11px] text-emerald-200/80">Submit a new transcript request directly from admin console</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={closeModal}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
          >
            ✕
          </button>
        </div>

        {/* Modal Body / Form */}
        {isReviewStep ? (
          <div className="p-5 sm:p-7 max-h-[80vh] overflow-y-auto text-xs sm:text-sm">
            {error && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                {error}
              </div>
            )}

            <div className="mb-5">
              <h3 className="text-lg font-bold text-slate-900">Review your request</h3>
              <p className="mt-1 text-xs text-slate-500">Confirm the details below before proceeding to payment.</p>
            </div>

            <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
              <div><dt className="font-semibold text-slate-500">Matriculation number</dt><dd className="mt-1 font-medium text-slate-900">{matricNumber}</dd></div>
              <div><dt className="font-semibold text-slate-500">Full name</dt><dd className="mt-1 font-medium text-slate-900">{firstName} {otherName} {surname}</dd></div>
              <div><dt className="font-semibold text-slate-500">Email</dt><dd className="mt-1 font-medium text-slate-900">{email}</dd></div>
              <div><dt className="font-semibold text-slate-500">Phone number</dt><dd className="mt-1 font-medium text-slate-900">{phoneNumber}</dd></div>
              <div><dt className="font-semibold text-slate-500">Department</dt><dd className="mt-1 font-medium text-slate-900">{department}</dd></div>
              <div><dt className="font-semibold text-slate-500">Graduation</dt><dd className="mt-1 font-medium text-slate-900">{monthOfGraduation} {yearOfGraduation}</dd></div>
              <div className="sm:col-span-2"><dt className="font-semibold text-slate-500">Recipient</dt><dd className="mt-1 font-medium text-slate-900">{recipientInstitution || "Official Recipient"}</dd></div>
              <div className="sm:col-span-2"><dt className="font-semibold text-slate-500">Recipient address</dt><dd className="mt-1 font-medium text-slate-900">{recipientAddress || "Official Delivery Address"}</dd></div>
              <div className="sm:col-span-2"><dt className="font-semibold text-slate-500">Reference number</dt><dd className="mt-1 font-medium text-slate-900">{referenceNumber || "N/A"}</dd></div>
            </dl>

            <div className="flex items-center justify-end gap-2.5 pt-5 mt-5 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={() => { setError(""); setIsReviewStep(false); }}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                ← Edit Details
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={(e) => void handleSubmit(e)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#173d35] px-5 py-2 text-xs font-semibold text-white shadow hover:bg-[#22574b] transition disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Proceed to Payment →"}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleReview} className="p-5 sm:p-7 space-y-4 max-h-[80vh] overflow-y-auto text-xs sm:text-sm">
            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 font-medium">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Matriculation number <span className="text-red-500">*</span></label>
                <input type="text" required maxLength={40} value={matricNumber} onChange={(e) => { setMatricNumber(e.target.value); if (matricError) setMatricError(""); }} placeholder="Enter matriculation number" className={`w-full rounded-xl border ${matricError ? "border-red-500 focus:border-red-500 focus:ring-red-500/20" : "border-slate-300 focus:border-[#173d35] focus:ring-emerald-100"} px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2`} />
                {matricError && <span className="mt-1.5 block text-xs font-medium text-red-600">{matricError}</span>}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">First name <span className="text-red-500">*</span></label>
                <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Surname <span className="text-red-500">*</span></label>
                <input type="text" required value={surname} onChange={(e) => setSurname(e.target.value)} placeholder="Surname" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Other name (Middle name)</label>
                <input type="text" value={otherName} onChange={(e) => setOtherName(e.target.value)} placeholder="Middle / Other name (Optional)" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">E-mail <span className="text-red-500">*</span></label>
                <input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number <span className="text-red-500">*</span></label>
                <input type="tel" required value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} placeholder="+234 800 000 0000" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Department <span className="text-red-500">*</span></label>
                <input type="text" required value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Psychology" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100 font-medium" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Month of graduation <span className="text-red-500">*</span></label>
                <select required value={monthOfGraduation} onChange={(e) => setMonthOfGraduation(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100 bg-white">
                  <option value="">Select month</option>
                  {["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Year of graduation <span className="text-red-500">*</span></label>
                <input type="text" required maxLength={4} value={yearOfGraduation} onChange={(e) => setYearOfGraduation(e.target.value)} placeholder="e.g. 2023" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Recipient Institution/Organization............( If you&apos;re sending it out )</label>
                <input type="text" value={recipientInstitution} onChange={(e) => setRecipientInstitution(e.target.value)} placeholder="Recipient University or Company (Optional)" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Recipient Address</label>
                <input type="text" value={recipientAddress} onChange={(e) => setRecipientAddress(e.target.value)} placeholder="Destination Address (Optional)" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reference Number (Optional)</label>
                <input type="text" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} placeholder="Reference / File number (Optional)" className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-xs sm:text-sm text-slate-900 focus:border-[#173d35] focus:outline-none focus:ring-2 focus:ring-emerald-100" />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
              <button type="button" disabled={submitting} onClick={() => { setIsReviewStep(false); setError(""); }} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition">Cancel</button>
              <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 rounded-xl bg-[#173d35] px-5 py-2 text-xs font-semibold text-white shadow hover:bg-[#22574b] transition disabled:opacity-50">Proceed to Review →</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
