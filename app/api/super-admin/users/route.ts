import { NextResponse } from "next/server";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { adminPermissions, checkSameOrigin, ensureAuthSchema, hashPassword, normalizeEmail, recordActivity, requireSuperAdmin } from "../../../lib/auth";
import { getDatabase } from "../../../lib/db";
import { Resend } from "resend";

const validRoles = new Set(["user", "admin", "super_admin"]);
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const defaultAdminPermissions = [
  "dashboard.read",
  "requests.read",
  "requests.update",
  "payments.read",
  "users.read",
  "users.update",
] as const;

export async function GET() {
  const access = await requireSuperAdmin();
  if (!access.user) return access.response;
  try {
    const sql = getDatabase();

    // Generate unique referral slugs for admins that don't have one
    await sql`
      UPDATE portal_users
      SET referral_slug = LOWER(REGEXP_REPLACE(CONCAT(COALESCE(NULLIF(TRIM(full_name), ''), SPLIT_PART(email, '@', 1)), '-', SUBSTRING(id::text, 1, 4)), '[^a-zA-Z0-9]+', '-', 'g'))
      WHERE role IN ('admin', 'super_admin') AND (referral_slug IS NULL OR referral_slug = '')
    `;

    const users = await sql`
      SELECT id, email, full_name AS "fullName", phone_number AS "phoneNumber",
        role, permissions, is_active AS "isActive", avatar_url AS "avatarUrl",
        referral_slug AS "referralSlug",
        settlement_bank_name AS "settlementBankName",
        settlement_account_number AS "settlementAccountNumber",
        settlement_account_name AS "settlementAccountName",
        paystack_subaccount_code AS "paystackSubaccountCode",
        custom_pricing AS "customPricing",
        created_at AS "createdAt",
        (SELECT MAX(created_at) FROM portal_activity activity WHERE activity.user_id = portal_users.id) AS "lastActivityAt",
        (SELECT COUNT(*)::int FROM transcript_requests tr WHERE tr.admin_id = portal_users.id) AS "referredRequestsCount",
        (SELECT COALESCE(SUM(tr.admin_payout_kobo), 0)::numeric / 100 FROM transcript_requests tr WHERE tr.admin_id = portal_users.id AND tr.payment_status = 'paid') AS "adminRevenuePaid",
        (SELECT COALESCE(SUM(tr.platform_fee_kobo), 0)::numeric / 100 FROM transcript_requests tr WHERE tr.admin_id = portal_users.id AND tr.payment_status = 'paid') AS "platformCommissionPaid"
      FROM portal_users ORDER BY created_at DESC LIMIT 500
    `;
    return NextResponse.json({ users }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Unable to load portal user management data", error);
    return NextResponse.json({ error: "Unable to load user management data" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const access = await requireSuperAdmin();
  if (!access.user) return access.response;

  try {
    const body = (await request.json()) as { email?: unknown; fullName?: unknown; password?: unknown; role?: unknown; permissions?: unknown };
    const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role = typeof body.role === "string" ? body.role : "user";
    const permissions = Array.isArray(body.permissions)
      ? body.permissions.filter((item): item is typeof adminPermissions[number] => adminPermissions.includes(item as typeof adminPermissions[number]))
      : role === "admin"
        ? [...defaultAdminPermissions]
        : [];

    if (!emailPattern.test(email) || email.length > 254 || !validRoles.has(role)) {
      return NextResponse.json({ error: "Provide a valid email and role." }, { status: 400 });
    }

    const resendApiKey = process.env.RESEND_API_KEY;
    const emailFrom = process.env.EMAIL_FROM;
    const appUrlValue = process.env.APP_URL;
    let invitationOrigin: URL | null = null;
    try {
      if (appUrlValue) invitationOrigin = new URL(appUrlValue);
      else {
        const headerOrigin = request.headers.get("origin") || request.headers.get("host");
        if (headerOrigin) invitationOrigin = new URL(headerOrigin.startsWith("http") ? headerOrigin : `https://${headerOrigin}`);
      }
    } catch {
      invitationOrigin = null;
    }
    const isAllowedInvitationOrigin = invitationOrigin?.protocol === "https:" || (invitationOrigin?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(invitationOrigin.hostname));
    const hasEmailService = Boolean(resendApiKey && emailFrom && isAllowedInvitationOrigin);

    const sql = getDatabase();

    // Generate unique referral slug for admin
    let baseSlug = (fullName || email.split("@")[0] || "admin")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    if (!baseSlug) baseSlug = "admin";
    const randomSuffix = randomBytes(2).toString("hex");
    const referralSlug = role === "admin" ? `${baseSlug}-${randomSuffix}` : null;

    // For Admin role: Send invitation email with 6-digit OTP so admin can verify email, change password & complete profile
    if (role === "admin" || !password) {
      const temporaryPassword = randomBytes(32).toString("base64url");
      const passwordHash = await hashPassword(temporaryPassword);
      const displayName = fullName || email.split("@")[0];

      const [created] = await sql`
        INSERT INTO portal_users (email, full_name, password_hash, role, permissions, is_active, referral_slug)
        VALUES (${email}, ${displayName}, ${passwordHash}, ${role}, ${JSON.stringify(permissions)}::jsonb, TRUE, ${referralSlug})
        ON CONFLICT (email) DO NOTHING
        RETURNING id, email, full_name AS "fullName", role, referral_slug AS "referralSlug"
      `;
      if (!created) return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
      await recordActivity(access.user.id, "user_created", { targetUserId: String(created.id), role, referralSlug });

      // Generate a secure 6-digit OTP code (100000 - 999999) for password setup / email verification
      const otpCode = randomInt(100000, 1000000).toString();
      const otpHash = createHash("sha256").update(otpCode).digest("hex");

      await sql`DELETE FROM portal_email_otps WHERE email = ${email}`;
      await sql`
        INSERT INTO portal_email_otps (email, otp_hash, user_id, purpose, expires_at)
        VALUES (${email}, ${otpHash}, ${created.id}, 'admin_setup', NOW() + INTERVAL '72 hours')
      `;

      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      await sql`INSERT INTO portal_email_verification_tokens (token_hash, user_id, purpose, expires_at) VALUES (${tokenHash}, ${created.id}, 'setup', NOW() + INTERVAL '72 hours')`;

      const baseUrl = invitationOrigin ? invitationOrigin.origin : (process.env.APP_URL || "http://localhost:3000");
      const setupUrl = `${baseUrl}/setup-admin?token=${rawToken}&email=${encodeURIComponent(email)}`;
      const uniquePortalUrl = referralSlug ? `${baseUrl}/r/${referralSlug}` : null;

      let emailSent = false;
      let emailDeliveryError: string | null = null;
      let emailServiceConfigured = Boolean(resendApiKey && emailFrom);

      if (hasEmailService) {
        try {
          const resend = new Resend(resendApiKey!);
          const resendResponse = await resend.emails.send({
            from: emailFrom!,
            to: email,
            subject: `${otpCode} is your TranscriptPoint Administrator Setup Code & Password OTP`,
            text: `Hello ${displayName},\n\nYou have been appointed as an Administrator on TranscriptPoint by the Super Administrator.\n\nYour Unique 6-Digit Password & Setup OTP:\n${otpCode}\n\nYour Unique Student Request Portal URL:\n${uniquePortalUrl || `${baseUrl}/request`}\n\nPlease click the link below to verify your account, enter your 6-digit OTP, choose your secure password, and configure your payment/profile details:\n\n${setupUrl}\n\nThis verification code and invitation link expires in 72 hours.\n\nBest regards,\nTranscriptPoint Administration`,
            html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
              <div style="margin-bottom: 20px;">
                <span style="font-size: 20px; font-weight: bold; color: #0f172a;">Transcript<span style="color: #2563eb;">Point</span></span>
                <span style="display: inline-block; margin-left: 8px; padding: 2px 8px; background-color: #dbeafe; color: #1e40af; border-radius: 9999px; font-size: 11px; font-weight: 600; text-transform: uppercase;">Admin Access</span>
              </div>
              <h2 style="font-size: 20px; color: #0f172a; margin-bottom: 12px;">Set up your Administrator Account &amp; Password</h2>
              <p style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 16px;">
                Hello <strong>${displayName}</strong>,<br/>
                The Super Administrator has added you to the <strong>Administrator</strong> role on TranscriptPoint.
              </p>

              <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 20px;">
                <p style="font-size: 11px; font-weight: 700; color: #1e40af; text-transform: uppercase; margin: 0 0 6px 0; letter-spacing: 0.1em;">
                  Your 6-Digit Setup &amp; Password OTP
                </p>
                <p style="font-size: 32px; font-family: monospace; font-weight: 800; color: #1e3a8a; letter-spacing: 6px; margin: 0;">
                  ${otpCode}
                </p>
                <p style="font-size: 11px; color: #64748b; margin: 6px 0 0 0;">
                  Use this OTP to authenticate and choose your password. Valid for 72 hours.
                </p>
              </div>

              ${uniquePortalUrl ? `
              <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin-bottom: 20px;">
                <p style="font-size: 11px; font-weight: 700; color: #166534; text-transform: uppercase; margin: 0 0 4px 0;">
                  ⭐ Your Unique Customer &amp; Alumni Portal URL
                </p>
                <p style="font-size: 13px; color: #15803d; margin: 0 0 10px 0;">
                  Share this unique link with students and alumni who want to apply for transcripts. All payments made through this link enter your dashboard with a 95% payout split:
                </p>
                <a href="${uniquePortalUrl}" style="display: inline-block; font-size: 13px; font-family: monospace; font-weight: bold; color: #166534; background-color: #ffffff; padding: 8px 14px; border: 1px solid #86efac; border-radius: 8px; word-break: break-all; text-decoration: none;">
                  ${uniquePortalUrl} ↗
                </a>
              </div>
              ` : ""}

              <p style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 24px;">
                Click the button below to verify your 6-digit OTP, choose your password, and activate your personal student request portal:
              </p>
              <div style="margin-bottom: 28px;">
                <a href="${setupUrl}" style="display: inline-block; padding: 12px 28px; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 10px;">
                  Enter OTP &amp; Choose Password →
                </a>
              </div>
              <p style="font-size: 12px; color: #94a3b8; line-height: 1.5; margin-bottom: 8px;">
                Or copy and paste this setup link in your browser:<br/>
                <a href="${setupUrl}" style="color: #2563eb; word-break: break-all;">${setupUrl}</a>
              </p>
              <p style="font-size: 11px; color: #94a3b8; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                This invitation link and OTP code are valid for 72 hours.
              </p>
            </div>
          `,
          });

          if (resendResponse.error) {
            console.error("Resend delivery failed:", resendResponse.error);
            emailDeliveryError = resendResponse.error.message || "Email provider returned an error";
          } else {
            emailSent = true;
          }
        } catch (emailError) {
          console.error("Unable to send new account invitation", emailError);
          emailDeliveryError = emailError instanceof Error ? emailError.message : "Failed to dispatch email";
        }
      } else {
        if (!resendApiKey || !emailFrom) {
          emailDeliveryError = "RESEND_API_KEY and EMAIL_FROM are not configured in environment variables (.env).";
        } else if (!isAllowedInvitationOrigin) {
          emailDeliveryError = "Invitation request origin is not allowed or invalid.";
        }
        console.log(`[LOCAL DEV INVITATION] Admin setup OTP for ${email}: ${otpCode}`);
        console.log(`[LOCAL DEV INVITATION] Admin setup URL for ${email}: ${setupUrl}`);
        if (uniquePortalUrl) console.log(`[LOCAL DEV INVITATION] Admin Unique Portal URL for ${email}: ${uniquePortalUrl}`);
      }

      return NextResponse.json({
        message: emailSent
          ? `Admin invitation with 6-digit OTP sent to ${email}.`
          : `Admin account created! 6-digit OTP & setup link ready for ${email}.`,
        user: {
          ...created,
          invited: true,
          otpCode,
          setupUrl,
          uniquePortalUrl,
          emailSent,
          emailServiceConfigured,
          emailDeliveryError,
        },
      }, { status: 201 });
    }

    // Direct password creation flow (e.g. for standard test users or when direct password specified)
    if (password.length < 9 || password.length > 200) {
      return NextResponse.json({ error: "Password must be between 9 and 200 characters" }, { status: 400 });
    }
    const passwordHash = await hashPassword(password);
    const [created] = await sql`
      INSERT INTO portal_users (email, full_name, password_hash, role, permissions, is_active, email_verified_at, referral_slug)
      VALUES (${email}, ${fullName || email.split("@")[0]}, ${passwordHash}, ${role}, ${JSON.stringify(permissions)}::jsonb, TRUE, NOW(), ${referralSlug})
      ON CONFLICT (email) DO NOTHING
      RETURNING id, email, full_name AS "fullName", role, permissions, is_active AS "isActive", created_at AS "createdAt", referral_slug AS "referralSlug"
    `;
    if (!created) return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
    await recordActivity(access.user.id, "user_created", { targetUserId: String(created.id), role, directAccess: true });
    return NextResponse.json({
      message: `${role.replace("_", " ")} account created successfully.`,
      user: { ...created, invited: false },
    }, { status: 201 });
  } catch (error) {
    console.error("Unable to create portal account", error);
    return NextResponse.json({ error: "Unable to create account" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const access = await requireSuperAdmin();
  if (!access.user) return access.response;

  try {
    const body = (await request.json()) as {
      action?: unknown;
      userId?: unknown;
      role?: unknown;
      permissions?: unknown;
      isActive?: unknown;
    };
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!/^[0-9a-f-]{36}$/i.test(userId)) {
      return NextResponse.json({ error: "Provide a valid user ID" }, { status: 400 });
    }

    const sql = getDatabase();

    // Check if action is to send/resend admin password setup invitation email
    if (body.action === "send_invite") {
      const [targetUser] = await sql`
        SELECT id, email, full_name AS "fullName", role, referral_slug AS "referralSlug"
        FROM portal_users WHERE id = ${userId}
      `;
      if (!targetUser) return NextResponse.json({ error: "User not found" }, { status: 404 });
      if (targetUser.role !== "admin") {
        return NextResponse.json({ error: "Password invite can only be sent to an Administrator account" }, { status: 400 });
      }

      // Generate a secure 6-digit OTP code (100000 - 999999) for password setup
      const otpCode = randomInt(100000, 1000000).toString();
      const otpHash = createHash("sha256").update(otpCode).digest("hex");

      await sql`DELETE FROM portal_email_otps WHERE email = ${targetUser.email}`;
      await sql`
        INSERT INTO portal_email_otps (email, otp_hash, user_id, purpose, expires_at)
        VALUES (${targetUser.email}, ${otpHash}, ${targetUser.id}, 'admin_setup', NOW() + INTERVAL '72 hours')
      `;

      // Generate unique token
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      await sql`INSERT INTO portal_email_verification_tokens (token_hash, user_id, purpose, expires_at) VALUES (${tokenHash}, ${targetUser.id}, 'setup', NOW() + INTERVAL '72 hours')`;

      const resendApiKey = process.env.RESEND_API_KEY;
      const emailFrom = process.env.EMAIL_FROM;
      const appUrlValue = process.env.APP_URL;
      let invitationOrigin: URL | null = null;
      try {
        if (appUrlValue) invitationOrigin = new URL(appUrlValue);
        else {
          const headerOrigin = request.headers.get("origin") || request.headers.get("host");
          if (headerOrigin) invitationOrigin = new URL(headerOrigin.startsWith("http") ? headerOrigin : `https://${headerOrigin}`);
        }
      } catch {
        invitationOrigin = null;
      }
      const isAllowedInvitationOrigin = invitationOrigin?.protocol === "https:" || (invitationOrigin?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(invitationOrigin.hostname));
      const hasEmailService = Boolean(resendApiKey && emailFrom && isAllowedInvitationOrigin);

      const baseUrl = invitationOrigin ? invitationOrigin.origin : (process.env.APP_URL || "http://localhost:3000");
      const setupUrl = `${baseUrl}/setup-admin?token=${rawToken}&email=${encodeURIComponent(targetUser.email)}`;
      const uniquePortalUrl = targetUser.referralSlug ? `${baseUrl}/r/${targetUser.referralSlug}` : null;
      const displayName = targetUser.fullName || targetUser.email.split("@")[0];

      let emailSent = false;
      let emailDeliveryError: string | null = null;
      let emailServiceConfigured = Boolean(resendApiKey && emailFrom);

      if (hasEmailService) {
        try {
          const resend = new Resend(resendApiKey!);
          const resendResponse = await resend.emails.send({
            from: emailFrom!,
            to: targetUser.email,
            subject: `${otpCode} is your TranscriptPoint Administrator Setup Code & Password OTP`,
            text: `Hello ${displayName},\n\nYou have been invited by the Super Administrator to set up your password and administrator profile on TranscriptPoint.\n\nYour Unique 6-Digit Password & Setup OTP:\n${otpCode}\n\nYour Unique Student Request Portal URL:\n${uniquePortalUrl || `${baseUrl}/request`}\n\nPlease click the link below to choose your password:\n\n${setupUrl}\n\nThis invitation link and OTP code expire in 72 hours.\n\nBest regards,\nTranscriptPoint Administration`,
            html: `
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
                <div style="margin-bottom: 20px;">
                  <span style="font-size: 20px; font-weight: bold; color: #0f172a;">Transcript<span style="color: #2563eb;">Point</span></span>
                  <span style="display: inline-block; margin-left: 8px; padding: 2px 8px; background-color: #dbeafe; color: #1e40af; border-radius: 9999px; font-size: 11px; font-weight: 600; text-transform: uppercase;">Admin Invite</span>
                </div>
                <h2 style="font-size: 20px; color: #0f172a; margin-bottom: 12px;">Choose your Administrator Password</h2>
                <p style="font-size: 14px; line-height: 1.6; color: #475569; margin-bottom: 16px;">
                  Hello <strong>${displayName}</strong>,<br/>
                  The Super Administrator has sent you an invitation to choose your password and set up your TranscriptPoint Administrator account.
                </p>

                <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 20px;">
                  <p style="font-size: 11px; font-weight: 700; color: #1e40af; text-transform: uppercase; margin: 0 0 6px 0; letter-spacing: 0.1em;">
                    Your 6-Digit Setup &amp; Password OTP
                  </p>
                  <p style="font-size: 32px; font-family: monospace; font-weight: 800; color: #1e3a8a; letter-spacing: 6px; margin: 0;">
                    ${otpCode}
                  </p>
                  <p style="font-size: 11px; color: #64748b; margin: 6px 0 0 0;">
                    Enter this OTP code to authenticate and choose your password. Valid for 72 hours.
                  </p>
                </div>

                ${uniquePortalUrl ? `
                <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin-bottom: 20px;">
                  <p style="font-size: 11px; font-weight: 700; color: #166534; text-transform: uppercase; margin: 0 0 4px 0;">
                    ⭐ Your Unique Customer &amp; Alumni Portal URL
                  </p>
                  <p style="font-size: 13px; color: #15803d; margin: 0 0 10px 0;">
                    Share this unique link with students and alumni who want to apply for transcripts. All payments made through this link enter your dashboard with a 95% payout split:
                  </p>
                  <a href="${uniquePortalUrl}" style="display: inline-block; font-size: 13px; font-family: monospace; font-weight: bold; color: #166534; background-color: #ffffff; padding: 8px 14px; border: 1px solid #86efac; border-radius: 8px; word-break: break-all; text-decoration: none;">
                    ${uniquePortalUrl} ↗
                  </a>
                </div>
                ` : ""}

                <div style="margin-bottom: 28px;">
                  <a href="${setupUrl}" style="display: inline-block; padding: 12px 28px; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 10px;">
                    Enter OTP &amp; Choose Password →
                  </a>
                </div>
                <p style="font-size: 12px; color: #94a3b8; line-height: 1.5; margin-bottom: 8px;">
                  Or copy and paste this link in your browser:<br/>
                  <a href="${setupUrl}" style="color: #2563eb; word-break: break-all;">${setupUrl}</a>
                </p>
                <p style="font-size: 11px; color: #94a3b8; margin-top: 24px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                  This invitation link and OTP code are valid for 72 hours.
                </p>
              </div>
            `,
          });

          if (resendResponse.error) {
            console.error("Resend delivery failed:", resendResponse.error);
            emailDeliveryError = resendResponse.error.message || "Email provider returned an error";
          } else {
            emailSent = true;
          }
        } catch (emailErr) {
          console.error("Unable to dispatch admin invite email", emailErr);
          emailDeliveryError = emailErr instanceof Error ? emailErr.message : "Failed to dispatch email";
        }
      } else {
        if (!resendApiKey || !emailFrom) {
          emailDeliveryError = "RESEND_API_KEY and EMAIL_FROM are not configured in environment variables (.env).";
        } else if (!isAllowedInvitationOrigin) {
          emailDeliveryError = "Invitation request origin is not allowed or invalid.";
        }
        console.log(`[LOCAL DEV INVITATION] Admin setup OTP for ${targetUser.email}: ${otpCode}`);
        console.log(`[LOCAL DEV INVITATION] Admin setup URL for ${targetUser.email}: ${setupUrl}`);
        if (uniquePortalUrl) console.log(`[LOCAL DEV INVITATION] Admin Unique Portal URL for ${targetUser.email}: ${uniquePortalUrl}`);
      }

      await recordActivity(access.user.id, "admin_invite_sent", { targetUserId: targetUser.id, email: targetUser.email });

      return NextResponse.json({
        success: true,
        emailSent,
        emailServiceConfigured,
        emailDeliveryError,
        otpCode,
        setupUrl,
        uniquePortalUrl,
        message: emailSent
          ? `Invitation email with 6-digit OTP successfully sent to ${targetUser.email}.`
          : `Setup 6-digit OTP & links generated for ${targetUser.email}.`,
      });
    }

    if (body.role !== undefined && (typeof body.role !== "string" || !validRoles.has(body.role))) {
      return NextResponse.json({ error: "Provide a valid role" }, { status: 400 });
    }

    const permissions = Array.isArray(body.permissions)
      ? body.permissions.filter((item): item is typeof adminPermissions[number] => adminPermissions.includes(item as typeof adminPermissions[number]))
      : undefined;

    // Optional direct password change by Super Admin
    const rawNewPassword = typeof (body as { newPassword?: unknown }).newPassword === "string" ? (body as { newPassword?: string }).newPassword! : "";
    let updatedPasswordHash: string | null = null;
    if (rawNewPassword) {
      if (rawNewPassword.length < 9 || rawNewPassword.length > 200) {
        return NextResponse.json({ error: "Password must be at least 9 characters long" }, { status: 400 });
      }
      updatedPasswordHash = await hashPassword(rawNewPassword);
    }

    const rawCustomPricing = (body as { customPricing?: unknown }).customPricing;
    const customPricingJson = rawCustomPricing && typeof rawCustomPricing === "object"
      ? JSON.stringify(rawCustomPricing)
      : null;

    const [updated] = await sql`
      UPDATE portal_users
      SET role = COALESCE(${body.role ? String(body.role) : null}, role),
          permissions = COALESCE(${permissions ? JSON.stringify(permissions) : null}::jsonb, permissions),
          is_active = COALESCE(${typeof body.isActive === "boolean" ? body.isActive : null}, is_active),
          full_name = COALESCE(${typeof (body as { fullName?: unknown }).fullName === "string" && (body as { fullName?: string }).fullName!.trim() ? (body as { fullName?: string }).fullName!.trim() : null}, full_name),
          phone_number = COALESCE(${typeof (body as { phoneNumber?: unknown }).phoneNumber === "string" ? (body as { phoneNumber?: string }).phoneNumber!.trim() : null}, phone_number),
          referral_slug = COALESCE(${typeof (body as { referralSlug?: unknown }).referralSlug === "string" && (body as { referralSlug?: string }).referralSlug!.trim() ? (body as { referralSlug?: string }).referralSlug!.trim().toLowerCase() : null}, referral_slug),
          custom_pricing = COALESCE(${customPricingJson}::jsonb, custom_pricing),
          password_hash = COALESCE(${updatedPasswordHash}, password_hash),
          updated_at = NOW()
      WHERE id = ${userId}
      RETURNING id, email, full_name AS "fullName", phone_number AS "phoneNumber", role, permissions, is_active AS "isActive", referral_slug AS "referralSlug", custom_pricing AS "customPricing"
    `;
    if (!updated) return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (body.isActive === false || updatedPasswordHash) await sql`DELETE FROM portal_sessions WHERE user_id = ${userId}`;
    await recordActivity(access.user.id, "user_access_updated", { targetUserId: userId, role: body.role, permissions, isActive: body.isActive, passwordUpdated: Boolean(updatedPasswordHash) });
    return NextResponse.json({ user: updated, passwordUpdated: Boolean(updatedPasswordHash) });
  } catch (error) {
    console.error("Unable to update user access", error);
    return NextResponse.json({ error: "Unable to update access" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const access = await requireSuperAdmin();
  if (!access.user) return access.response;

  try {
    const url = new URL(request.url);
    const userId = url.searchParams.get("userId");
    if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) {
      return NextResponse.json({ error: "Provide a valid user ID" }, { status: 400 });
    }

    // Safety guard: Super Admin cannot delete their own active account
    if (userId === access.user.id) {
      return NextResponse.json({ error: "You cannot delete your own Super Admin account" }, { status: 400 });
    }

    const sql = getDatabase();
    const [target] = await sql`
      SELECT id, email, role, full_name AS "fullName" FROM portal_users WHERE id = ${userId}
    `;
    if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

    // Clean up dependent sessions and tokens first
    await sql`DELETE FROM portal_sessions WHERE user_id = ${userId}`;
    await sql`DELETE FROM portal_email_verification_tokens WHERE user_id = ${userId}`;
    await sql`DELETE FROM portal_activity WHERE user_id = ${userId}`;

    // Disassociate admin_id on requests to preserve transcript request records
    await sql`UPDATE transcript_requests SET admin_id = NULL WHERE admin_id = ${userId}`;

    // Delete user record
    await sql`DELETE FROM portal_users WHERE id = ${userId}`;

    await recordActivity(access.user.id, "user_deleted", { deletedUserId: userId, email: target.email, role: target.role });

    return NextResponse.json({
      success: true,
      message: `Account for ${target.email} was permanently deleted.`,
    });
  } catch (error) {
    console.error("Unable to delete user account", error);
    return NextResponse.json({ error: "Unable to delete user account" }, { status: 500 });
  }
}
