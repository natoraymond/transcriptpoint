import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const secret = process.env.PAYSTACK_LIVE_SECRET_KEY || process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return NextResponse.json({ error: "Paystack secret key is not configured" }, { status: 500 });
  }

  try {
    const response = await fetch("https://api.paystack.co/bank?country=nigeria&perPage=100", {
      headers: {
        Authorization: `Bearer ${secret.trim()}`,
      },
      cache: "no-store",
    });

    const data = await response.json();
    if (!response.ok || !data.status) {
      return NextResponse.json({ error: data.message || "Unable to fetch bank list" }, { status: 400 });
    }

    const banks = (data.data || []).map((b: { name: string; code: string; slug: string }) => ({
      name: b.name,
      code: b.code,
      slug: b.slug,
    }));

    return NextResponse.json({ banks }, { headers: { "Cache-Control": "public, s-maxage=86400" } });
  } catch (error) {
    console.error("Unable to retrieve banks list", error);
    return NextResponse.json({ error: "Failed to load bank list" }, { status: 500 });
  }
}

