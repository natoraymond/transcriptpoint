import { NextResponse } from "next/server";
import { checkSameOrigin, createSession, recordActivity, requireSuperAdmin } from "../../../lib/auth";
import { getDatabase } from "../../../lib/db";

export async function POST(request: Request) {
  if (!checkSameOrigin(request)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const access = await requireSuperAdmin();
  if (!access.user) return access.response;

  try {
    const body = (await request.json()) as { userId?: unknown };
    const userId = typeof body.userId === "string" ? body.userId : "";
    if (!/^[0-9a-f-]{36}$/i.test(userId)) {
      return NextResponse.json({ error: "Valid user ID required" }, { status: 400 });
    }

    const sql = getDatabase();
    const [targetUser] = await sql`
      SELECT id, email, full_name AS "fullName", role, is_active AS "isActive"
      FROM portal_users WHERE id = ${userId}
    `;

    if (!targetUser || !targetUser.isActive) {
      return NextResponse.json({ error: "Target user account not found or suspended" }, { status: 404 });
    }

    // Create session directly as target admin
    await createSession(String(targetUser.id));
    await recordActivity(access.user.id, "super_admin_view_as_admin", {
      targetUserId: targetUser.id,
      targetEmail: targetUser.email,
    });

    return NextResponse.json({
      success: true,
      message: `Now viewing dashboard as ${targetUser.fullName || targetUser.email}`,
      targetUser: {
        id: targetUser.id,
        email: targetUser.email,
        fullName: targetUser.fullName,
        role: targetUser.role,
      },
    });
  } catch (error) {
    console.error("Failed to switch view to admin:", error);
    return NextResponse.json({ error: "Unable to switch view" }, { status: 500 });
  }
}

