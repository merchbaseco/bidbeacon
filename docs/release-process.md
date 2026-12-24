# Releases

The server, the typed client and the CLI share one version, `vX.Y.Z`. All are private and nothing is published to npm. Every push to `main` deploys, so a release only marks a version; it does not ship anything.

A removed or renamed operation, or an incompatible input or output, is a major version.

1. Collect the changes since the last tag.
2. Add `## vX.Y.Z - YYYY-MM-DD` at the top of `CHANGELOG.md`. There is no "Unreleased" section.
3. Set the version in `package.json`, `packages/bidbeacon-api-client/package.json` and `packages/bidbeacon-cli/package.json`.
4. Run `bun run api-client:build`, `bun run cli:build` and `bun run check`, which also compares the versions.
5. Commit as `feat: version bump vX.Y.Z` and push.
6. Once `/api/live` reports that commit, tag it:

```bash
git tag vX.Y.Z <sha>
git push origin vX.Y.Z
gh release create vX.Y.Z --title "vX.Y.Z" --notes-file <the changelog section>
```
