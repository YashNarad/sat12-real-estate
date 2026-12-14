"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";

import { moderateListing, type ListingModerationActionState } from "@/app/actions/moderation";
import type { RevisionStatus } from "@/types/managed-property";

const initialState: ListingModerationActionState = { ok: false, message: "" };

function ModerationForm({ children, intent, propertyId, revisionId }: { children: React.ReactNode; intent: string; propertyId: string; revisionId: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(moderateListing, initialState);
  useEffect(() => {
    if (state.ok) router.refresh();
  }, [router, state.ok]);
  return <form action={action} className="rounded-xl border border-zinc-200 bg-white p-5"><input name="intent" type="hidden" value={intent} /><input name="propertyId" type="hidden" value={propertyId} /><input name="revisionId" type="hidden" value={revisionId} />{children}{state.message ? <p aria-live="polite" className={`mt-3 text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`} role={state.ok ? "status" : "alert"}>{state.message}</p> : null}<button className="mt-4 min-h-11 rounded-lg bg-[var(--sat-red)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60" disabled={pending || state.ok} type="submit">{pending ? "Working…" : state.ok ? "Completed" : intent === "approve" ? "Approve listing" : intent === "reject" ? "Reject listing" : intent === "publish" ? "Publish listing" : intent === "archive" ? "Archive property" : intent === "restore" ? "Restore property" : "Update badge"}</button></form>;
}

export function ListingModerationPanel({ propertyId, revisionId, status, archivedAt }: { propertyId: string; revisionId: string; status: RevisionStatus; archivedAt?: string | null }) {
  const isArchived = Boolean(archivedAt);
  return <section aria-label="Moderation controls" className="grid gap-4"><h2 className="text-xl font-bold">Moderation controls</h2>{isArchived ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900" role="status"><p className="font-semibold">Property archived</p><p className="mt-1 text-sm text-amber-800">This property is currently hidden from public inventory.</p></div> : null}{status === "submitted" && !isArchived ? <div className="grid gap-4 lg:grid-cols-2"><ModerationForm intent="approve" propertyId={propertyId} revisionId={revisionId}><label className="text-sm font-semibold" htmlFor="approval-notes">Approval notes (optional)</label><textarea className="mt-2 min-h-24 w-full rounded-lg border border-zinc-200 p-3" id="approval-notes" maxLength={2000} name="notes" /></ModerationForm><ModerationForm intent="reject" propertyId={propertyId} revisionId={revisionId}><label className="text-sm font-semibold" htmlFor="rejection-notes">Rejection reason</label><textarea className="mt-2 min-h-24 w-full rounded-lg border border-zinc-200 p-3" id="rejection-notes" maxLength={2000} minLength={3} name="notes" required /></ModerationForm></div> : null}{status === "approved" && !isArchived ? <ModerationForm intent="publish" propertyId={propertyId} revisionId={revisionId}><p className="text-sm text-zinc-600">Publishing atomically makes this approved revision public.</p></ModerationForm> : null}{(status === "approved" || status === "published") && !isArchived ? <ModerationForm intent="badge" propertyId={propertyId} revisionId={revisionId}><label className="text-sm font-semibold" htmlFor="badge">Listing badge</label><select className="mt-2 h-11 w-full rounded-lg border border-zinc-200 px-3" id="badge" name="badge"><option value="featured">Featured</option><option value="new">New</option></select><label className="mt-4 block text-sm font-semibold" htmlFor="badge-reason">Badge audit reason</label><textarea className="mt-2 min-h-20 w-full rounded-lg border border-zinc-200 p-3" id="badge-reason" maxLength={1000} minLength={3} name="reason" required /></ModerationForm> : null}{status === "published" && !isArchived ? <ModerationForm intent="archive" propertyId={propertyId} revisionId={revisionId}><p className="text-sm text-zinc-600">Archiving removes the stable property from public inventory without deleting its history.</p></ModerationForm> : null}{isArchived ? <ModerationForm intent="restore" propertyId={propertyId} revisionId={revisionId}><p className="text-sm text-zinc-600">Restoring returns the archived property to public inventory.</p></ModerationForm> : null}</section>;
}
