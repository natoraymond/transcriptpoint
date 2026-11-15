import { Suspense } from "react";
import AdminReferralClient from "./referral-client";

export default async function AdminReferralPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center bg-[#f8f8f5]">
        <p className="text-sm font-semibold text-slate-600">Loading personalized request portal...</p>
      </div>
    }>
      <AdminReferralClient slug={slug} />
    </Suspense>
  );
}

