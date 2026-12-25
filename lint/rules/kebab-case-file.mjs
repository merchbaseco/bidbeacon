import path from 'node:path';

const kebabCase = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

export const kebabCaseFile = {
    meta: {
        messages: { name: 'Name this file in kebab-case: `{{suggested}}`.' },
        schema: [],
        type: 'problem',
    },
    create(context) {
        return {
            Program(node) {
                const name = path.basename(context.filename);
                if (kebabCase.test(name)) {
                    return;
                }
                const suggested = name
                    .replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2')
                    .replaceAll(/[_\s]+/g, '-')
                    .toLowerCase();
                context.report({ data: { suggested }, messageId: 'name', node });
            },
        };
    },
};
