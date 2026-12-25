import type { DailyTargetRefreshResult } from './refresh-daily-target-performance';

type RecordedDateState = { outcome?: unknown; reason?: unknown; rowsDerived?: unknown };

export const toRecordedDateState = (result: Pick<DailyTargetRefreshResult, 'outcome' | 'rowsDerived' | 'decision'>) => ({
    outcome: result.outcome,
    reason: result.decision.reason,
    rowsDerived: result.rowsDerived,
});

export const hasDateStateChanged = (previous: RecordedDateState | undefined, current: ReturnType<typeof toRecordedDateState>) =>
    !previous || previous.outcome !== current.outcome || previous.reason !== current.reason || Number(previous.rowsDerived) !== current.rowsDerived;
