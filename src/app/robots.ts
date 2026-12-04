import type { MetadataRoute } from "next";
import { marketingRobotsDisallowExtra } from "@/lib/marketing/indexability";
import { siteOrigin } from "@/lib/publicSeo";
import { PUBLIC_ROBOTS_ALLOW, PUBLIC_ROBOTS_DISALLOW } from "@/lib/seo/publicRobots";

export default function robots(): MetadataRoute.Robots {
  const base = siteOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: [...PUBLIC_ROBOTS_ALLOW],
      disallow: [
        ...PUBLIC_ROBOTS_DISALLOW,
        // /claim stays crawlable so Google can see page-level noindex metadata
        ...marketingRobotsDisallowExtra(),
      ],
    },
    sitemap: `${base}/sitemap.xml`,
  };
}
