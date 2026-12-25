import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const localScript = /^(?:\.{1,2}\/|@\/).*\.js$/;

export const localImportPath = {
    meta: {
        messages: {
            alias: 'Import `{{suggested}}` instead of climbing folders.',
            extension: 'Import local files without `.js`.',
        },
        schema: [],
        type: 'problem',
    },
    create(context) {
        const check = node => {
            const specifier = node.source?.value;
            if (typeof specifier !== 'string') {
                return;
            }
            if (localScript.test(specifier)) {
                context.report({ messageId: 'extension', node: node.source });
            }
            if (specifier.startsWith('../')) {
                const target = path.relative(repoRoot, path.resolve(path.dirname(context.filename), specifier)).replaceAll(path.sep, '/');
                if (target.startsWith('src/')) {
                    context.report({ data: { suggested: `@/${target.slice('src/'.length)}` }, messageId: 'alias', node: node.source });
                }
            }
        };
        return {
            ExportAllDeclaration: check,
            ExportNamedDeclaration: check,
            ImportDeclaration: check,
            ImportExpression: check,
        };
    },
};
