// Treadmill readout. Keep the exact elapsed seconds and allow decimal commas.
export function walkResult({ minutes, seconds, km }) {
  const distance = km.trim().replace(',', '.');
  if (!/^\d{0,4}$/.test(minutes) || !/^\d{0,2}$/.test(seconds) || Number(seconds) >= 60 ||
      !/^(?:\d+\.?\d*|\.\d+)$/.test(distance)) return null;
  const duration_sec = Number(minutes) * 60 + Number(seconds);
  const distance_km = Number(distance);
  if (!duration_sec || !Number.isFinite(distance_km) || distance_km <= 0) return null;
  return { duration_sec, distance_km };
}
