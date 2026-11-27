import { NextResponse } from "next/server";
import { requirePermission, userHasPermission } from "../../../lib/auth";
import { getDatabase } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const access = await requirePermission("dashboard.read");
  if (!access.user) return access.response;

  try {
    const sql = getDatabase();
    const canReadRequests = userHasPermission(access.user, "requests.read");
    const canReadPayments = userHasPermission(access.user, "payments.read");
    const isSuperAdmin = access.user.role === "super_admin";
    const currentAdminId = access.user.id;

    // Fetch dashboard stats safely
    const [statsRows, requestRows, paymentRows, monthlyRows, serviceRows, adminProfile] = await Promise.all([
      isSuperAdmin
        ? sql`
            SELECT COUNT(*) FILTER (WHERE ${canReadRequests})::int AS "totalRequests",
              COUNT(*) FILTER (WHERE status = 'pending' AND ${canReadRequests})::int AS "pendingRequests",
              COUNT(*) FILTER (WHERE status = 'completed' AND ${canReadRequests})::int AS "completedRequests",
              COALESCE(
                SUM(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0)
                FILTER (WHERE requests.payment_status = 'paid' AND ${canReadPayments}), 0
              )::numeric AS "paidRevenue"
            FROM transcript_requests requests
            LEFT JOIN transcript_options options ON options.value = requests.transcript_format
          `
        : sql`
            SELECT COUNT(*) FILTER (WHERE ${canReadRequests} AND requests.admin_id = ${currentAdminId})::int AS "totalRequests",
              COUNT(*) FILTER (WHERE status = 'pending' AND ${canReadRequests} AND requests.admin_id = ${currentAdminId})::int AS "pendingRequests",
              COUNT(*) FILTER (WHERE status = 'completed' AND ${canReadRequests} AND requests.admin_id = ${currentAdminId})::int AS "completedRequests",
              COALESCE(
                SUM(COALESCE(requests.admin_payout_kobo, 0)::numeric / 100.0)
                FILTER (WHERE requests.payment_status = 'paid' AND ${canReadPayments} AND requests.admin_id = ${currentAdminId}), 0
              )::numeric AS "paidRevenue"
            FROM transcript_requests requests
            LEFT JOIN transcript_options options ON options.value = requests.transcript_format
          `,
      canReadRequests
        ? isSuperAdmin
          ? sql`
              SELECT requests.id::text AS id,
                CONCAT_WS(' ', requests.first_name, NULLIF(requests.other_name, ''), requests.surname) AS student,
                requests.first_name AS "firstName", requests.other_name AS "otherName", requests.surname,
                requests.matriculation_number AS "matriculationNumber",
                requests.department,
                requests.email, requests.phone_number AS "phoneNumber",
                requests.campus, requests.recipient_institution AS institution,
                requests.recipient_address AS "recipientAddress",
                requests.receiver_email AS "receiverEmail",
                requests.delivery_method AS "deliveryMethod",
                requests.dhl_country AS "dhlCountry", requests.dhl_state AS "dhlState",
                requests.year_of_graduation AS "yearOfGraduation",
                requests.month_of_graduation AS "monthOfGraduation",
                requests.document_type AS "documentType",
                requests.attachments,
                options.label AS "transcriptType", requests.status,
                requests.payment_status AS "paymentStatus",
                requests.payment_reference AS "paymentReference",
                COALESCE(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0, 0)::numeric AS amount,
                (COALESCE(requests.admin_payout_kobo, 0)::numeric / 100.0) AS "adminPayout",
                (COALESCE(requests.platform_fee_kobo, 0)::numeric / 100.0) AS "platformFee",
                requests.created_at AS "createdAt"
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              ORDER BY requests.created_at DESC LIMIT 200
            `
          : sql`
              SELECT requests.id::text AS id,
                CONCAT_WS(' ', requests.first_name, NULLIF(requests.other_name, ''), requests.surname) AS student,
                requests.first_name AS "firstName", requests.other_name AS "otherName", requests.surname,
                requests.matriculation_number AS "matriculationNumber",
                requests.department,
                requests.email, requests.phone_number AS "phoneNumber",
                requests.campus, requests.recipient_institution AS institution,
                requests.recipient_address AS "recipientAddress",
                requests.receiver_email AS "receiverEmail",
                requests.delivery_method AS "deliveryMethod",
                requests.dhl_country AS "dhlCountry", requests.dhl_state AS "dhlState",
                requests.year_of_graduation AS "yearOfGraduation",
                requests.month_of_graduation AS "monthOfGraduation",
                requests.document_type AS "documentType",
                requests.attachments,
                options.label AS "transcriptType", requests.status,
                requests.payment_status AS "paymentStatus",
                requests.payment_reference AS "paymentReference",
                COALESCE(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0, 0)::numeric AS amount,
                (COALESCE(requests.admin_payout_kobo, 0)::numeric / 100.0) AS "adminPayout",
                (COALESCE(requests.platform_fee_kobo, 0)::numeric / 100.0) AS "platformFee",
                requests.created_at AS "createdAt"
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              WHERE requests.admin_id = ${currentAdminId}
              ORDER BY requests.created_at DESC LIMIT 200
            `
        : Promise.resolve([]),
      canReadPayments
        ? isSuperAdmin
          ? sql`
              SELECT requests.id::text AS id,
                COALESCE(requests.payment_reference, requests.reference_number, CONCAT('TP-', requests.id)) AS reference,
                CONCAT_WS(' ', requests.first_name, requests.surname) AS payer,
                COALESCE(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0, 0)::numeric AS amount,
                (COALESCE(requests.admin_payout_kobo, 0)::numeric / 100.0) AS "adminPayout",
                requests.delivery_method AS method, requests.payment_status AS status,
                requests.created_at AS "createdAt"
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              WHERE (requests.payment_reference IS NOT NULL OR requests.payment_status <> 'pending')
              ORDER BY requests.updated_at DESC LIMIT 100
            `
          : sql`
              SELECT requests.id::text AS id,
                COALESCE(requests.payment_reference, requests.reference_number, CONCAT('TP-', requests.id)) AS reference,
                CONCAT_WS(' ', requests.first_name, requests.surname) AS payer,
                COALESCE(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0, 0)::numeric AS amount,
                (COALESCE(requests.admin_payout_kobo, 0)::numeric / 100.0) AS "adminPayout",
                requests.delivery_method AS method, requests.payment_status AS status,
                requests.created_at AS "createdAt"
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              WHERE (requests.payment_reference IS NOT NULL OR requests.payment_status <> 'pending')
                AND requests.admin_id = ${currentAdminId}
              ORDER BY requests.updated_at DESC LIMIT 100
            `
        : Promise.resolve([]),
      canReadRequests
        ? isSuperAdmin
          ? sql`
              SELECT TO_CHAR(months.month, 'Mon') AS month,
                TO_CHAR(months.month, 'YYYY-MM') AS key,
                COUNT(requests.id)::int AS count
              FROM generate_series(date_trunc('month', NOW()) - INTERVAL '7 months', date_trunc('month', NOW()), INTERVAL '1 month') AS months(month)
              LEFT JOIN transcript_requests requests ON date_trunc('month', requests.created_at) = months.month
              GROUP BY months.month ORDER BY months.month
            `
          : sql`
              SELECT TO_CHAR(months.month, 'Mon') AS month,
                TO_CHAR(months.month, 'YYYY-MM') AS key,
                COUNT(requests.id)::int AS count
              FROM generate_series(date_trunc('month', NOW()) - INTERVAL '7 months', date_trunc('month', NOW()), INTERVAL '1 month') AS months(month)
              LEFT JOIN transcript_requests requests ON date_trunc('month', requests.created_at) = months.month AND requests.admin_id = ${currentAdminId}
              GROUP BY months.month ORDER BY months.month
            `
        : Promise.resolve([]),
      canReadRequests
        ? isSuperAdmin
          ? sql`
              SELECT COALESCE(options.category, 'Other') AS label, COUNT(requests.id)::int AS count,
                COALESCE(SUM(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0) FILTER (WHERE requests.payment_status = 'paid' AND ${canReadPayments}), 0)::numeric AS revenue
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              GROUP BY options.category ORDER BY count DESC
            `
          : sql`
              SELECT COALESCE(options.category, 'Other') AS label, COUNT(requests.id)::int AS count,
                COALESCE(SUM(options.amount_ngn + COALESCE(requests.dhl_delivery_price_kobo, 0) / 100.0) FILTER (WHERE requests.payment_status = 'paid' AND ${canReadPayments}), 0)::numeric AS revenue
              FROM transcript_requests requests
              LEFT JOIN transcript_options options ON options.value = requests.transcript_format
              WHERE requests.admin_id = ${currentAdminId}
              GROUP BY options.category ORDER BY count DESC
            `
        : Promise.resolve([]),
      sql`
        SELECT referral_slug AS "referralSlug",
          settlement_bank_name AS "settlementBankName",
          settlement_account_number AS "settlementAccountNumber",
          settlement_account_name AS "settlementAccountName",
          paystack_subaccount_code AS "paystackSubaccountCode",
          custom_pricing AS "customPricing"
        FROM portal_users WHERE id = ${currentAdminId} LIMIT 1
      `,
    ]);

    const stats = statsRows[0] ?? { totalRequests: 0, pendingRequests: 0, completedRequests: 0, paidRevenue: 0 };
    const adminDetails = adminProfile[0] || {};
    return NextResponse.json({
      stats: {
        totalRequests: Number(stats.totalRequests),
        pendingRequests: Number(stats.pendingRequests),
        completedRequests: Number(stats.completedRequests),
        paidRevenue: Number(stats.paidRevenue),
      },
      adminProfile: adminDetails,
      requests: requestRows,
      payments: paymentRows,
      monthly: monthlyRows.map((row) => ({ month: row.month, count: Number(row.count) })),
      services: serviceRows.map((row) => ({ label: row.label, count: Number(row.count), revenue: Number(row.revenue) })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Unable to load admin dashboard data", error);
    return NextResponse.json({ error: "Unable to load dashboard data" }, { status: 500 });
  }
}
