import { describe, expect, it } from 'vitest';
import { FINAL_HOURLY_REPORT_HORIZON, resolveDaySettlement } from './day-settlement';

describe('resolveDaySettlement', () => {
    it('keeps a day an estimate until its final hourly report has loaded, whatever its age', () => {
        const settlement = resolveDaySettlement(['2026-12-15'], [], [{ bucketDate: '2026-12-15', clicks: 2100, spend: '700.00' }], [{ bucketDate: '2026-12-15', clicks: 2100, spend: '700.00' }]);

        expect(settlement.get('2026-12-15')).toEqual({ status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED' });
    });

    it('marks Dec 13 an estimate while the day-3 daily report undercounts the final hourly report', () => {
        const settlement = resolveDaySettlement(
            ['2026-12-13'],
            ['2026-12-13'],
            [{ bucketDate: '2026-12-13', clicks: 2133, spend: '761.85' }],
            [{ bucketDate: '2026-12-13', clicks: 2335, spend: '831.06' }]
        );

        expect(settlement.get('2026-12-13')).toEqual({ status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH' });
    });

    it('settles a day once daily and hourly agree to the cent and click', () => {
        const settlement = resolveDaySettlement(
            ['2026-12-13', '2026-12-14'],
            ['2026-12-13', '2026-12-14'],
            [
                { bucketDate: '2026-12-13', clicks: 2335, spend: '831.06' },
                { bucketDate: '2026-12-14', clicks: 1620, spend: '561.99' },
            ],
            [
                { bucketDate: '2026-12-13', clicks: 2335, spend: '831.07' },
                { bucketDate: '2026-12-14', clicks: 1620, spend: '561.99' },
            ]
        );

        expect(settlement.get('2026-12-13')).toEqual({ status: 'SETTLED' });
        expect(settlement.get('2026-12-14')).toEqual({ status: 'SETTLED' });
    });

    it('needs clicks to match exactly and spend within one cent', () => {
        const settlement = resolveDaySettlement(
            ['2026-12-13', '2026-12-14'],
            ['2026-12-13', '2026-12-14'],
            [
                { bucketDate: '2026-12-13', clicks: 2335, spend: '831.06' },
                { bucketDate: '2026-12-14', clicks: 1620, spend: '561.99' },
            ],
            [
                { bucketDate: '2026-12-13', clicks: 2334, spend: '831.06' },
                { bucketDate: '2026-12-14', clicks: 1620, spend: '562.01' },
            ]
        );

        expect(settlement.get('2026-12-13')).toEqual({ status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH' });
        expect(settlement.get('2026-12-14')).toEqual({ status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH' });
    });

    it('settles a final day with no activity in either source', () => {
        expect(resolveDaySettlement(['2026-12-13'], ['2026-12-13'], [], []).get('2026-12-13')).toEqual({ status: 'SETTLED' });
    });

    it('settles a day before the horizon on the daily-vs-hourly match alone', () => {
        const settlement = resolveDaySettlement(
            ['2026-11-20', '2026-11-21'],
            [],
            [
                { bucketDate: '2026-11-20', clicks: 1800, spend: '640.12' },
                { bucketDate: '2026-11-21', clicks: 1750, spend: '600.00' },
            ],
            [
                { bucketDate: '2026-11-20', clicks: 1800, spend: '640.13' },
                { bucketDate: '2026-11-21', clicks: 1702, spend: '581.40' },
            ]
        );

        expect(settlement.get('2026-11-20')).toEqual({ status: 'SETTLED' });
        expect(settlement.get('2026-11-21')).toEqual({ status: 'ESTIMATE', reason: 'DAILY_HOURLY_MISMATCH' });
    });

    it('keeps a pre-horizon day an estimate when it has daily rows but no hourly rows to check', () => {
        const settlement = resolveDaySettlement(['2025-11-20', '2025-11-21'], [], [{ bucketDate: '2025-11-20', clicks: 12, spend: '4.00' }], []);

        expect(settlement.get('2025-11-20')).toEqual({ status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED' });
        expect(settlement.get('2025-11-21')).toEqual({ status: 'SETTLED' });
    });

    it('needs the final hourly report from the horizon on, even when daily and hourly match', () => {
        const settlement = resolveDaySettlement(
            [FINAL_HOURLY_REPORT_HORIZON],
            [],
            [{ bucketDate: FINAL_HOURLY_REPORT_HORIZON, clicks: 10, spend: '5.00' }],
            [{ bucketDate: FINAL_HOURLY_REPORT_HORIZON, clicks: 10, spend: '5.00' }]
        );

        expect(settlement.get(FINAL_HOURLY_REPORT_HORIZON)).toEqual({ status: 'ESTIMATE', reason: 'FINAL_HOURLY_REPORT_NOT_LOADED' });
    });
});
