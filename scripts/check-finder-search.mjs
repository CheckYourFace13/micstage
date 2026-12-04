/**
 * Finder geocode plans and headline venue names.
 * Usage: npx tsx scripts/check-finder-search.mjs
 */
import assert from "node:assert/strict";
import {
  nearbyPresentation,
  nominatimSearchUrl,
  parseZippopotamPlace,
  pickNominatimPlace,
  planPlaceQuery,
} from "../src/lib/geo/finderSearch.ts";
import { resolvePublishedListingName } from "../src/lib/publicListings/listingQuality.ts";

const london = planPlaceQuery("London");
assert.equal(london.countrycodes, null);
assert.equal(london.featureType, "city");
assert.equal(nominatimSearchUrl("London", london).includes("countrycodes"), false);

assert.equal(planPlaceQuery("London, KY").countrycodes, "us");
assert.equal(planPlaceQuery("London, Kentucky").countrycodes, "us");
assert.equal(planPlaceQuery("London, UK").countrycodes, "gb");
assert.equal(planPlaceQuery("Toronto, ON").countrycodes, "ca");
assert.equal(planPlaceQuery("Toronto, Ontario").countrycodes, "ca");
assert.equal(planPlaceQuery("Austin, TX").countrycodes, "us");
assert.equal(planPlaceQuery("Chicago").countrycodes, "us");
assert.equal(planPlaceQuery("Paris").countrycodes, null);
assert.equal(planPlaceQuery("Paris, TX").countrycodes, "us");

const zip = parseZippopotamPlace(
  {
    places: [
      {
        "place name": "Chicago",
        longitude: "-87.6181",
        state: "Illinois",
        "state abbreviation": "IL",
        latitude: "41.8858",
      },
    ],
  },
  "60601",
);
assert.ok(zip);
assert.ok(Math.abs(zip.lat - 41.8858) < 0.001);
assert.ok(Math.abs(zip.lng + 87.6181) < 0.001);
assert.match(zip.displayName, /Chicago/);
assert.match(zip.displayName, /60601/);
assert.equal(parseZippopotamPlace({ places: [] }, "60601"), null);

assert.equal(
  pickNominatimPlace([
    {
      lat: "39.906194",
      lon: "-86.2237348",
      display_name: "Toronto Court, Indianapolis, Indiana, United States",
      type: "residential",
      class: "highway",
    },
  ]),
  null,
);
const toronto = pickNominatimPlace([
  {
    lat: "43.6534817",
    lon: "-79.3839347",
    display_name: "Toronto, Ontario, Canada",
    type: "administrative",
    class: "boundary",
  },
]);
assert.match(toronto?.displayName ?? "", /Toronto, Ontario/);

const far = nearbyPresentation([
  { distanceMiles: 4000, name: "b" },
  { distanceMiles: 3900, name: "a" },
  { distanceMiles: null, name: "unlocated" },
]);
assert.equal(far.noneNear, true);
assert.deepEqual(far.rows.map((row) => row.name), ["a", "b"]);

const near = nearbyPresentation([
  { distanceMiles: 12, name: "Cove" },
  { distanceMiles: 3, name: "Galway" },
]);
assert.equal(near.noneNear, false);
assert.equal(near.rows.length, 2);
assert.equal(near.rows[0].name, "Cove");

assert.equal(resolvePublishedListingName("American Legion offers open mic night"), "American Legion");
assert.equal(resolvePublishedListingName("Comedy Open Mic Tickets, Live at Small Room"), "Small Room");
assert.equal(
  resolvePublishedListingName("Crescendo Studios Open Mic Nights » Ian Eric, IL"),
  "Crescendo Studios",
);
assert.equal(
  resolvePublishedListingName("Beneath the grind: Inside open mic night at Riverside's downtown coffee house"),
  null,
);
assert.equal(resolvePublishedListingName("Open Mic @ The Cove Lounge"), "Open Mic @ The Cove Lounge");

console.log("finder search plans ok");
