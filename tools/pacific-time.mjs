// Reno wall-clock time to an exact instant, with the right offset for the date:
// -07:00 in summer (PDT), -08:00 in winter (PST). The sample shop lives in Nevada, and the
// browser harness runs in America/Los_Angeles, so a December stamp written with October's
// -07:00 would show an hour early on camera and on the phone.
const ZONE = 'America/Los_Angeles';
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** The wall clock in Reno for an instant, as 'YYYY-MM-DDTHH:MM'. */
function wallClock(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** '-08:00' or '-07:00': the offset Reno uses at that wall-clock date and time. */
export function pacificOffset(iso, hm = '12:00') {
  for (const off of ['-08:00', '-07:00']) {
    if (wallClock(Date.parse(`${iso}T${hm}:00${off}`)) === `${iso}T${hm}`) return off;
  }
  return '-08:00'; // the skipped hour when clocks spring forward: no such wall time
}

/** 'YYYY-MM-DDTHH:MM:00-08:00' for a Reno wall-clock date and time. */
export const pacificStamp = (iso, hm = '10:00') => `${iso}T${hm}:00${pacificOffset(iso, hm)}`;

/** Epoch milliseconds for a Reno wall-clock date and time. */
export const pacificMs = (iso, hm = '10:00') => Date.parse(pacificStamp(iso, hm));
