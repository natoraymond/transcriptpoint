import { NextResponse } from "next/server";
import { getDatabase } from "../../../../lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const cleanSlug = String(slug || "").toLowerCase().trim();

    const sql = getDatabase();
    const [admin] = await sql`
      SELECT id, full_name AS "fullName", email, referral_slug AS "referralSlug",
        settlement_bank_name AS "settlementBankName",
        settlement_account_number AS "settlementAccountNumber",
        settlement_account_name AS "settlementAccountName",
        paystack_subaccount_code AS "paystackSubaccountCode",
        custom_pricing AS "customPricing",
        is_active AS "isActive"
      FROM portal_users
      WHERE (referral_slug = ${cleanSlug} OR id::text = ${cleanSlug}) AND role IN ('admin', 'super_admin')
      LIMIT 1
    `;

    if (!admin || !admin.isActive) {
      return NextResponse.json({ error: "Administrator referral link not found or inactive" }, { status: 404 });
    }

    return NextResponse.json({
      admin: {
        id: admin.id,
        fullName: admin.fullName,
        referralSlug: admin.referralSlug,
        settlementBankName: admin.settlementBankName,
        settlementAccountNumber: admin.settlementAccountNumber,
        settlementAccountName: admin.settlementAccountName,
        hasSubaccount: Boolean(admin.paystackSubaccountCode),
        customPricing: admin.customPricing || {},
      },
    });
  } catch (error) {
    console.error("Unable to resolve admin referral link", error);
    return NextResponse.json({ error: "Failed to resolve administrator referral link" }, { status: 500 });
  }
}

