export function totalCents(items) {
  return items.reduce((sum, item) => sum + item.priceCents, 0);
}

export function formatTotal(items) {
  return `$${(totalCents(items) / 100).toFixed(2)}`;
}
