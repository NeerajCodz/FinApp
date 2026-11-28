export function nextBackgroundAt(
  previous: string,
  next: string,
  backgroundAt: number | null,
  isSignedIn: boolean,
  now: number,
): number | null {
  if (!isSignedIn) return null;
  if (next === 'background' && previous !== 'background') return now;
  if (next === 'active') return null;
  return backgroundAt;
}
