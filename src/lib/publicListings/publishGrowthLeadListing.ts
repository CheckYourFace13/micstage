import type {
  GrowthLeadOpenMicSignalTier,
  GrowthLeadPerformanceTag,
  PrismaClient,
  PublicListingVerificationStatus,
} from "@/generated/prisma/client";
import { slugify } from "@/lib/slug";
import { buildListingAboutFromLead } from "@/lib/publicListings/listingAboutFromLead";
import { classifyListingName, classifyPublicDisplayQuality, suggestCanonicalListingName } from "@/lib/publicListings/listingQuality";

function uniqueSlug(base: string, used: Set<string>): string {
  let slug = base;
  let n = 2;
  while (used.has(slug)) {
    slug = `${base}-${n}`;
    n += 1;
  }
  used.add(slug);
  return slug;
}

export type PublishGrowthLeadResult = {
  created: boolean;
  slug?: string;
  inviteSent?: boolean;
  /** Machine reason when created=false — caller should remove lead from active publish backlog. */
  skipReason?: string;
};

export async function publishGrowthLeadAsListing(
  prisma: PrismaClient,
  lead: {
    id: string;
    name: string;
    city: string | null;
    suburb: string | null;
    region: string | null;
    websiteUrl: string | null;
    facebookUrl: string | null;
    instagramUrl: string | null;
    tiktokUrl: string | null;
    youtubeUrl: string | null;
    source: string | null;
    openMicSignalTier: GrowthLeadOpenMicSignalTier | null;
    contactEmailNormalized: string | null;
    contactUrl?: string | null;
    performanceTags?: GrowthLeadPerformanceTag[];
    internalNotes?: string | null;
    discoveryHints?: unknown;
  },
  existingSlugs: Set<string>,
): Promise<PublishGrowthLeadResult> {
  const city = (lead.city ?? lead.suburb ?? "").trim();
  const baseName = lead.name.trim();
  if (!baseName) {
    return { created: false, skipReason: "missing_name" };
  }
  // Headlines publish under the venue name when it is obvious. Unclear ones stay unpublished.
  const cleaned = suggestCanonicalListingName(baseName);
  const candidate = cleaned ?? baseName;
  const nameReject = classifyListingName(candidate);
  if (nameReject) {
    return { created: false, skipReason: `failed_classifier_${nameReject}` };
  }

  // Public display-quality gate: reject deterministic junk; prefer cleaned titles.
  let publishName = candidate;
  const displayQ = classifyPublicDisplayQuality({
    name: candidate,
    city: lead.city,
    region: lead.region,
  });
  if (displayQ.bucket === "BAD") {
    return { created: false, skipReason: `failed_display_quality_${displayQ.reason ?? "BAD"}` };
  }
  if (displayQ.bucket === "TITLE_CLEANUP" && displayQ.canonicalName) {
    publishName = displayQ.canonicalName;
  }

  const slugBase =
    slugify(city ? `${publishName}-${city}` : publishName) || slugify(publishName) || `listing-${lead.id.slice(0, 8)}`;
  const slug = uniqueSlug(slugBase, existingSlugs);

  const formattedAddress = [publishName, city, lead.region].filter(Boolean).join(", ") || publishName;
  // Auto-published discoveries are never publicly VERIFIED on creation: the
  // "open mic" signal comes from page-body text (which listicles also contain),
  // so at best this is medium-confidence and must be held for review. Google
  // Places verification (runs right after in the growth cron) or an admin
  // promotes genuine venues to VERIFIED before they appear on public surfaces.
  const verificationStatus: PublicListingVerificationStatus = "NEEDS_REVIEW";

  const about = buildListingAboutFromLead({
    openMicSignalTier: lead.openMicSignalTier,
    performanceTags: lead.performanceTags ?? [],
    internalNotes: lead.internalNotes ?? null,
    discoveryHints: lead.discoveryHints ?? null,
    source: lead.source,
  });

  await prisma.publicOpenMicListing.create({
    data: {
      name: publishName,
      slug,
      formattedAddress,
      city: city || null,
      region: lead.region,
      country: "US",
      websiteUrl: lead.websiteUrl,
      facebookUrl: lead.facebookUrl,
      instagramUrl: lead.instagramUrl,
      tiktokUrl: lead.tiktokUrl,
      youtubeUrl: lead.youtubeUrl,
      sourceUrl: lead.contactUrl?.trim() || null,
      sourceName: lead.source ?? "MicStage growth discovery",
      verificationStatus,
      lastVerifiedAt: new Date(),
      growthLeadId: lead.id,
      about,
      internalNotes:
        publishName !== baseName
          ? `Auto-published from growth lead ${lead.id}; held NEEDS_REVIEW pending verification; display_title_normalized from ${JSON.stringify(baseName)}`
          : `Auto-published from growth lead ${lead.id}; held NEEDS_REVIEW pending verification`,
    },
  });

  // Do not email claim invites for NEEDS_REVIEW. One-touch claim invites fire only after
  // the listing becomes VERIFIED (Google verify / admin / promote script).
  return { created: true, slug, inviteSent: false };
}
