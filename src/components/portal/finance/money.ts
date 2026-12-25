export function paisa(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Enter a positive PKR amount with at most two decimal places.');
  const minor = BigInt(match[1] ?? '0') * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('Enter a valid positive amount.');
  return Number(minor);
}
export const rupees = (minor: number) =>
  `${String(Math.floor(minor / 100))}.${String(minor % 100).padStart(2, '0')}`;
