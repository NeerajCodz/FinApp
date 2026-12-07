# Changesets and releases

Add a changeset for shipped web, mobile, UI, or backend behavior. Changesets are reviewed and applied as part of the release process:

```sh
bunx changeset
```

Select the affected **@finapp/web**, **@finapp/mobile**, and/or **@finapp/ui** packages and choose the SemVer level. The Convex backend is not a workspace package, so update its component version through the root script:

```sh
bun run version:bump backend patch
```

Product and component versions are synchronized through **version.json** and the version scripts. Do not hand-edit generated app manifests or **convex/shared/version.ts**.

To apply pending changesets and prepare a release:

```sh
bun run version:release
bun run version:check
```

The workflow, compatibility rules, build numbers, and release tags are documented in [versioning](../docs/versioning.md).
