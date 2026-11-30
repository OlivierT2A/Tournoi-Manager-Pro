import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { createDeviceToken } from "@/lib/app-auth";
import { isSameOriginRequest } from "@/lib/security";

/**
 * Crée le jeton d'appareil qui permettra de rouvrir une session après une
 * vérification biométrique. Réservé à la session en cours et à l'origine de
 * l'application.
 */
export async function POST(): Promise<Response> {
  if (!(await isSameOriginRequest())) {
    return NextResponse.json({ erreur: "origine" }, { status: 403 });
  }
  const viewer = await getViewer();
  if (!viewer) {
    return NextResponse.json({ erreur: "session" }, { status: 401 });
  }
  const token = await createDeviceToken(viewer.id, "android");
  return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
