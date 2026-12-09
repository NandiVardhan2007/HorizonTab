// One 12/24-hour choice for every time on the page: the clock, widgets, weather and Notes.
// 12-hour by default; Settings → Clock → "24-hour time" switches everything.
let h24 = false;
export const setClock24 = (v) => { h24 = !!v; };
export const use24 = () => h24;

/**
 * A time of day: "3:45 pm" or "15:45".
 * minutes: true (always), false (hour only: "3 pm" / "15"), or 'auto' (only when not :00).
 * tz: an IANA time zone, for clocks of other cities.
 */
export function fmtTime(date, { minutes = true, tz } = {}) {
  const d = date instanceof Date ? date : new Date(date);
  const showMin = minutes === 'auto' ? new Intl.DateTimeFormat('en-US', { timeZone: tz, minute: 'numeric' }).format(d) !== '0' : minutes;
  if (h24) {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d);
    const hh = parts.find((p) => p.type === 'hour').value, mm = parts.find((p) => p.type === 'minute').value;
    return showMin ? `${hh}:${mm}` : hh;
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d);
  const h = parts.find((p) => p.type === 'hour').value, m = parts.find((p) => p.type === 'minute').value;
  const ap = (parts.find((p) => p.type === 'dayPeriod')?.value || '').toLowerCase();
  return showMin ? `${h}:${m} ${ap}` : `${h} ${ap}`;
}
