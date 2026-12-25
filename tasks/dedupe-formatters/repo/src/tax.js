// Tax calculation (amounts in integer cents). Not a formatting helper.
export function taxCents(netCents, ratePercent) {
  return Math.round((netCents * ratePercent) / 100);
}

export function grossCents(netCents, ratePercent) {
  return netCents + taxCents(netCents, ratePercent);
}
