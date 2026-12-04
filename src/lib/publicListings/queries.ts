import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { listingHasGeoConflict } from "@/lib/publicListings/evidenceTrust";
import { isPublicListingNameOk, resolvePublishedListingName } from "@/lib/publicListings/listingQuality";
import { evaluateOpenMicEvidence, explicitOpenMicMatch } from "@/lib/publicListings/openMicEvidence";

/**
 * Listings shown in public discovery. Only fully VERIFIED, unclaimed listings
 * with explicit open-mic evidence (name/schedule/trusted source) are public.
 * Place identity alone is not enough.
 */
export const PUBLIC_DISCOVERY_VERIFICATION = ["VERIFIED"] as const;

export function publicListingWhereDiscoverable() {
  return {
    claimedVenueId: null,
    verificationStatus: { in: [...PUBLIC_DISCOVERY_VERIFICATION] },
    removedAt: null,
  };
}

const listingSelect = {
  id: true,
  slug: true,
  name: true,
  formattedAddress: true,
  city: true,
  region: true,
  country: true,
  lat: true,
  lng: true,
  timeZone: true,
  websiteUrl: true,
  facebookUrl: true,
  instagramUrl: true,
  tiktokUrl: true,
  youtubeUrl: true,
  sourceUrl: true,
  sourceName: true,
  lastVerifiedAt: true,
  verificationStatus: true,
  claimStatus: true,
  claimedVenueId: true,
  googlePlaceId: true,
  removedAt: true,
  about: true,
  hostName: true,
  signupMethod: true,
  cost: true,
  ageRestriction: true,
  equipmentNotes: true,
  accessibilityNotes: true,
  schedules: {
    where: { isActive: true },
    orderBy: [{ weekday: "asc" as const }, { startTimeMin: "asc" as const }],
    select: {
      id: true,
      weekday: true,
      startTimeMin: true,
      endTimeMin: true,
      timeZone: true,
      title: true,
      description: true,
      performanceFormat: true,
      signupMethod: true,
      lastVerifiedAt: true,
    },
  },
} satisfies Prisma.PublicOpenMicListingSelect;

export type PublicOpenMicListingPayload = Prisma.PublicOpenMicListingGetPayload<{ select: typeof listingSelect }>;

function listingPassesPublicOpenMicGate(l: PublicOpenMicListingPayload): boolean {
  const displayName = resolvePublishedListingName(l.name);
  if (!displayName) return false;
  if (
    listingHasGeoConflict({
      region: l.region,
      city: l.city,
      formattedAddress: l.formattedAddress,
      name: displayName,
    })
  ) {
    return false;
  }
  const evidenceName = isPublicListingNameOk(l.name) ? l.name : displayName;
  const trusted = evaluateOpenMicEvidence({
    listingName: evidenceName,
    schedules: l.schedules,
    sourceUrl: l.sourceUrl,
    websiteUrl: l.websiteUrl,
  }).trusted;
  if (trusted) return true;
  // A rewritten headline still confirms an open mic when the venue name is clear.
  return displayName !== l.name.trim() && Boolean(explicitOpenMicMatch(l.name));
}

function presentPublicListing(row: PublicOpenMicListingPayload): PublicOpenMicListingPayload | null {
  if (!listingPassesPublicOpenMicGate(row)) return null;
  const name = resolvePublishedListingName(row.name);
  if (!name) return null;
  return name === row.name ? row : { ...row, name };
}

export async function loadDiscoverablePublicListings(
  prisma: PrismaClient,
): Promise<PublicOpenMicListingPayload[]> {
  const rows = await prisma.publicOpenMicListing.findMany({
    where: publicListingWhereDiscoverable(),
    orderBy: [{ name: "asc" }],
    select: listingSelect,
  });
  return rows.flatMap((l) => {
    const next = presentPublicListing(l);
    return next ? [next] : [];
  });
}

export async function loadPublicOpenMicListingBySlug(
  prisma: PrismaClient,
  slug: string,
): Promise<PublicOpenMicListingPayload | null> {
  return prisma.publicOpenMicListing.findUnique({
    where: { slug },
    select: listingSelect,
  });
}

export async function loadDiscoveryHomeStats(prisma: PrismaClient) {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const weekEnd = new Date();
  weekEnd.setDate(weekEnd.getDate() + 7);
  weekEnd.setUTCHours(23, 59, 59, 999);

  const [verifiedListings, bookableVenues, recentlyVerified, openSlotsThisWeek, listingRegions, venueRegions] =
    await Promise.all([
    prisma.publicOpenMicListing.count({
      where: {
        ...publicListingWhereDiscoverable(),
        verificationStatus: "VERIFIED",
      },
    }),
    prisma.venue.count(),
    prisma.publicOpenMicListing.count({
      where: {
        ...publicListingWhereDiscoverable(),
        lastVerifiedAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.slot.count({
      where: {
        status: "AVAILABLE",
        instance: {
          isCancelled: false,
          date: { gte: new Date(), lte: weekEnd },
        },
      },
    }),
    prisma.publicOpenMicListing.groupBy({
      by: ["region"],
      where: { ...publicListingWhereDiscoverable(), region: { not: null } },
    }),
    prisma.venue.groupBy({
      by: ["region"],
      where: { region: { not: null } },
    }),
  ]);

  const metroMarkets = new Set(
    [...listingRegions, ...venueRegions].map((r) => (r.region ?? "").trim().toUpperCase()).filter(Boolean),
  ).size;

  return { verifiedListings, bookableVenues, recentlyVerified, openSlotsThisWeek, metroMarkets };
}

export async function loadFeaturedPublicListings(
  prisma: PrismaClient,
  opts: { limit?: number } = {},
): Promise<PublicOpenMicListingPayload[]> {
  const { limit = 4 } = opts;
  const rows = await prisma.publicOpenMicListing.findMany({
    where: publicListingWhereDiscoverable(),
    orderBy: [{ lastVerifiedAt: "desc" }, { name: "asc" }],
    take: limit * 3,
    select: listingSelect,
  });
  return rows.flatMap((l) => {
    const next = presentPublicListing(l);
    return next ? [next] : [];
  }).slice(0, limit);
}

/** Other discoverable listings in the same city (or region fallback). Does not invent rows. */
export async function loadNearbyPublicListings(
  prisma: PrismaClient,
  opts: {
    excludeSlug: string;
    city: string | null;
    region: string | null;
    limit?: number;
  },
): Promise<Array<{ slug: string; name: string; city: string | null; region: string | null }>> {
  const limit = opts.limit ?? 6;
  const city = opts.city?.trim() || null;
  const region = opts.region?.trim() || null;
  if (!city && !region) return [];

  const rows = await prisma.publicOpenMicListing.findMany({
    where: {
      ...publicListingWhereDiscoverable(),
      slug: { not: opts.excludeSlug },
      ...(city ? { city: { equals: city, mode: "insensitive" } } : { region: { equals: region!, mode: "insensitive" } }),
    },
    orderBy: [{ lastVerifiedAt: "desc" }, { name: "asc" }],
    take: limit * 4,
    select: listingSelect,
  });

  return rows
    .flatMap((l) => {
      const next = presentPublicListing(l);
      return next ? [next] : [];
    })
    .slice(0, limit)
    .map((l) => ({ slug: l.slug, name: l.name, city: l.city, region: l.region }));
}
