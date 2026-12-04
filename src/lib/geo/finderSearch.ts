/**
 * Forward geocode plans for the public open-mic finder.
 *
 * US ZIP centroids come from Zippopotam (GeoNames postal data, no API key).
 * Nominatim's US postcode polygon for 60601 is centered on Riverside, west of
 * the Loop, so it must not be the ZIP source.
 *
 * City text is US-leaning, but a typed country or province is honored, and a
 * bare world city (London, Toronto, Paris) is not forced into the US. Results
 * are city-level so a street named "Toronto Court" cannot win.
 */

export type PlaceQueryPlan = {
  /** Null means do not send countrycodes (worldwide). */
  countrycodes: string | null;
  featureType: "city" | null;
};

export type ForwardGeocode = {
  lat: number;
  lng: number;
  displayName: string;
};

const US_REGIONS = new Set([
  "al", "alabama", "ak", "alaska", "az", "arizona", "ar", "arkansas", "ca", "california",
  "co", "colorado", "ct", "connecticut", "de", "delaware", "fl", "florida", "ga", "georgia",
  "hi", "hawaii", "id", "idaho", "il", "illinois", "in", "indiana", "ia", "iowa", "ks", "kansas",
  "ky", "kentucky", "la", "louisiana", "me", "maine", "md", "maryland", "ma", "massachusetts",
  "mi", "michigan", "mn", "minnesota", "ms", "mississippi", "mo", "missouri", "mt", "montana",
  "ne", "nebraska", "nv", "nevada", "nh", "new hampshire", "nj", "new jersey", "nm", "new mexico",
  "ny", "new york", "nc", "north carolina", "nd", "north dakota", "oh", "ohio", "ok", "oklahoma",
  "or", "oregon", "pa", "pennsylvania", "ri", "rhode island", "sc", "south carolina",
  "sd", "south dakota", "tn", "tennessee", "tx", "texas", "ut", "utah", "vt", "vermont",
  "va", "virginia", "wa", "washington", "wv", "west virginia", "wi", "wisconsin", "wy", "wyoming",
  "dc", "district of columbia",
]);

const CA_REGIONS = new Set([
  "on", "ontario", "bc", "british columbia", "ab", "alberta", "qc", "quebec", "québec",
  "mb", "manitoba", "sk", "saskatchewan", "ns", "nova scotia", "nb", "new brunswick",
  "nl", "newfoundland", "newfoundland and labrador", "pe", "pei", "prince edward island",
  "nt", "northwest territories", "yt", "yukon", "nu", "nunavut",
]);

/** Longer phrases first so "united kingdom" wins over a shorter token. */
const COUNTRY_PHRASES: Array<[string, string]> = [
  ["united kingdom", "gb"],
  ["great britain", "gb"],
  ["northern ireland", "gb"],
  ["england", "gb"],
  ["scotland", "gb"],
  ["wales", "gb"],
  ["u.k.", "gb"],
  ["uk", "gb"],
  ["canada", "ca"],
  ["australia", "au"],
  ["new zealand", "nz"],
  ["united states", "us"],
  ["u.s.a.", "us"],
  ["usa", "us"],
  ["france", "fr"],
  ["germany", "de"],
  ["ireland", "ie"],
  ["mexico", "mx"],
  ["japan", "jp"],
  ["spain", "es"],
  ["italy", "it"],
  ["netherlands", "nl"],
  ["india", "in"],
  ["brazil", "br"],
];

/**
 * Cities whose most important place is outside the US. With countrycodes=us,
 * Nominatim returns London, Kentucky and a Toronto street in Indianapolis.
 */
const BARE_WORLD_CITIES = new Set([
  "london", "paris", "toronto", "vancouver", "montreal", "montréal", "dublin",
  "manchester", "birmingham", "glasgow", "edinburgh", "sydney", "melbourne",
  "berlin", "rome", "roma", "madrid", "amsterdam", "tokyo", "barcelona",
  "lisbon", "prague", "vienna", "brussels", "zurich", "zürich", "singapore",
  "auckland", "calgary", "ottawa", "winnipeg", "quebec", "québec", "mumbai",
  "delhi", "mexico city", "hong kong",
]);

const ROAD_TYPES = new Set([
  "road", "residential", "highway", "house", "building", "pedestrian", "footway",
  "service", "unclassified", "tertiary", "secondary", "primary", "trunk", "motorway",
]);

/** Miles. Farther than this, the finder says nothing is listed near the place. */
export const NEARBY_MATCH_MILES = 40;

function normalizeRegion(value: string): string {
  return value.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
}

function trailingRegion(query: string): string | null {
  const match = query.match(/(?:,|\s)\s*([A-Za-z][A-Za-z .'-]{1,40})\s*$/);
  if (!match?.[1]) return null;
  const region = normalizeRegion(match[1]);
  if (!region || region === normalizeRegion(query)) return null;
  return region;
}

function countryCodeIn(text: string): string | null {
  const hay = ` ${normalizeRegion(text)} `;
  for (const [phrase, code] of COUNTRY_PHRASES) {
    const needle = ` ${phrase} `;
    if (hay.includes(needle)) return code;
  }
  return null;
}

export function planPlaceQuery(raw: string): PlaceQueryPlan {
  const query = raw.trim();
  const region = trailingRegion(query);
  if (region && CA_REGIONS.has(region)) return { countrycodes: "ca", featureType: "city" };
  if (region && US_REGIONS.has(region)) return { countrycodes: "us", featureType: "city" };
  if (region) {
    const fromRegion = countryCodeIn(region);
    if (fromRegion) return { countrycodes: fromRegion, featureType: "city" };
  }
  const fromQuery = countryCodeIn(query);
  if (fromQuery) return { countrycodes: fromQuery, featureType: "city" };
  if (BARE_WORLD_CITIES.has(query.toLowerCase())) return { countrycodes: null, featureType: "city" };
  return { countrycodes: "us", featureType: "city" };
}

export function nominatimSearchUrl(query: string, plan: PlaceQueryPlan): string {
  const params = new URLSearchParams({
    q: query,
    format: "json",
    limit: "5",
  });
  if (plan.featureType) params.set("featureType", plan.featureType);
  if (plan.countrycodes) params.set("countrycodes", plan.countrycodes);
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`;
}

export function zippopotamUrl(zip: string): string {
  return `https://api.zippopotam.us/us/${zip}`;
}

export function parseZippopotamPlace(data: unknown, zip: string): ForwardGeocode | null {
  if (!data || typeof data !== "object") return null;
  const places = (data as { places?: unknown }).places;
  if (!Array.isArray(places) || places.length === 0) return null;
  const place = places[0] as Record<string, unknown>;
  const lat = Number.parseFloat(String(place.latitude ?? ""));
  const lng = Number.parseFloat(String(place.longitude ?? ""));
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const city = String(place["place name"] ?? "").trim() || `ZIP ${zip}`;
  const state = String(place["state abbreviation"] ?? place.state ?? "").trim();
  const stateZip = [state, zip].filter(Boolean).join(" ");
  const displayName = [city, stateZip].filter(Boolean).join(", ") + ", United States";
  return { lat, lng, displayName };
}

export type NominatimHit = {
  lat?: string;
  lon?: string;
  display_name?: string;
  type?: string;
  class?: string;
};

/** Skip streets and buildings so "Toronto, ON" cannot resolve to Toronto Court. */
export function pickNominatimPlace(hits: NominatimHit[] | null | undefined): ForwardGeocode | null {
  if (!hits?.length) return null;
  for (const hit of hits) {
    const type = (hit.type ?? "").toLowerCase();
    const cls = (hit.class ?? "").toLowerCase();
    if (cls === "highway" || ROAD_TYPES.has(type)) continue;
    const lat = Number.parseFloat(hit.lat ?? "");
    const lng = Number.parseFloat(hit.lon ?? "");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const displayName = (hit.display_name ?? "").trim();
    if (!displayName) continue;
    return { lat, lng, displayName };
  }
  return null;
}

export function nearbyPresentation<T extends { distanceMiles: number | null }>(
  rows: T[],
): { noneNear: boolean; rows: T[] } {
  let closest = Number.POSITIVE_INFINITY;
  const measured: T[] = [];
  for (const row of rows) {
    if (row.distanceMiles == null || !Number.isFinite(row.distanceMiles)) continue;
    measured.push(row);
    if (row.distanceMiles < closest) closest = row.distanceMiles;
  }
  const noneNear = !Number.isFinite(closest) || closest > NEARBY_MATCH_MILES;
  if (!noneNear) return { noneNear: false, rows };
  const nearest = [...measured].sort((a, b) => (a.distanceMiles ?? 0) - (b.distanceMiles ?? 0)).slice(0, 8);
  return { noneNear: true, rows: nearest };
}
