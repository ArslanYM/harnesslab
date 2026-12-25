// Decorative clock-face labels. Clock faces traditionally use "IIII" for 4,
// which is NOT a valid numeral for the strict converter, so these labels are
// hard-coded here and must not go through src/roman.js.
export const CLOCK_LABELS = [
  'XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI',
];

export function clockLabel(hour) {
  return CLOCK_LABELS[((hour % 12) + 12) % 12];
}
