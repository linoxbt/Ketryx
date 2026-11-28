const EARTH_RADIUS_M = 6_371_008.8;
const GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";

export interface LatLng {
  lat: number;
  lng: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function geohashEncode({ lat, lng }: LatLng, precision = 6): string {
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new RangeError("coordinates out of range");
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180;
  let hash = "", bit = 0, ch = 0, evenBit = true;
  while (hash.length < precision) {
    if (evenBit) {
      const mid = (lngLo + lngHi) / 2;
      if (lng >= mid) { ch = (ch << 1) | 1; lngLo = mid; } else { ch <<= 1; lngHi = mid; }
    } else {
      const mid = (latLo + latHi) / 2;
      if (lat >= mid) { ch = (ch << 1) | 1; latLo = mid; } else { ch <<= 1; latHi = mid; }
    }
    evenBit = !evenBit;
    if (++bit === 5) { hash += GEOHASH_ALPHABET[ch]; bit = 0; ch = 0; }
  }
  return hash;
}

export interface Bbox {
  latLo: number;
  latHi: number;
  lngLo: number;
  lngHi: number;
}

export function geohashBbox(hash: string): Bbox {
  let latLo = -90, latHi = 90, lngLo = -180, lngHi = 180, evenBit = true;
  for (const c of hash.toLowerCase()) {
    const idx = GEOHASH_ALPHABET.indexOf(c);
    if (idx < 0) throw new TypeError(`invalid geohash character "${c}"`);
    for (let n = 4; n >= 0; n--) {
      const b = (idx >> n) & 1;
      if (evenBit) {
        const mid = (lngLo + lngHi) / 2;
        if (b) lngLo = mid; else lngHi = mid;
      } else {
        const mid = (latLo + latHi) / 2;
        if (b) latLo = mid; else latHi = mid;
      }
      evenBit = !evenBit;
    }
  }
  return { latLo, latHi, lngLo, lngHi };
}

/** Shortest distance from a point to a geohash cell (0 if inside). */
export function distanceToCellMeters(p: LatLng, hash: string): number {
  const b = geohashBbox(hash);
  const lat = Math.min(Math.max(p.lat, b.latLo), b.latHi);
  const lng = Math.min(Math.max(p.lng, b.lngLo), b.lngHi);
  return haversineMeters(p, { lat, lng });
}

/**
 * Every geohash cell of the given precision that comes within radiusM of the
 * point. Used to find witnesses whose opted-in zones are near a target
 * (SPEC §6.2: within 3 km). Samples a grid finer than the cell size.
 */
export function cellsWithinRadius(center: LatLng, radiusM: number, precision = 6): string[] {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(Math.cos(rad(center.lat)), 1e-6));
  const probe = geohashBbox(geohashEncode(center, precision));
  const stepLat = (probe.latHi - probe.latLo) / 2;
  const stepLng = (probe.lngHi - probe.lngLo) / 2;
  const cells = new Set<string>();
  for (let lat = center.lat - dLat - stepLat; lat <= center.lat + dLat + stepLat; lat += stepLat) {
    for (let lng = center.lng - dLng - stepLng; lng <= center.lng + dLng + stepLng; lng += stepLng) {
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
      const h = geohashEncode({ lat, lng }, precision);
      if (!cells.has(h) && distanceToCellMeters(center, h) <= radiusM) cells.add(h);
    }
  }
  return [...cells].sort();
}
