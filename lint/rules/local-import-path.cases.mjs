import path from 'node:path';
import { testRule } from './case-tester.mjs';
import { localImportPath } from './local-import-path.mjs';

const at = file => path.resolve(file);

testRule('local-import-path', localImportPath, {
    invalid: [
        { code: 'import { a } from "./a.js"', errors: 1, filename: at('src/lib/b.ts') },
        { code: 'import { a } from "@/lib/a.js"', errors: 1, filename: at('src/lib/b.ts') },
        { code: 'export * from "./a.js"', errors: 1, filename: at('src/lib/b.ts') },
        { code: 'await import("./a.js")', errors: 1, filename: at('src/lib/b.ts') },
        { code: 'import { a } from "../db/a"', errors: 1, filename: at('src/lib/b.ts') },
        { code: 'import { a } from "../src/db/a"', errors: 1, filename: at('scripts/b.ts') },
    ],
    valid: [
        { code: 'import { a } from "./a"', filename: at('src/lib/b.ts') },
        { code: 'import { a } from "@/db/a"', filename: at('src/lib/b.ts') },
        { code: 'import { a } from "../../packages/cli/src/a"', filename: at('tests/cli/b.ts') },
        { code: 'import { a } from "sdk/client/index.js"', filename: at('src/lib/b.ts') },
        { code: 'import data from "./a.json"', filename: at('src/lib/b.ts') },
    ],
});
