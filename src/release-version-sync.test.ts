import { describe, expect, it } from 'vitest';
import { assertReleaseVersionSync } from './lib/release-version-sync';

describe('release version sync', () => {
    it('keeps the app, client and CLI versions aligned with the changelog', async () => {
        await expect(assertReleaseVersionSync()).resolves.toBeUndefined();
    });
});
