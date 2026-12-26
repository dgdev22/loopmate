# LoopMate development and release rules

Follow the repository's .cursorrules for coding, localization and commit confirmation.

## Quality and release

- A fix should add or update a regression test of the actual behavior, not a copy of the implementation or a test that only calls its own mock.
- Run `npm run lint`, `npm run test:all`, and `npm run test:e2e` before proposing changes. Use silent/generated media fixtures, never downloaded music.
- Run `npm run test:native` against a newly built candidate on the target platform when possible. Do not claim tests that you have not executed passed.
- The shared workflow `.github/workflows/quality.yml` is called by CI and the release pipeline. Keep the required release dependency graph and native package tests intact. Do not skip tests, suppress failures, allow empty suites, or use unconditional publication to make a release green.
- For release work explicitly authorized by the owner: merge reviewed code to main, verify the intended version and CI, and push a new stable version tag (vMAJOR.MINOR.PATCH) on that commit. Let the Verified release workflow create and publish the release after all jobs pass. Never publish through a direct release API/CLI or another workflow to bypass that gate.
- Do not force-move published tags. A failed release is not complete; diagnose the failing test/build first, then rerun the same commit or release a corrected commit with a new tag.
- Include tests for new critical features in the shared quality checks and/or native suite as appropriate.
- Existing full TypeScript check debt, signing, Store submission and large-media/cancellation coverage are tracked limitations; report them accurately rather than treating a green smoke test as proof of all behavior.

See docs/release-gate.md for the workflow and local verification commands.
