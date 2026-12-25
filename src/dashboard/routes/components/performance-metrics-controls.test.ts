import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PerformanceMetricsControls } from '@/dashboard/routes/components/performance-metrics-controls';

const counts = { impressions: 100, clicks: 10, purchases: 0, spend: 12.5 };
const noChanges = { impressions: 0, clicks: 0, purchases: 0, spend: 0, acos: 0 };

describe('the ACOS tile', () => {
    it('shows a dash when there were no sales', () => {
        expect(readAcosTile({ totals: { ...counts, acos: null }, changes: noChanges })).toBe('ACoS-');
    });

    it('shows a dash before the totals load', () => {
        expect(readAcosTile({})).toBe('ACoS-');
    });

    it('shows a real 0% and a real change', () => {
        expect(readAcosTile({ totals: { ...counts, acos: 0 }, changes: noChanges })).toBe('ACoS0.0%');
        expect(readAcosTile({ totals: { ...counts, acos: 25 }, changes: { ...noChanges, acos: -10 } })).toBe('ACoS25.0%-10%');
    });
});

const readAcosTile = (props: Parameters<typeof PerformanceMetricsControls>[0]) => {
    const text = renderToStaticMarkup(createElement(PerformanceMetricsControls, props)).replaceAll(/<[^>]+>/g, '');
    return text.slice(text.indexOf('ACoS'));
};
