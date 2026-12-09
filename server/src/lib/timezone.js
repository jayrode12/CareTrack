export const FACILITY_TIMEZONE = process.env.FACILITY_TIMEZONE || 'Asia/Kolkata';
export const CUTOFF_HOUR = Number(process.env.CUTOFF_HOUR || 14);

export function getFacilityNowParts() {
  const now = new Date();
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: FACILITY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const hourFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: FACILITY_TIMEZONE,
    hour: '2-digit',
    hour12: false,
  });
  const today = dateFmt.format(now);
  const hour = Number(hourFmt.format(now));
  return {
    timezone: FACILITY_TIMEZONE,
    today,
    hour,
    cutoffHour: CUTOFF_HOUR,
    isPastCutoff: hour >= CUTOFF_HOUR,
  };
}
