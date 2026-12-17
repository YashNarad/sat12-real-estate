import { NextResponse } from "next/server";
import { executePhoneReveal, resolvePhoneRevealVisitorHash } from "@/features/properties/contact-reveal";
import { isOfflineLocalDev } from "@/lib/supabase/config";
import { createServerClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export async function POST(
  request: Request,
  context: { params: Promise<{ propertyId: string }> },
) {
  const { propertyId } = await context.params;

  if (isOfflineLocalDev()) {
    return NextResponse.json(
      { ok: false, code: "UNAVAILABLE", message: "Contact reveal is unavailable in offline mode." },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }

  let authUserId: string | null = null;
  try {
    const serverClient = await createServerClient();
    const { data } = await serverClient.auth.getUser();
    authUserId = data.user?.id ?? null;
  } catch {
    authUserId = null;
  }

  const visitorHash = await resolvePhoneRevealVisitorHash(request.headers, authUserId);
  if (!visitorHash) {
    return NextResponse.json(
      { ok: false, code: "UNAVAILABLE", message: "Contact reveal is temporarily unavailable." },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }

  try {
    const serviceClient = createServiceRoleClient();
    const result = await executePhoneReveal({
      propertyId,
      visitorHash,
      client: serviceClient as unknown as Parameters<typeof executePhoneReveal>[0]["client"],
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, message: result.message },
        { status: result.status, headers: NO_CACHE_HEADERS },
      );
    }

    return NextResponse.json(
      {
        ok: true,
        contactName: result.contactName,
        contactPhone: result.contactPhone,
      },
      { status: 200, headers: NO_CACHE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { ok: false, code: "UNAVAILABLE", message: "Contact reveal is temporarily unavailable." },
      { status: 503, headers: NO_CACHE_HEADERS },
    );
  }
}
