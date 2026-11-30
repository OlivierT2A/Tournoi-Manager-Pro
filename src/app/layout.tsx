import type { Metadata, Viewport } from "next";
import { RegisterServiceWorker } from "@/components/pwa";
import { NativeAuthBridge } from "@/components/native-auth";
import "./globals.css";

export const metadata: Metadata = {
  title: "CBAB Tournois",
  description: "Gestion des tournois de badminton du club CBAB.",
  applicationName: "CBAB Tournois",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CBAB Tournois",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#2b4ad4",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        {children}
        <RegisterServiceWorker />
        <NativeAuthBridge />
      </body>
    </html>
  );
}
