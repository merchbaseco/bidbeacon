import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { validateAccountManagementSkill } from '../scripts/account-management-skill-package';
import { MCP_TOOL_NAMES } from '../src/mcp/operation-definitions';

const sourceSkillDirectory = resolve('skills/bidbeacon-amazon-ads');
const temporaryDirectories: string[] = [];
const execFileAsync = promisify(execFile);
const expectedSkillFiles = [
    'SKILL.md',
    'agents/openai.yaml',
    'references/account-review.md',
    'references/add-recipe.md',
    'references/investigate-campaign.md',
    'references/investigate-product.md',
    'references/launch-campaign.md',
    'references/manage-negatives.md',
    'references/optimize-resource.md',
    'references/pause-or-archive.md',
    'references/recover-partial-launch.md',
];

describe('BidBeacon Amazon Ads skill package', () => {
    afterEach(async () => {
        await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { force: true, recursive: true })));
    });

    it('validates the source skill manifest and every referenced local file', async () => {
        await expect(validateAccountManagementSkill(sourceSkillDirectory)).resolves.toEqual({
            name: 'bidbeacon-amazon-ads',
            files: expectedSkillFiles,
        });
    });

    it('packages an exact self-contained copy through the production package command', async () => {
        const stagingDirectory = await mkdtemp(join(tmpdir(), 'bidbeacon-skill-package-'));
        temporaryDirectories.push(stagingDirectory);
        const distributionDirectory = join(stagingDirectory, 'dist', 'skills', 'bidbeacon-amazon-ads');

        await execFileAsync('bun', ['scripts/package-account-management-skill.ts', distributionDirectory], { cwd: resolve('.') });

        await expect(validateAccountManagementSkill(distributionDirectory)).resolves.toEqual({
            name: 'bidbeacon-amazon-ads',
            files: expectedSkillFiles,
        });
        for (const file of expectedSkillFiles) {
            await expect(readFile(join(distributionDirectory, file), 'utf8')).resolves.toBe(await readFile(join(sourceSkillDirectory, file), 'utf8'));
        }
    });

    it('uses only operation names exposed by the MCP', async () => {
        const markdown = (await Promise.all(expectedSkillFiles.filter(file => file.endsWith('.md')).map(file => readFile(join(sourceSkillDirectory, file), 'utf8')))).join('\n');
        const mentionedOperations = [...markdown.matchAll(/`(search|[a-z]+(?:_[a-z]+)+)`/g)].map(match => match[1]).filter(name => name !== 'change_event');

        expect(mentionedOperations.length).toBeGreaterThan(0);
        expect(mentionedOperations.every(operation => MCP_TOOL_NAMES.includes(operation as (typeof MCP_TOOL_NAMES)[number]))).toBe(true);
    });

    it('rejects malformed interface metadata and duplicate frontmatter', async () => {
        const skillDirectory = await createTemporarySkill();
        await writeFile(
            join(skillDirectory, 'agents', 'openai.yaml'),
            'interface:\n  display_name: ""\n  short_description: "Diagnose, optimize, and launch ad accounts"\n  default_prompt: "Use $bidbeacon-amazon-ads."\n'
        );
        await expect(validateAccountManagementSkill(skillDirectory)).rejects.toThrow('non-empty');

        const originalSkill = await readFile(join(sourceSkillDirectory, 'SKILL.md'), 'utf8');
        await writeFile(join(skillDirectory, 'agents', 'openai.yaml'), await readFile(join(sourceSkillDirectory, 'agents', 'openai.yaml'), 'utf8'));
        await writeFile(join(skillDirectory, 'SKILL.md'), originalSkill.replace('name: bidbeacon-amazon-ads', 'name: wrong\nname: bidbeacon-amazon-ads'));
        await expect(validateAccountManagementSkill(skillDirectory)).rejects.toThrow('duplicate name');
    });

    it('requires the model-facing description to identify the Amazon Ads domain', async () => {
        const skillDirectory = await createTemporarySkill();
        const skill = await readFile(join(skillDirectory, 'SKILL.md'), 'utf8');
        await writeFile(join(skillDirectory, 'SKILL.md'), skill.replaceAll('Amazon Ads', 'advertising'));

        await expect(validateAccountManagementSkill(skillDirectory)).rejects.toThrow('must identify Amazon Ads');
    });

    it('rejects a missing progressive-disclosure reference', async () => {
        const skillDirectory = await createTemporarySkill();
        await rm(join(skillDirectory, 'references', 'account-review.md'));

        await expect(validateAccountManagementSkill(skillDirectory)).rejects.toThrow('references missing local file references/account-review.md');
    });
});

const createTemporarySkill = async () => {
    const stagingDirectory = await mkdtemp(join(tmpdir(), 'bidbeacon-skill-validation-'));
    temporaryDirectories.push(stagingDirectory);
    const skillDirectory = join(stagingDirectory, 'bidbeacon-amazon-ads');
    await cp(sourceSkillDirectory, skillDirectory, { recursive: true });
    return skillDirectory;
};
