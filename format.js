export const num = (n) => n.toLocaleString('en-US')

export const day = (d) =>
  d
    ? new Date(d + 'T12:00:00').toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : ''

export function sourceLink(link, anchor, registry = false) {
  try {
    const url = new URL(link)
    if (
      url.protocol !== 'https:' ||
      !(
        registry
          ? /(^|\.)company-information\.service\.gov\.uk$|(^|\.)companieshouse\.gov\.uk$/
          : /(^|\.)sec\.gov$/
      ).test(url.hostname)
    )
      return
    if (anchor) url.hash = anchor
    return url.href
  } catch {
    return
  }
}

export const shortValue = (n, currency) => {
  if (!Number.isFinite(n)) return 'Not reported'
  const prefix = currency === 'USD' ? '$' : currency ? currency + ' ' : ''
  return (
    (n < 0 ? '−' : '') +
    prefix +
    Math.abs(n).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })
  )
}
