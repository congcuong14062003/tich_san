
// Subscription months follow the Vietnam calendar and retain the local purchase time.
export function addBillingMonths(input: Date, months: number) {
  const vietnamOffset = 7 * 3600_000;
  const local = new Date(input.getTime() + vietnamOffset);
  const originalDay = local.getUTCDate();
  local.setUTCMonth(local.getUTCMonth() + months, 1);
  const lastDay = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(originalDay, lastDay));
  return new Date(local.getTime() - vietnamOffset);
}

export function subscriptionTerms<T extends { id: string; orderCode: number; paidAt: Date; durationMonths: number }>(orders: T[], reservations: { startsAt: Date; endsAt: Date }[] = []) {
  const sorted = [...orders].sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.orderCode - b.orderCode);
  let previousEnd: Date | undefined;
  return sorted.map(order => {
    let startsAt = previousEnd && previousEnd > order.paidAt ? previousEnd : order.paidAt;
    let endsAt = addBillingMonths(startsAt, order.durationMonths);
    for (const reserved of [...reservations].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
      if (startsAt < reserved.endsAt && endsAt > reserved.startsAt) {
        startsAt = reserved.endsAt;
        endsAt = addBillingMonths(startsAt, order.durationMonths);
      }
    }
    previousEnd = endsAt;
    return { order, startsAt, endsAt };
  });
}
