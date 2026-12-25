export function formatFloat(value: number, unit: string): string {
  return value.toFixed(unit.trim() === "МПа" ? 3 : 1);
}
