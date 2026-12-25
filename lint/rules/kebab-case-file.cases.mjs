import { testRule } from './case-tester.mjs';
import { kebabCaseFile } from './kebab-case-file.mjs';

testRule('kebab-case-file', kebabCaseFile, {
    invalid: [
        { code: 'let a', errors: 1, filename: 'src/ListingCard.tsx' },
        { code: 'let a', errors: 1, filename: 'src/listing_card.ts' },
    ],
    valid: [
        { code: 'let a', filename: 'src/listing-card.tsx' },
        { code: 'let a', filename: 'src/listing-card.test.ts' },
        { code: 'let a', filename: 'src/job-runtime.render-check.ts' },
    ],
});
