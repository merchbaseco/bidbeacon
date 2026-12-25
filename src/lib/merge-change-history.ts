import type { InferInsertModel } from 'drizzle-orm';
import type { entityChangeHistory } from '@/db/schema';
import type { EntityChangeSource } from './entity-change-history';

type ChangeRow = InferInsertModel<typeof entityChangeHistory>;
type StoredChange = Pick<ChangeRow, 'entityType' | 'entityId' | 'fieldName' | 'newValue' | 'changedAt' | 'source'> & { id: string };
type AmazonChange = { row: ChangeRow; records: Map<string, StoredChange> };

const KEEP_ORDER: EntityChangeSource[] = ['bidbeacon', 'ams', 'change_history'];
// WARNING: We date our own change when Amazon's answer arrives. Three slow attempts put that about three minutes after Amazon's time.
const MAX_CLOCK_GAP_MS = 5 * 60_000;

export const mergeChangeHistory = (stored: StoredChange[], amazonRows: ChangeRow[]) => {
    const storedByChange = groupBy(stored, toChangeKey);
    const changesByField = groupBy([...stored, ...amazonRows], toFieldKey);
    const distinctRows = new Map(amazonRows.map(row => [`${toChangeKey(row)}|${row.changedAt.getTime()}`, row]));
    const changes: AmazonChange[] = [...distinctRows.values()].map(row => ({ row, records: new Map() }));

    const candidates = changes
        .flatMap(change => (storedByChange.get(toChangeKey(change.row)) ?? []).map(record => ({ change, record, gapMs: Math.abs(change.row.changedAt.getTime() - record.changedAt.getTime()) })))
        .filter(({ record, gapMs }) => gapMs <= (record.source === 'change_history' ? 0 : MAX_CLOCK_GAP_MS))
        .filter(({ change, record }) => !(changesByField.get(toFieldKey(record)) ?? []).some(other => isOtherValueBetween(other, change.row, record)))
        .sort((left, right) => left.gapMs - right.gapMs);

    const matchedIds = new Set<string>();
    for (const { change, record } of candidates) {
        if (matchedIds.has(record.id) || change.records.has(record.source)) {
            continue;
        }
        matchedIds.add(record.id);
        change.records.set(record.source, record);
    }

    return {
        rowsToInsert: changes.filter(change => change.records.size === 0).map(change => change.row),
        duplicateIds: changes.flatMap(change =>
            KEEP_ORDER.flatMap(source => change.records.get(source) ?? [])
                .slice(1)
                .map(record => record.id)
        ),
    };
};

type Change = Pick<ChangeRow, 'entityType' | 'entityId' | 'fieldName' | 'newValue' | 'changedAt'>;

const isOtherValueBetween = (other: Change, left: Change, right: Change) => {
    const [start, end] = left.changedAt < right.changedAt ? [left.changedAt, right.changedAt] : [right.changedAt, left.changedAt];
    return other.changedAt > start && other.changedAt < end && toComparableValue(other.newValue) !== toComparableValue(left.newValue);
};

const toFieldKey = (change: Change) => JSON.stringify([change.entityType, change.entityId, change.fieldName]);

const toChangeKey = (change: Change) => `${toFieldKey(change)}|${JSON.stringify(toComparableValue(change.newValue))}`;

const groupBy = <T>(items: T[], toKey: (item: T) => string) => {
    const groups = new Map<string, T[]>();
    for (const item of items) {
        const group = groups.get(toKey(item));
        if (group) {
            group.push(item);
        } else {
            groups.set(toKey(item), [item]);
        }
    }
    return groups;
};

const toComparableValue = (value: string | null | undefined) => {
    const amount = value?.trim() ? Number(value) : Number.NaN;
    return Number.isFinite(amount) ? amount : (value ?? null);
};
