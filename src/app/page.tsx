import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  const viewer = await getViewer();
  redirect(viewer ? "/accueil" : "/connexion");
}
