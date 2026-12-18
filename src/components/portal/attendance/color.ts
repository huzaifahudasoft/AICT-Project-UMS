export function attendanceColor(
  present: number,
  total: number,
): 'green' | 'amber' | 'red' | 'neutral' {
  if (!total) return 'neutral';
  const percentage = (present * 100) / total;
  return percentage > 80 ? 'green' : percentage > 70 ? 'amber' : 'red';
}
