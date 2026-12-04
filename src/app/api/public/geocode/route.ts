import { NextResponse } from "next/server";
import {
  nominatimSearchUrl,
  parseZippopotamPlace,
  pickNominatimPlace,
  planPlaceQuery,
  zippopotamUrl,
  type ForwardGeocode,
  type NominatimHit,
  type PlaceQueryPlan,
} from "@/lib/geo/finderSearch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const USER_AGENT = "MicStage/1.0 (+https://micstage.com/about; open mic discovery)";
const cache = new Map<string, ForwardGeocode>();

function remember(key: string, hit: ForwardGeocode): ForwardGeocode {
  if (cache.size > 200) cache.clear();
  cache.set(key, hit);
  return hit;
}

async function fetchJson(url: string): Promise<unknown | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8_000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function geocodeUsZip(zip: string): Promise<ForwardGeocode | null> {
  const cached = cache.get(`zip:${zip}`);
  if (cached) return cached;
  const data = await fetchJson(zippopotamUrl(zip));
  const hit = parseZippopotamPlace(data, zip);
  return hit ? remember(`zip:${zip}`, hit) : null;
}

async function geocodePlace(query: string): Promise<ForwardGeocode | null> {
  const cached = cache.get(`q:${query.toLowerCase()}`);
  if (cached) return cached;
  const plan = planPlaceQuery(query);
  const attempts: PlaceQueryPlan[] = [
    plan,
    plan.featureType ? { ...plan, featureType: null } : null,
  ].filter((item): item is PlaceQueryPlan => item != null);

  for (const attempt of attempts) {
    const data = (await fetchJson(nominatimSearchUrl(query, attempt))) as NominatimHit[] | null;
    const hit = pickNominatimPlace(data);
    if (hit) return remember(`q:${query.toLowerCase()}`, hit);
  }
  return null;
}

/**
 * GET /api/public/geocode?zip=60601 or ?q=Chicago+IL
 * US ZIPs use Zippopotam (no key). City text uses Nominatim and keeps the country the visitor typed.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const zip = url.searchParams.get("zip")?.trim() ?? "";
  const q = url.searchParams.get("q")?.trim() ?? "";

  try {
    let hit: ForwardGeocode | null = null;
    if (zip) {
      const five = zip.replace(/\D/g, "").slice(0, 5);
      if (five.length !== 5) {
        return NextResponse.json({ ok: false, error: "Enter a 5-digit US ZIP code." }, { status: 400 });
      }
      hit = await geocodeUsZip(five);
    } else if (q.length >= 2) {
      hit = /^\d{5}$/.test(q) ? await geocodeUsZip(q) : await geocodePlace(q);
    } else {
      return NextResponse.json(
        { ok: false, error: "Provide zip (5 digits) or q (city, address, or metro)." },
        { status: 400 },
      );
    }

    if (!hit) {
      return NextResponse.json(
        { ok: false, error: "Location not found. Try a different ZIP or city." },
        { status: 404 },
      );
    }
    return NextResponse.json(
      { ok: true, lat: hit.lat, lng: hit.lng, displayName: hit.displayName },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : "error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
