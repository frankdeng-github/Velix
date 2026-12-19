/**
 * Scroll-velocity 3-page lookahead prefetch scheduler.
 * Prioritizes pages in the direction of scroll while staying within [1, totalPages].
 */
export interface PrefetchPlan {
  currentPage: number;
  direction: 1 | -1;
  pagesToPrefetch: number[];
}

export class PrefetchScheduler {
  private lastPage = 1;
  private lastTimestamp = 0;
  private readonly lookahead: number;

  constructor(lookahead = 3) {
    this.lookahead = lookahead;
  }

  computePlan(currentPage: number, totalPages: number, nowMs = Date.now()): PrefetchPlan {
    const dt = Math.max(1, nowMs - this.lastTimestamp);
    const delta = currentPage - this.lastPage;
    const direction: 1 | -1 = delta < 0 ? -1 : 1;
    const velocity = Math.abs(delta) / dt; // pages per ms

    this.lastPage = currentPage;
    this.lastTimestamp = nowMs;

    const effectiveLookahead = velocity > 0.005 ? this.lookahead + 1 : this.lookahead;
    const pagesToPrefetch: number[] = [];

    for (let i = 1; i <= effectiveLookahead; i++) {
      const target = currentPage + direction * i;
      if (target >= 1 && target <= totalPages) {
        pagesToPrefetch.push(target);
      }
    }

    // Also keep 1 page behind warm if room
    const behind = currentPage - direction;
    if (behind >= 1 && behind <= totalPages) {
      pagesToPrefetch.push(behind);
    }

    return {
      currentPage,
      direction,
      pagesToPrefetch,
    };
  }
}
