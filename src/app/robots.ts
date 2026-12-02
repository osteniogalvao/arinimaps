import type { MetadataRoute } from "next";
import { urlDoSite } from "@/lib/compartilhar";

export default function robots(): MetadataRoute.Robots {
  const base = urlDoSite();
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/admin", "/crm2", "/painel", "/api"] },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
