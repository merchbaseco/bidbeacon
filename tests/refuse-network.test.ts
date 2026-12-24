import https from 'node:https';
import { describe, expect, it } from 'vitest';

const refused = /Tests may not reach the network/;

describe('test network guard', () => {
    it('refuses fetch and https to outside hosts', async () => {
        const error = await fetch('https://advertising-api.amazon.com/').catch((reason: Error) => reason);
        expect((error as Error).cause).toMatchObject({ message: expect.stringMatching(refused) });
        expect(() => https.get('https://advertising-api.amazon.com/')).toThrow(refused);
    });
});
