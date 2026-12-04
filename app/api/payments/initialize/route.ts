import { NextResponse } from "next/server";
import { checkSameOrigin, getCurrentUser } from "../../../lib/auth";
import { getDatabase } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  let body: { requestId?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const requestId = typeof body.requestId === "string" ? body.requestId : String(body.requestId ?? "");
  if (!/^\d+$/.test(requestId)) {
    return NextResponse.json({ error: "A valid request ID is required" }, { status: 400 });
  }

  const paystackSecret = process.env.PAYSTACK_SECRET_KEY || process.env.PAYSTACK_LIVE_SECRET_KEY;
  if (!paystackSecret) {
    return NextResponse.json({ error: "Payment checkout is not configured" }, { status: 503 });
  }

  try {
    const sql = getDatabase();
    const [savedRequest] = await sql`
      SELECT id::text AS id, first_name AS "firstName", surname, email,
        transcript_format AS "transcriptFormat", delivery_method AS "deliveryMethod",
        dhl_delivery_price_kobo AS "dhlDeliveryPriceKobo", payment_status AS "paymentStatus",
        payment_reference AS "paymentReference", user_id AS "userId",
        admin_id AS "adminId", paystack_subaccount_code AS "paystackSubaccountCode"
      FROM transcript_requests
      WHERE id = ${requestId}
      LIMIT 1
    `;

    if (!savedRequest) {
      return NextResponse.json({ error: "Transcript request not found" }, { status: 404 });
    }

    const currentUser = await getCurrentUser();
    if (savedRequest.userId && (!currentUser || currentUser.id !== String(savedRequest.userId))) {
      return NextResponse.json({ error: "Unauthorized access to this transcript request" }, { status: 403 });
    }
    if (savedRequest.paymentStatus === "paid") {
      return NextResponse.json({ error: "This request has already been paid" }, { status: 409 });
    }
    if (savedRequest.paymentReference) {
      return NextResponse.json({ error: "A payment is already being confirmed for this request" }, { status: 409 });
    }

    const [transcriptOption] = await sql`
      SELECT amount_ngn AS amount
      FROM transcript_options
      WHERE value = ${String(savedRequest.transcriptFormat)}
      LIMIT 1
    `;
    if (!transcriptOption) {
      return NextResponse.json({ error: "The saved transcript service is invalid" }, { status: 400 });
    }

    let optionAmountNgn = Number(transcriptOption.amount);
    if (savedRequest.adminId) {
      const [adminUser] = await sql`
        SELECT custom_pricing AS "customPricing"
        FROM portal_users
        WHERE id = ${savedRequest.adminId}
        LIMIT 1
      `;
      const customPricing = (adminUser?.customPricing || {}) as Record<string, number>;
      if (typeof customPricing[String(savedRequest.transcriptFormat)] === "number") {
        optionAmountNgn = customPricing[String(savedRequest.transcriptFormat)];
      }
    }

    const dhlFeeKobo = savedRequest.deliveryMethod === "dhl"
      ? Number(savedRequest.dhlDeliveryPriceKobo || 0)
      : 0;
    const amountKobo = (optionAmountNgn * 100) + dhlFeeKobo;
    if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
      return NextResponse.json({ error: "The payment amount for this request is invalid" }, { status: 400 });
    }

    const appUrl = new URL(process.env.APP_URL || new URL(request.url).origin);
    const callbackUrl = new URL("/payment", appUrl);
    callbackUrl.searchParams.set("requestId", requestId);

    const paystackPayload: Record<string, unknown> = {
      email: String(savedRequest.email),
      amount: amountKobo,
      currency: "NGN",
      callback_url: callbackUrl.toString(),
      metadata: { requestId },
    };
    if (savedRequest.paystackSubaccountCode) {
      paystackPayload.subaccount = savedRequest.paystackSubaccountCode;
      paystackPayload.bearer = "account";
    }

    const response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(paystackPayload),
      cache: "no-store",
    });
    const result = await response.json() as {
      status?: boolean;
      message?: string;
      data?: { authorization_url?: string };
    };
    const authorizationUrl = result.data?.authorization_url;
    if (!response.ok || !result.status || !authorizationUrl) {
      console.error("Paystack checkout initialization failed", response.status);
      return NextResponse.json({ error: "Unable to start secure payment checkout" }, { status: 502 });
    }

    const checkoutUrl = new URL(authorizationUrl);
    if (checkoutUrl.protocol !== "https:" || !checkoutUrl.hostname.endsWith(".paystack.com")) {
      console.error("Paystack returned an unexpected checkout URL");
      return NextResponse.json({ error: "Unable to start secure payment checkout" }, { status: 502 });
    }

    return NextResponse.json({ authorizationUrl: checkoutUrl.toString() }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Unable to initialize Paystack checkout", error);
    return NextResponse.json({ error: "Unable to start secure payment checkout" }, { status: 500 });
  }
}