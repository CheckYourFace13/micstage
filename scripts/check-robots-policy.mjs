/**
 * Public robots rules must let Google crawl venue and artist pages
 * and still block private, account, admin, and API paths.
 *
 * Usage: npx tsx scripts/check-robots-policy.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPublicMetadata } from "../src/lib/publicSeo.ts";
import { publicRobotsAllows } from "../src/lib/seo/publicRobots.ts";

const allowed = ["/", "/venues", "/venues/ts-restaurant-bar", "/artists", "/find-open-mics", "/host", "/compare"];
const blocked = [
  "/venue",
  "/venue/setup",
  "/venue/open-mics/example/remove",
  "/artist",
  "/artist/profile",
  "/dashboard",
  "/internal",
  "/internal/admin",
  "/api",
  "/api/public/geocode",
  "/login",
  "/login/venue",
  "/reset",
  "/reset/venue",
  "/logout",
];

for (const path of allowed) {
  assert.equal(publicRobotsAllows(path), true, `expected allow ${path}`);
}
for (const path of blocked) {
  assert.equal(publicRobotsAllows(path), false, `expected block ${path}`);
}

const robotsSrc = readFileSync(new URL("../src/app/robots.ts", import.meta.url), "utf8");
assert.match(robotsSrc, /PUBLIC_ROBOTS_ALLOW/);
assert.match(robotsSrc, /PUBLIC_ROBOTS_DISALLOW/);

const sitemapSrc = readFileSync(new URL("../src/app/sitemap.ts", import.meta.url), "utf8");
assert.match(sitemapSrc, /"\/venues"/);
assert.match(sitemapSrc, /"\/artists"/);

for (const path of ["/venues", "/artists", "/venues/ts-restaurant-bar"]) {
  const meta = buildPublicMetadata({ title: "Open mic venues", description: "Directory", path });
  assert.equal(meta.alternates?.canonical, `https://micstage.com${path}`);
  assert.equal(meta.robots?.index, true);
}

console.log(`robots policy ok: ${allowed.length} public paths allowed, ${blocked.length} private paths blocked`);
