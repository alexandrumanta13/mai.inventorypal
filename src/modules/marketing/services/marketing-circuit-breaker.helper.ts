export interface CircuitBreakerMetrics {
  sentCount: number;
  hardBounceCount: number;
  complaintCount: number;
  minSentSample?: number;
  maxHardBounceRate?: number;
  maxComplaintRate?: number;
}

export interface CircuitBreakerDecision {
  tripped: boolean;
  reason: string | null;
  hardBounceRate: number;
  complaintRate: number;
}

export const DEFAULT_CIRCUIT_MIN_SENT = 50;
export const DEFAULT_MAX_HARD_BOUNCE_RATE = 0.03; // 3.0%
export const DEFAULT_MAX_COMPLAINT_RATE = 0.0008; // 0.08%

export function evaluateCampaignCircuitBreaker(
  metrics: CircuitBreakerMetrics,
): CircuitBreakerDecision {
  const sent = Math.max(0, Number(metrics.sentCount || 0));
  const hardBounces = Math.max(0, Number(metrics.hardBounceCount || 0));
  const complaints = Math.max(0, Number(metrics.complaintCount || 0));
  const minSample = metrics.minSentSample ?? DEFAULT_CIRCUIT_MIN_SENT;
  const maxBounceRate = metrics.maxHardBounceRate ?? DEFAULT_MAX_HARD_BOUNCE_RATE;
  const maxComplaintRate = metrics.maxComplaintRate ?? DEFAULT_MAX_COMPLAINT_RATE;

  const hardBounceRate = sent > 0 ? hardBounces / sent : 0;
  const complaintRate = sent > 0 ? complaints / sent : 0;

  if (sent < minSample) {
    return {
      tripped: false,
      reason: null,
      hardBounceRate,
      complaintRate,
    };
  }

  if (complaints > 0 && complaintRate >= maxComplaintRate) {
    return {
      tripped: true,
      reason: `circuit_breaker:complaint_rate_exceeded (${(complaintRate * 100).toFixed(3)}% >= ${(maxComplaintRate * 100).toFixed(2)}%)`,
      hardBounceRate,
      complaintRate,
    };
  }

  if (hardBounces > 0 && hardBounceRate >= maxBounceRate) {
    return {
      tripped: true,
      reason: `circuit_breaker:hard_bounce_rate_exceeded (${(hardBounceRate * 100).toFixed(2)}% >= ${(maxBounceRate * 100).toFixed(1)}%)`,
      hardBounceRate,
      complaintRate,
    };
  }

  return {
    tripped: false,
    reason: null,
    hardBounceRate,
    complaintRate,
  };
}

export interface DilutionCandidate {
  id: number;
  isEngaged: boolean;
}

/**
 * Selects up to `maxBatchSize` recipients while keeping unengaged (>180d, 0 opens/clicks)
 * recipients at or below `maxUnengagedSharePercent` (default 20% -> 80/20 dilution rule).
 */
export function selectDilutedBatch<T extends DilutionCandidate>(
  candidates: T[],
  maxBatchSize: number,
  maxUnengagedSharePercent = 20,
  alreadySentTodayCount = 0,
  alreadySentTodayUnengagedCount = 0,
): { selected: T[]; engagedSelected: number; unengagedSelected: number; heldByDilution: number } {
  const limit = Math.max(0, Math.floor(maxBatchSize));
  if (limit === 0 || !candidates.length) {
    return { selected: [], engagedSelected: 0, unengagedSelected: 0, heldByDilution: 0 };
  }

  const share = Math.min(100, Math.max(0, Number(maxUnengagedSharePercent))) / 100;
  const engaged = candidates.filter((c) => c.isEngaged);
  const unengaged = candidates.filter((c) => !c.isEngaged);

  const selected: T[] = [];
  let engagedSelected = 0;
  let unengagedSelected = 0;

  // Take engaged recipients first (ordered by recency)
  for (const item of engaged) {
    if (selected.length >= limit) break;
    selected.push(item);
    engagedSelected++;
  }

  // How many unengaged recipients can we add without exceeding `share` of (today + batch)?
  const remainingSlots = limit - selected.length;
  if (remainingSlots > 0 && unengaged.length > 0 && share > 0) {
    for (const item of unengaged) {
      if (selected.length >= limit) break;
      const prospectiveTotal = alreadySentTodayCount + selected.length + 1;
      const prospectiveUnengaged = alreadySentTodayUnengagedCount + unengagedSelected + 1;
      if (share >= 1 || prospectiveUnengaged / prospectiveTotal <= share + 1e-9) {
        selected.push(item);
        unengagedSelected++;
      } else {
        break;
      }
    }
  }

  const heldByDilution = Math.max(
    0,
    Math.min(unengaged.length - unengagedSelected, limit - selected.length),
  );

  return {
    selected,
    engagedSelected,
    unengagedSelected,
    heldByDilution,
  };
}
