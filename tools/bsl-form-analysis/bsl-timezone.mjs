// Time zones of 1C (names of the IANA base): the shift of a moment by the data the runtime has.
const ZONE_FORMATS = new Map();
function zoneFormat(zone) {
  if (!ZONE_FORMATS.has(zone)) {
    let f = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', era: 'short' }); } catch { /* no such zone */ }
    ZONE_FORMATS.set(zone, f);
  }
  return ZONE_FORMATS.get(zone);
}

/** The zone of this computer. */
export const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** «GMT+3», «GMT+03:00», the shift in seconds, or null. */
export function fixedShift(zone) {
  const m = /^GMT(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/i.exec(zone);
  return m ? (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 3600 + (+m[3] || 0) * 60) : null;
}

/** Seconds from the universal time to that of the zone at the moment (ms of the universal time), or null: no such zone. */
export function zoneShift(zone, ms) {
  const fixed = fixedShift(zone);
  if (fixed != null) return fixed;
  const f = zoneFormat(zone);
  if (!f) return null;
  const p = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  const d = new Date(0);
  d.setUTCFullYear(p.era === 'BC' ? 1 - p.year : +p.year, p.month - 1, +p.day);
  d.setUTCHours(+p.hour, +p.minute, +p.second);
  return Math.round((d.getTime() - Math.floor(ms / 1000) * 1000) / 1000);
}

/** The same from the time of the zone (its clock read as the universal one). */
export function zoneShiftLocal(zone, ms) {
  const first = zoneShift(zone, ms);
  return first == null ? null : zoneShift(zone, ms - first * 1000);
}

/** The shift without the summer time in the year of the moment. */
export function zoneStandard(zone, ms) {
  const year = new Date(ms).getUTCFullYear();
  const a = zoneShift(zone, Date.UTC(year, 0, 1)), b = zoneShift(zone, Date.UTC(year, 6, 1));
  return a == null ? null : Math.min(a, b);
}
