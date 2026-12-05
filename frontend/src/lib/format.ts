const numberFormat = new Intl.NumberFormat('en-GB')

export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

export function formatMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${formatNumber(value)} ms`
}
