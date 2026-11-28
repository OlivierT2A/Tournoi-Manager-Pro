import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
};

// Rend les bindings disponibles sous `next dev` (base D1 locale comprise).
// `freebuff.wrangler.jsonc` est le fichier généré par Freebuff Sites
// (`sites_prepare_next`) avec les bindings réels du projet.
initOpenNextCloudflareForDev({ configPath: "./freebuff.wrangler.jsonc" });

export default nextConfig;
