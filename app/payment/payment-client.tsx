"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import UniversalNavbar from "../components/universal-navbar";
import { formatNaira } from "../lib/transcript-options";

type RequestData = {
  requestId: string;
  transcriptFormat: string;
  firstName: string;
  surname: string;
  email: string;
  deliveryMethod?: "email" | "dhl";
  dhlContinent?: string;
  dhlCountry?: string;
  dhlState?: string;
  dhlDeliveryPriceKobo?: number | null;
  adminId?: string | null;
  paystackSubaccountCode?: string | null;
  settlementBankName?: string | null;
  settlementAccountNumber?: string | null;
  settlementAccountName?: string | null;
};
type TranscriptOption = { value: string; label: string; amount: number; requiresDhl?: boolean };
const emptyRequestSnapshot = () => null;
const requestSubscription = (onStoreChange: () => void) => {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener("transcript-request-updated", onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener("transcript-request-updated", onStoreChange);
  };
};
const requestSnapshot = () => sessionStorage.getItem("transcript-request");
function parseRequest(snapshot: string | null) {
  if (!snapshot) return null;
  try { return JSON.parse(snapshot) as RequestData; } catch { return null; }
}

export default function PaymentClient() {
  const searchParams = useSearchParams();
  const requestIdParam = searchParams.get("requestId");
  const paymentReferenceParam = searchParams.get("reference") || searchParams.get("trxref");

  const sessionRequestValue = useSyncExternalStore(requestSubscription, requestSnapshot, emptyRequestSnapshot);
  const sessionRequest = parseRequest(sessionRequestValue);
  const [fetchedRequest, setFetchedRequest] = useState<RequestData | null>(null);
  const [isLoadingSavedRequest, setIsLoadingSavedRequest] = useState(() => Boolean(requestIdParam && /^\d+$/.test(requestIdParam)));
  const [requestLoadError, setRequestLoadError] = useState("");

  const request = fetchedRequest || sessionRequest;
  const [options, setOptions] = useState<TranscriptOption[]>([]);
  const [paymentStatus, setPaymentStatus] = useState("");
  const [pendingReference, setPendingReference] = useState("");
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [optionsError, setOptionsError] = useState("");
  const [paymentSuccessData, setPaymentSuccessData] = useState<{
    reference: string;
    amount: number;
    emailSent: boolean;
    serviceName: string;
    applicantName: string;
    applicantEmail: string;
  } | null>(null);
  const processedReference = useRef("");

  const clearRequestAndExit = () => {
    try {
      sessionStorage.removeItem("transcript-request");
    } catch { }
    window.location.href = "/";
  };

  // Recover request from database if requestId is in URL or session is empty
  useEffect(() => {
    const idToFetch = requestIdParam || (!sessionRequest ? sessionStorage.getItem("last-transcript-request-id") : null);
    if (!idToFetch || !/^\d+$/.test(idToFetch)) return;

    let active = true;
    fetch(`/api/transcript-requests?requestId=${encodeURIComponent(idToFetch)}`, { cache: "no-store" })
      .then(async (response) => {
        const result = (await response.json()) as {
          request?: {
            id: string;
            transcriptFormat: string;
            firstName: string;
            surname: string;
            email: string;
            deliveryMethod?: "email" | "dhl";
            dhlContinent?: string;
            dhlCountry?: string;
            dhlState?: string;
            dhlDeliveryPriceKobo?: number | null;
            paymentStatus?: string;
            paymentReference?: string;
          };
          error?: string;
        };

        if (!response.ok || !result.request) {
          throw new Error(result.error || "Unable to retrieve your saved request");
        }

        if (active) {
          const req = result.request;
          const recovered: RequestData = {
            requestId: req.id,
            transcriptFormat: req.transcriptFormat,
            firstName: req.firstName,
            surname: req.surname,
            email: req.email,
            deliveryMethod: req.deliveryMethod,
            dhlContinent: req.dhlContinent,
            dhlCountry: req.dhlCountry,
            dhlState: req.dhlState,
            dhlDeliveryPriceKobo: req.dhlDeliveryPriceKobo,
          };
          setFetchedRequest(recovered);
          try {
            sessionStorage.setItem("transcript-request", JSON.stringify(recovered));
          } catch { }

          // If the request was already paid in the database, prevent duplicate payment and show success
          if (req.paymentStatus === "paid") {
            setPaymentSuccessData({
              reference: req.paymentReference || "CONFIRMED",
              amount: 0, // will be updated once options are loaded
              emailSent: true,
              serviceName: req.transcriptFormat,
              applicantName: `${req.firstName} ${req.surname}`.trim(),
              applicantEmail: req.email,
            });
          }
        }
      })
      .catch((err: unknown) => {
        if (active) setRequestLoadError(err instanceof Error ? err.message : "Unable to resume saved request");
      })
      .finally(() => {
        if (active) setIsLoadingSavedRequest(false);
      });

    return () => { active = false; };
  }, [requestIdParam, sessionRequest]);

  useEffect(() => {
    let active = true;
    fetch("/api/transcript-options", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as { options?: TranscriptOption[]; error?: string };
        if (!response.ok || !result.options) throw new Error(result.error || "Unable to load transcript pricing");
        if (active) {
          let customPricing: Record<string, number> = {};
          try {
            const raw = sessionStorage.getItem("referred-custom-pricing");
            if (raw) customPricing = JSON.parse(raw);
          } catch {}

          const taggedOptions = result.options.map((opt) => {
            if (customPricing[opt.value] !== undefined && typeof customPricing[opt.value] === "number") {
              return { ...opt, amount: customPricing[opt.value] };
            }
            return opt;
          });
          setOptions(taggedOptions);
        }
      })
      .catch((error: unknown) => setOptionsError(error instanceof Error ? error.message : "Unable to load transcript pricing"));
    return () => { active = false; };
  }, []);

  const option = request ? options.find((item) => item.value === request.transcriptFormat) : undefined;
  const optionAmount = option ? Number(option.amount) : 0;
  const dhlFee = request?.deliveryMethod === "dhl" && request.dhlDeliveryPriceKobo
    ? Math.round(Number(request.dhlDeliveryPriceKobo) / 100)
    : 0;
  const totalAmount = optionAmount + dhlFee;

  const confirmPayment = useCallback(async (reference: string) => {
    if (!request) return;
    setPendingReference(reference);
    setIsConfirming(true);
    setPaymentStatus("Verifying your payment and preparing your email receipt...");
    try {
      const response = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: request.requestId, reference }),
      });
      const result = await response.json() as { paymentConfirmed?: boolean; emailSent?: boolean; error?: string };
      if (response.ok && result.paymentConfirmed) {
        setPaymentSuccessData({
          reference,
          amount: totalAmount,
          emailSent: Boolean(result.emailSent),
          serviceName: option?.label || request.transcriptFormat,
          applicantName: `${request.firstName} ${request.surname}`.trim(),
          applicantEmail: request.email,
        });
        setPendingReference("");
        setPaymentStatus("");
        try {
          sessionStorage.removeItem("transcript-request");
        } catch { }
        return;
      } else {
        throw new Error(result.error || "Unable to verify your payment");
      }
    } catch (error) {
      console.error("Unable to confirm Paystack payment", error);
      // The verification request may have timed out after the database was updated.
      // Only show success if the saved request confirms that payment was recorded.
      try {
        const statusResponse = await fetch(
          `/api/transcript-requests?requestId=${encodeURIComponent(request.requestId)}`,
          { cache: "no-store" },
        );
        const statusResult = await statusResponse.json() as {
          request?: { paymentStatus?: string; paymentReference?: string };
        };
        if (statusResponse.ok && statusResult.request?.paymentStatus === "paid") {
          setPaymentSuccessData({
            reference: statusResult.request.paymentReference || reference,
            amount: totalAmount,
            emailSent: false,
            serviceName: option?.label || request.transcriptFormat,
            applicantName: `${request.firstName} ${request.surname}`.trim(),
            applicantEmail: request.email,
          });
          setPendingReference("");
          setPaymentStatus("");
          try {
            sessionStorage.removeItem("transcript-request");
          } catch { }
          return;
        }
      } catch (statusError) {
        console.error("Unable to refresh saved payment status", statusError);
      }

      setPaymentStatus(
        `Payment is not confirmed, and your request is still pending. ${error instanceof Error ? error.message : "Please complete or retry your payment below."} If Paystack was cancelled or incomplete, select Pay to return to checkout and finish the payment.`,
      );
    } finally {
      setIsConfirming(false);
    }
  }, [request, totalAmount, option]);

  useEffect(() => {
    if (!paymentReferenceParam || !request || options.length === 0 || processedReference.current === paymentReferenceParam) return;
    processedReference.current = paymentReferenceParam;
    void confirmPayment(paymentReferenceParam);
  }, [paymentReferenceParam, request, options, confirmPayment]);

  const startPayment = async () => {
    if (!request || !option) {
      setPaymentStatus("Your request details are missing. Please return to the request form and try again.");
      return;
    }
    try {
      setPaymentStatus("Connecting to secure Paystack checkout...");
      const response = await fetch("/api/payments/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: request.requestId }),
      });
      const result = await response.json() as { authorizationUrl?: string; error?: string };
      if (!response.ok || !result.authorizationUrl) {
        throw new Error(result.error || "Unable to start payment checkout");
      }
      window.location.assign(result.authorizationUrl);
    } catch (error) {
      console.error("Unable to start secure payment checkout", error);
      setPaymentStatus(error instanceof Error ? error.message : "We could not connect to Paystack. Please try again.");
    }
  };

  if (paymentSuccessData) {
    return (
      <div className="min-h-screen flex flex-col bg-[#e8eaed]">
        {/* Top University Brand Header */}
        <header className="border-b border-slate-300 bg-white px-4 py-3 sm:px-8">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded border border-slate-200 bg-slate-50 text-xl font-bold text-slate-800">
              🎓
            </div>
            <div>
              <h1 className="text-lg font-bold uppercase tracking-tight text-slate-900 sm:text-xl">
                University of Nigeria
              </h1>
              <p className="text-xs italic text-slate-600 sm:text-sm">
                to restore the dignity of man
              </p>
            </div>
          </div>
        </header>

        {/* Portal Sub-Nav Tabs */}
        <div className="border-b border-slate-300 bg-slate-800 text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-1 px-4 text-xs font-semibold sm:text-sm">
            <button
              type="button"
              onClick={clearRequestAndExit}
              className="px-4 py-2.5 hover:bg-slate-700"
            >
              Welcome
            </button>
            <div className="bg-black/40 px-5 py-2.5 text-white">
              Transcript
            </div>
            <button
              type="button"
              onClick={clearRequestAndExit}
              className="px-4 py-2.5 hover:bg-slate-700"
            >
              Verification
            </button>
          </div>
        </div>

        {/* Main Content Area */}
        <main className="flex-1 px-4 py-6 sm:px-8">
          <div className="mx-auto max-w-5xl space-y-4">
            {/* Green Notification Banner */}
            <div className="rounded border border-emerald-300 bg-[#c7e5be] px-4 py-3 text-xs font-medium text-emerald-950 sm:text-sm">
              Your request completed successfully.
            </div>

            {/* Transaction Details Box */}
            <section className="rounded border border-slate-300 bg-[#d9d2e9] p-5 shadow-sm sm:p-6">
              <div className="space-y-2 text-xs text-slate-900 sm:text-sm">
                <p>
                  <strong className="font-bold">Transaction Status:</strong>{" "}
                  <span className="font-semibold text-emerald-800">TRANSACTION SUCCESSFUL</span>
                </p>
                <p>
                  <strong className="font-bold">Transaction Reference:</strong>{" "}
                  <span className="font-mono">{paymentSuccessData.reference}</span>
                </p>
                <p>
                  <strong className="font-bold">Applicant Name:</strong>{" "}
                  <span>{paymentSuccessData.applicantName}</span>
                </p>
                <p>
                  <strong className="font-bold">Service:</strong>{" "}
                  <span>{paymentSuccessData.serviceName}</span>
                </p>
                <p>
                  <strong className="font-bold">Expected Amount:</strong>{" "}
                  <span>NGN {paymentSuccessData.amount.toLocaleString("en-NG", { minimumFractionDigits: 2 })}</span>
                </p>
                {paymentSuccessData.emailSent && (
                  <p className="pt-2 text-xs text-slate-700">
                    An official payment receipt has been sent to <strong>{paymentSuccessData.applicantEmail}</strong>.
                  </p>
                )}
              </div>
            </section>

            {/* Action Bar */}
            <div className="rounded border border-emerald-900/30 bg-[#0f3c32] p-4 text-white shadow-sm sm:flex sm:items-center sm:justify-between sm:p-5">
              <div>
                <p className="text-sm font-semibold sm:text-base">
                  Payment confirmed and logged to portal registry
                </p>
                <p className="mt-0.5 text-xs text-emerald-100">
                  Your request is queued for processing. You may make another request or exit.
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2.5 sm:mt-0">
                <button
                  type="button"
                  onClick={clearRequestAndExit}
                  className="rounded bg-[#0b5345] px-4 py-2 text-xs font-semibold text-white shadow hover:bg-[#084237]"
                >
                  Make Another Request
                </button>
                <button
                  type="button"
                  onClick={clearRequestAndExit}
                  className="rounded bg-[#d97706] px-4 py-2 text-xs font-semibold text-white shadow hover:bg-[#b45309]"
                >
                  Quit Application
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!request || !option) {
    return (
      <div className="flex min-h-screen flex-col bg-slate-100">
        <UniversalNavbar pageTitle="Payment Checkout" badge="Secure" theme="white" hideUser={true} />
        <div className="flex flex-1 items-center justify-center px-4">
          <div className="max-w-md rounded-2xl bg-white p-6 text-center shadow-sm">
            <p className="text-sm font-medium text-slate-800">
              {isLoadingSavedRequest
                ? "Resuming your saved transcript request..."
                : requestLoadError || optionsError || "Your request details are missing or expired."}
            </p>
            {!isLoadingSavedRequest && (
              <div className="mt-4 flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => window.location.href = "/"}
                  className="rounded-xl bg-[#173c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#12314a]"
                >
                  Start New Request
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <UniversalNavbar pageTitle="Payment Checkout" badge="Secure" theme="white" hideUser={true} />
      <main className="flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl rounded-[28px] border border-slate-200 bg-white p-6 shadow-[0_18px_45px_rgba(15,23,42,0.08)] sm:p-8">
          <div className="mb-6"><p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">University of Nigeria Nsukka</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">Complete your payment</h1></div>
          <section className="rounded-3xl border border-slate-200 bg-slate-50 p-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="text-sm text-slate-500">Request summary</span>
              <span className="text-sm font-semibold text-slate-900">Transcript Request</span>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-600">
              <div className="flex justify-between gap-4">
                <span>Service</span>
                <span className="text-right font-medium text-slate-900">{option.label}</span>
              </div>
              {optionAmount > 0 && (
                <div className="flex justify-between">
                  <span>Transcript fee</span>
                  <span className="font-medium text-slate-900">{formatNaira(optionAmount)}</span>
                </div>
              )}
              {dhlFee > 0 && (
                <div className="flex justify-between">
                  <span>DHL Courier delivery ({request.dhlState ? `${request.dhlState}, ` : ""}{request.dhlCountry || "Destination"})</span>
                  <span className="font-medium text-slate-900">{formatNaira(dhlFee)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-semibold text-slate-900">
                <span>Total Amount</span>
                <span>{formatNaira(totalAmount)}</span>
              </div>
              <div className="flex justify-between pt-1">
                <span>Applicant</span>
                <span className="font-medium text-slate-900">{request.firstName} {request.surname}</span>
              </div>
            </div>
          </section>
          <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">Paystack securely collects your payment details after you select the payment method you prefer.</div>
          {paymentStatus && <p role="status" className="mt-4 text-sm text-slate-600">{paymentStatus}</p>}
          {pendingReference && !isConfirming && <button type="button" onClick={() => void confirmPayment(pendingReference)} className="mt-3 text-sm font-semibold text-[#173c5c] underline underline-offset-4">Check this payment again</button>}
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-between"><button type="button" onClick={() => window.history.back()} className="inline-flex justify-center rounded-xl border border-slate-300 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button><button type="button" onClick={() => setIsDialogOpen(true)} disabled={isConfirming} className="inline-flex justify-center rounded-xl bg-[#173c5c] px-6 py-3 text-sm font-semibold text-white shadow-lg hover:bg-[#12314a] disabled:opacity-50">Pay {formatNaira(totalAmount)}</button></div>
        </div>
        {isDialogOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 px-4 py-6" onClick={() => setIsDialogOpen(false)}><section role="dialog" aria-modal="true" aria-labelledby="payment-confirmation-title" className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8" onClick={(event) => event.stopPropagation()}><p className="text-xs font-semibold uppercase tracking-[.2em] text-slate-500">Review your order</p><h2 id="payment-confirmation-title" className="mt-2 text-2xl font-semibold text-slate-900">Confirm payment</h2><p className="mt-4 text-sm leading-6 text-slate-600">You have added a total of 1 request to your cart.</p><div className="mt-4 flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-4"><span className="text-sm text-slate-600">Your total bill</span><span className="text-lg font-semibold text-slate-900">{formatNaira(totalAmount)}</span></div><p className="mt-5 text-sm text-slate-700">Do you wish to proceed with payment?</p>

          {/* Admin's Settlement Bank Details */}
          {request.adminId && (
            <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-medium text-slate-900">Admin&apos;s Settlement Bank Details</p>
              <div className="mt-2 space-y-1">
                <div>
                  <span className="font-semibold text-slate-800">Bank Name:</span>{" "}
                  <span>{request.settlementBankName || "N/A"}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Account Number:</span>{" "}
                  <span>{request.settlementAccountNumber || "N/A"}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-800">Account Name:</span>{" "}
                  <span>{request.settlementAccountName || "N/A"}</span>
                </div>
              </div>
            </div>
          )}

          <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setIsDialogOpen(false)} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="button" onClick={() => { setIsDialogOpen(false); void startPayment(); }} className="rounded-xl bg-[#173c5c] px-5 py-3 text-sm font-semibold text-white hover:bg-[#12314a]">Confirm and pay</button>
          </div>
        </section></div>}
      </main>
    </div>
  );
}
