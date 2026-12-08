import { redirect } from "next/navigation";
import { OfflinePortalNotice } from "@/components/management/OfflinePortalNotice";
import { AuthorizationError, requireRole } from "@/features/auth/authorization";
import { isOfflineLocalDev } from "@/lib/supabase/config";

export default async function EnquiriesLayout({ children }: { children: React.ReactNode }) {
  if (isOfflineLocalDev()) return <OfflinePortalNotice area="Owner buyer enquiries" />;
  try { await requireRole(["owner_agent"]); }
  catch (error) {
    if (error instanceof AuthorizationError) redirect(error.code === "AUTH_REQUIRED" ? "/auth/login?next=%2Fdashboard%2Fenquiries" : "/dashboard");
    throw error;
  }
  return children;
}
