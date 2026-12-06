# Release Process

This document defines the manual, agent-assisted release flow for BidBeacon.

## Version Scheme

BidBeacon uses one shared SemVer release version across surfaces:

- App/server: `package.json#version`
- API client: `packages/bidbeacon-api-client/package.json#version`
- CLI: `packages/bidbeacon-cli/package.json#version`
- Git tag: `vX.Y.Z`

This is a strict lockstep rule: server/app, API client, and CLI versions must always be identical.
The API client and CLI are private. Nothing in this repo publishes to npm.

## Day-to-Day Development

- Commit normally. Not every commit needs a version bump.
- Keep commit subjects descriptive so release summaries are easy to generate.
- Keep feature notes in PRs/commits; consolidate them when cutting a release.
- Do not add or maintain an `Unreleased` section in `CHANGELOG.md`.

## Public Contract Changes

The CLI, typed HTTP client, and MCP operation names are one public contract. Removing or renaming a procedure, changing an input shape, or changing an output shape is a breaking client release and requires a major SemVer bump under the current policy. Regenerate `src/app-router.d.ts` and `dist/`, update the CLI README and API-client docs, and add the versioned changelog entry in the same change.

During implementation or review, do not create a release, tag, push, or deploy. Cut the version with the checklist below.

## Version-Bump Commit Convention

- Every release/version-bump commit message must include `version bump vX.Y.Z`.
- Use this exact format for the release commit subject: `feat: version bump vX.Y.Z`.
- This keeps version bumps searchable in git history and easy for agents to anchor changelog ranges.

## Release Trigger (Agent-Driven)

When ready, ask the agent directly, for example:

- `version bump bidbeacon to v0.5.0`

The agent should perform this checklist:

1. Determine the commit range since the previous version bump:
   - Prefer git tags: `<previous-tag>..HEAD`.
   - If tags are missing, find the latest commit whose subject contains `version bump v`.
   - If local history is incomplete or ambiguous, use GitHub Releases/Compare for the same range (`previous-tag...HEAD`) and use merged PRs from that window.
   - If both tags and release commits are unavailable, use the previous version header in `CHANGELOG.md` as a last-resort cutoff and document that assumption.
2. Review all commits in that range and summarize user-facing changes (features, fixes, behavior changes, docs) into grouped changelog bullets.
3. Add a new versioned section at the top of `CHANGELOG.md`:
   - Format: `## vX.Y.Z - YYYY-MM-DD`
   - `CHANGELOG.md` is only updated during version bumps.
   - Never create `## Unreleased`.
4. Update the shared release version to `X.Y.Z`.
   - `package.json` `version`
   - `packages/bidbeacon-api-client/package.json` `version`
   - `packages/bidbeacon-cli/package.json` `version`
   - `bun run version:check` fails when these or the top `CHANGELOG.md` version disagree.
5. Run `bun run lint:fix`.
6. Run `bun run api-client:build`.
7. Run `bun run version:check`.
8. Build CLI artifacts with `bun run cli:build`.
9. Run `bun run test`.
10. Do not tag or open a GitHub Release from the version-bump commit. Tag after it is in production (see below).

## Completion Criteria

The version-bump commit is complete when all are true:

- Shared versions updated (`package.json`, `packages/bidbeacon-cli/package.json`, and `packages/bidbeacon-api-client/package.json`).
- `bun run version:check` passes.
- `CHANGELOG.md` has a new versioned section for that release.
- `bun run lint:fix`, `bun run version:check`, `bun run api-client:build`, `bun run cli:build`, and `bun run test` have succeeded.
- Release commit uses `feat: version bump vX.Y.Z`.
- The commit does not create `vX.Y.Z`.

## Tag

Nothing publishes to npm. After the version-bump commit is in production, tag it:

```bash
git tag vX.Y.Z <version-bump-sha>
git push origin vX.Y.Z
```

Create GitHub Release notes from the matching changelog section and publish the release:

```bash
mkdir -p .context
awk 'BEGIN{capture=0} /^## vX.Y.Z - /{capture=1; next} /^## v[0-9]/{if(capture) exit} capture{print}' CHANGELOG.md > .context/release-vX.Y.Z-notes.md
gh release create vX.Y.Z --title "vX.Y.Z" --notes-file .context/release-vX.Y.Z-notes.md
```
