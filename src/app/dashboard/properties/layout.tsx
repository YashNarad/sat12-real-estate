import { redirect } from "next/navigation";
import { connection } from "next/server";
import { OfflinePortalNotice } from "@/components/management/OfflinePortalNotice";
import { AuthorizationError, requireRole } from "@/features/auth/authorization";
import { isOfflineLocalDev } from "@/lib/supabase/config";

export default async function PropertiesLayout({ children }: { children: React.ReactNode }) {
  await connection();
  if (isOfflineLocalDev()) return <OfflinePortalNotice area="Property management" />;
  try { await requireRole(["owner_agent"]); }
  catch (error) { if (error instanceof AuthorizationError) redirect(error.code === "AUTH_REQUIRED" ? "/auth/login?next=%2Fdashboard%2Fproperties" : "/dashboard"); throw error; }
  return children;
}
