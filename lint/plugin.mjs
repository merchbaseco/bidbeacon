import { kebabCaseFile } from './rules/kebab-case-file.mjs';
import { localImportPath } from './rules/local-import-path.mjs';

export default {
    meta: { name: 'bidbeacon' },
    rules: {
        'kebab-case-file': kebabCaseFile,
        'local-import-path': localImportPath,
    },
};
