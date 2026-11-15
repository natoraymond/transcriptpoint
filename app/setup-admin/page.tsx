import { Suspense } from "react";
import AdminSetupClient from "./setup-client";

export default function SetupAdminPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center bg-slate-100">
        <p className="text-sm font-semibold text-slate-600">Loading administrator setup...</p>
      </div>
    }>
      <AdminSetupClient />
    </Suspense>
  );
}

