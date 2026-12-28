export const LOOKS_FROM = "2026-11-22";
export const ROTATION = ["golden-hour", "blueprint", "mumbai-monsoon", "golden-hour", "vintage-film-animation", "cinematic-2-5d", "blueprint"] as const;

export const lookFor = (n: number, date: string): string | undefined =>
  date < LOOKS_FROM || n < 1 ? undefined : ROTATION[(n - 1) % ROTATION.length];
