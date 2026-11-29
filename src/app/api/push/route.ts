import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { isSameOriginRequest } from "@/lib/security";
import { pushConfigured, registerPushToken, removePushToken } from "@/lib/push";

/**
 * Enregistrement du jeton FCM de l'application Android.
 *
 * Réservé à une session ouverte : le jeton est rattaché à l'utilisateur connecté
 * côté serveur, jamais à un identifiant envoyé par le navigateur.
 */

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ signedIn: false, push: false });
  return NextResponse.json({ signedIn: true, push: pushConfigured() });
}

export async function POST(request: Request): Promise<Response> {
  if (!(await isSameOriginRequest())) {
    return NextResponse.json({ error: "origine refusée" }, { status: 403 });
  }
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "session absente" }, { status: 401 });

  let body: { token?: unknown; platform?: unknown };
  try {
    body = (await request.json()) as { token?: unknown; platform?: unknown };
  } catch {
    return NextResponse.json({ error: "corps invalide" }, { status: 400 });
  }

  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (token.length < 20) return NextResponse.json({ error: "jeton invalide" }, { status: 400 });
  const platform = typeof body.platform === "string" ? body.platform : "android";

  await registerPushToken(viewer.id, token, platform);
  return NextResponse.json({ ok: true, push: pushConfigured() }, { status: 202 });
}

export async function DELETE(request: Request): Promise<Response> {
  if (!(await isSameOriginRequest())) {
    return NextResponse.json({ error: "origine refusée" }, { status: 403 });
  }
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "session absente" }, { status: 401 });

  const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
  if (token) await removePushToken(token);
  return NextResponse.json({ ok: true });
}
