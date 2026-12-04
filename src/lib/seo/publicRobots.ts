/**
 * Public crawl rules for micstage.com.
 *
 * Google (and most other crawlers) match Allow/Disallow by prefix, and the
 * longest match wins. `Disallow: /venue` therefore also blocks `/venues` and
 * `/venues/<slug>`. Explicit `Allow` rules for the public directories are
 * longer than the private `/venue` and `/artist` prefixes, so the public
 * pages stay crawlable and the account pages stay blocked. Crawlers that
 * ignore `$` still get the same result.
 */

export const PUBLIC_ROBOTS_ALLOW = ["/", "/venues", "/artists"] as const;

export const PUBLIC_ROBOTS_DISALLOW = [
  "/internal",
  "/artist",
  "/venue",
  "/dashboard",
  "/logout",
  "/api",
  "/login",
  "/reset",
] as const;

function ruleMatches(path: string, pattern: string): { matched: boolean; length: number } {
  const endAnchored = pattern.endsWith("$");
  const prefix = endAnchored ? pattern.slice(0, -1) : pattern;
  if (!prefix) return { matched: false, length: 0 };
  const matched = endAnchored ? path === prefix : path.startsWith(prefix);
  return { matched, length: prefix.length };
}

/**
 * Google-style decision: longest matching rule wins. An Allow of equal length
 * beats a Disallow.
 */
export function publicRobotsAllows(pathname: string): boolean {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  let bestLen = -1;
  let allowed = true;
  const rules = [
    ...PUBLIC_ROBOTS_ALLOW.map((pattern) => ({ allow: true, pattern })),
    ...PUBLIC_ROBOTS_DISALLOW.map((pattern) => ({ allow: false, pattern })),
  ];
  for (const rule of rules) {
    const { matched, length } = ruleMatches(path, rule.pattern);
    if (!matched) continue;
    if (length > bestLen || (length === bestLen && rule.allow)) {
      bestLen = length;
      allowed = rule.allow;
    }
  }
  return allowed;
}
