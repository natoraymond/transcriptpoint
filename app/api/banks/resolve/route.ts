import { NextResponse } from "next/server";
import { checkSameOrigin } from "../../../lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  const secret = process.env.PAYSTACK_LIVE_SECRET_KEY || process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: "Paystack secret key is not configured" }, { status: 500 });
  }

  try {
    const body = await request.json();
    const accountNumber = String(body.accountNumber || "").trim();
    const bankCode = String(body.bankCode || "").trim();

    if (!/^\d{10}$/.test(accountNumber)) {
      return NextResponse.json({ error: "Please enter a valid 10-digit Nigerian NUBAN account number" }, { status: 400 });
    }
    if (!bankCode) {
      return NextResponse.json({ error: "Select a valid bank" }, { status: 400 });
    }

    const response = await fetch(
      `https://api.paystack.co/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      {
        headers: {
          Authorization: `Bearer ${secret.trim()}`,
        },
        cache: "no-store",
      }
    );

    const data = await response.json();
    if (!response.ok || !data.status) {
      return NextResponse.json({ error: data.message || "Could not resolve bank account details. Verify the account number and bank." }, { status: 400 });
    }

    return NextResponse.json({
      accountName: data.data.account_name,
      accountNumber: data.data.account_number,
      bankId: data.data.bank_id,
    });
  } catch (error) {
    console.error("Unable to resolve bank account", error);
    return NextResponse.json({ error: "Failed to resolve account details with Paystack" }, { status: 500 });
  }
}

