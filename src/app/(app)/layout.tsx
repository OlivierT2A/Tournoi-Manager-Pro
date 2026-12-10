import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { needsProfileSetup, requireViewer } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { NativePushRegistration } from "@/components/push-native";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const viewer = await requireViewer();
  if (viewer.mustChangePassword) redirect("/mot-de-passe?premier=1");
  // Compte Google ou Apple : le profil sportif manque, on le demande tout de suite.
  if (await needsProfileSetup(viewer)) redirect("/profil-completer");
  return (
    <>
      <Shell viewer={viewer}>{children}</Shell>
      <NativePushRegistration />
    </>
  );
}
