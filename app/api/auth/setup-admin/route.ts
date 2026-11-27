import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { checkSameOrigin, createSession, hashPassword, recordActivity } from "../../../lib/auth";
import { getDatabase } from "../../../lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token") || "";

  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return NextResponse.json({ error: "Invalid setup token" }, { status: 400 });
  }

  try {
    const sql = getDatabase();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const [tokenRow] = await sql`
      SELECT t.user_id AS "userId", t.expires_at AS "expiresAt",
        u.email, u.full_name AS "fullName", u.role, u.referral_slug AS "referralSlug"
      FROM portal_email_verification_tokens t
      JOIN portal_users u ON u.id = t.user_id
      WHERE t.token_hash = ${tokenHash} AND t.expires_at > NOW()
      LIMIT 1
    `;

    if (!tokenRow) {
      return NextResponse.json({ error: "This invitation link has expired or has already been used." }, { status: 404 });
    }

    return NextResponse.json({
      valid: true,
      email: tokenRow.email,
      fullName: tokenRow.fullName,
      role: tokenRow.role,
      referralSlug: tokenRow.referralSlug,
    });
  } catch (error) {
    console.error("Unable to validate setup token", error);
    return NextResponse.json({ error: "Failed to validate invitation token" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });

  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const otp = typeof body.otp === "string" ? body.otp.trim() : "";
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const phoneNumber = typeof body.phoneNumber === "string" ? body.phoneNumber.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
    const referralSlug = typeof body.referralSlug === "string" ? body.referralSlug.toLowerCase().trim().replace(/[^a-z0-9-]/g, "") : "";
    const bankCode = typeof body.bankCode === "string" ? body.bankCode.trim() : "";
    const bankName = typeof body.bankName === "string" ? body.bankName.trim() : "";
    const accountNumber = typeof body.accountNumber === "string" ? body.accountNumber.trim() : "";
    const accountName = typeof body.accountName === "string" ? body.accountName.trim() : "";

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return NextResponse.json({ error: "Invalid or expired setup token" }, { status: 400 });
    }
    if (otp && !/^\d{6}$/.test(otp)) {
      return NextResponse.json({ error: "Please enter a valid 6-digit verification OTP code" }, { status: 400 });
    }
    if (!fullName || fullName.length < 2 || fullName.length > 120) {
      return NextResponse.json({ error: "Please enter your full name (2 - 120 characters)" }, { status: 400 });
    }
    if (password.length < 9 || password.length > 200) {
      return NextResponse.json({ error: "Password must be at least 9 characters" }, { status: 400 });
    }
    if (password !== confirmPassword) {
      return NextResponse.json({ error: "The passwords do not match" }, { status: 400 });
    }

    const sql = getDatabase();
    const tokenHash = createHash("sha256").update(token).digest("hex");

    const [tokenRow] = await sql`
      SELECT t.user_id AS "userId", u.email, u.role
      FROM portal_email_verification_tokens t
      JOIN portal_users u ON u.id = t.user_id
      WHERE t.token_hash = ${tokenHash} AND t.expires_at > NOW()
      LIMIT 1
    `;

    if (!tokenRow) {
      return NextResponse.json({ error: "This setup link has expired or has already been used." }, { status: 400 });
    }

    const userId = String(tokenRow.userId);
    const email = String(tokenRow.email);

    // If an OTP code was entered or exists for this user, verify it
    if (otp) {
      const otpHash = createHash("sha256").update(otp).digest("hex");
      const [otpRecord] = await sql`
        SELECT id, otp_hash AS "otpHash", expires_at AS "expiresAt", attempts
        FROM portal_email_otps
        WHERE email = ${email}
        ORDER BY expires_at DESC
        LIMIT 1
      `;
      if (otpRecord) {
        if (new Date(String(otpRecord.expiresAt)).getTime() <= Date.now()) {
          return NextResponse.json({ error: "The 6-digit OTP code has expired. Please contact Super Admin to resend your invite." }, { status: 400 });
        }
        if (Number(otpRecord.attempts) >= 5) {
          return NextResponse.json({ error: "Too many failed OTP attempts. Please contact Super Admin to resend your invite." }, { status: 429 });
        }
        if (otpRecord.otpHash !== otpHash) {
          await sql`UPDATE portal_email_otps SET attempts = attempts + 1 WHERE id = ${otpRecord.id}`;
          return NextResponse.json({ error: "Incorrect 6-digit OTP verification code. Please check your invitation email." }, { status: 400 });
        }
        // Invalidate OTP on match
        await sql`DELETE FROM portal_email_otps WHERE email = ${email}`;
      }
    }

    // Optional Paystack subaccount creation if bank details provided
    let subaccountCode: string | null = null;
    const paystackSecret = process.env.PAYSTACK_LIVE_SECRET_KEY || process.env.PAYSTACK_SECRET_KEY;

    if (bankCode && accountNumber && paystackSecret) {
      try {
        const subaccountRes = await fetch("https://api.paystack.co/subaccount", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${paystackSecret.trim()}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            business_name: fullName,
            settlement_bank: bankCode,
            account_number: accountNumber,
            percentage_charge: 5, // 5% retained by main platform, 95% sent to admin
            description: `TranscriptPoint Admin Subaccount - ${fullName}`,
            primary_contact_email: email,
            primary_contact_name: fullName,
            primary_contact_phone: phoneNumber || undefined,
          }),
        });

        const subaccountJson = await subaccountRes.json();
        if (subaccountRes.ok && subaccountJson.status && subaccountJson.data?.subaccount_code) {
          subaccountCode = subaccountJson.data.subaccount_code;
        } else {
          console.warn("Paystack subaccount creation notice:", subaccountJson?.message);
        }
      } catch (err) {
        console.error("Unable to create Paystack subaccount during admin onboarding:", err);
      }
    }

    const passwordHash = await hashPassword(password);
    const finalSlug = referralSlug || `${fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${randomUUID().slice(0, 4)}`;

    await sql`
      UPDATE portal_users
      SET full_name = ${fullName},
          phone_number = ${phoneNumber},
          password_hash = ${passwordHash},
          email_verified_at = NOW(),
          referral_slug = ${finalSlug},
          settlement_bank_code = ${bankCode || null},
          settlement_bank_name = ${bankName || null},
          settlement_account_number = ${accountNumber || null},
          settlement_account_name = ${accountName || null},
          paystack_subaccount_code = ${subaccountCode},
          updated_at = NOW()
      WHERE id = ${userId}
    `;

    // Invalidate token
    await sql`
      UPDATE portal_email_verification_tokens
      SET token_hash = ${`consumed:${tokenHash}:${randomUUID()}`}
      WHERE token_hash = ${tokenHash}
    `;

    await recordActivity(userId, "admin_setup_completed", { referralSlug: finalSlug, hasSubaccount: Boolean(subaccountCode) });
    await createSession(userId);

    return NextResponse.json({
      success: true,
      message: "Administrator account setup completed successfully!",
      referralSlug: finalSlug,
      hasSubaccount: Boolean(subaccountCode),
    });
  } catch (error) {
    console.error("Error setting up admin account:", error);
    return NextResponse.json({ error: "Failed to complete administrator setup" }, { status: 500 });
  }
}

