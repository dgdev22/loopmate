# LoopMate creator workflow — January 1–3, 2027

## Product principle

Make music content without knowing video editing. Local-first, no forced account,
no watermark, no removal of existing free functionality. Keep the current MIT
license and free core (including current playlist, looping, concatenation,
timestamps, existing audio features and queue). Do not retroactively paywall
these features or change the license. The README promises a free open-source
tool; explain any **new optional Pro workflows** transparently before launch.

## Target experiences

- YouTube creator: choose music and optional cover, select intended duration,
  produce video plus editable chapter text, optionally upload after explicit
  confirmation in a future version.
- Cafe/background music: choose existing music, create a long playback file,
  play locally without cloud dependencies.
- Keep Image + Music, Loop Video, Concat and Settings usable; group future
  specialist tools without expanding the main navigation unnecessarily.

## January 1: free workflow, regression baseline

- [x] Review the existing Electron/React TypeScript/FFmpeg pipelines; reuse rather
  than duplicate. Keep Windows Store AppX identity and macOS/Windows builds.
- [x] Let completed queue/history videos become inputs to the loop page directly.
- [x] Add 1 h / 3 h / 10 h presets; compute full-copy counts and display estimated
  length. Do not claim an exact duration while using stream copy.
- [x] Reject invalid iteration counts in the UI and Electron main process; avoid
  infinite FFmpeg looping, stale duration estimates, and overwrites.
- [x] Unit tests and a real tiny synthetic video+silent audio smoke test in
  existing Jest CI. Do not render a 10-hour fixture in CI.

## January 2: optional Pro prototype (decision gate)

- [x] Add reusable, locally persisted templates: cover, ordered tracks,
  padding and fade settings; explicit save/load/delete. Target duration and
  output directory per template are deferred.
- [x] Apply templates to newly selected tracks, split into one video per track
  or groups of N tracks, preview the selection and enqueue all jobs together.
  Preserve existing free rendering and queue features.
- [x] Keep the MIT/public implementation (including the Pro orchestration).
  A source build can be modified by its owner; charge for the convenience of
  the packaged Store edition, not secrecy or DRM.
- [x] Add an entitlement boundary in Electron main. Developer preview is
  limited to unpackaged non-Store development; no commerce provider means
  packaged Pro operations are unavailable. Recheck access on each new template
  or batch operation. Already accepted rendering jobs are ordinary free jobs
  and can resume without a purchase.
- [x] Add a quiet collapsible Pro panel. No fake checkout or paywall after
  processing.
- [x] Persist queue snapshots, give each job a unique ID, wait for cancellation
  to settle before starting the next job, and offer resume/remove for
  interrupted rendering.

### Try the preview

Run `npm ci` and `npm run dev` from the source checkout on a supported
desktop. Open **Image + Music** → **Creator templates**. Set an optional
cover and playlist, save a named template, choose new audio files, select the
number of tracks per video, and queue. The panel labels developer preview.
Templates hold local file references, not copies; removed or moved files need
to be selected again. No sign-in, server, subscription, YouTube upload, or
payment is implemented. The free operations do not depend on Pro.

For a quick regression, run `npm test -- --runInBand` and
`npx playwright install chromium && npm run test:e2e`. CI runs the short
media smoke test plus renderer E2E with a mocked Electron bridge.
A renderer E2E does not substitute for a real Electron/Windows Store test.

## January 3: release candidate, not guaranteed Store publication

- [ ] Keep the existing free Store listing. Proposed first commercial tier:
  a one-time durable Pro add-on; confirm the final localized price in Partner Center.
- [ ] In Partner Center: create the add-on; use its actual product identifier
  and localized price; confirm policies and packaging; test in a Store-installed
  Windows build. Windows.Services.Store needs a desktop-compatible bridge,
  including appropriate window initialization for purchase UI. Do not assume
  a Store build flag is proof of a purchase.
- [ ] Implement and verify status/restore/purchase with the real commerce provider.
  Do not ship a fake purchase button, development unlock, or embedded secret.
  For non-Store builds, keep the free experience available; choose any separate
  paid provider later. Keep donation UI restrictions for the Store.
- [ ] Test free/paid/unavailable/canceled/refunded or revoked states, offline use,
  clean install, upgrade from free, restart, and older queue/history data.
- [x] Add real media smoke test on a very short synthetic fixture and renderer
  UI E2E cases for free/preview, batch cancellation and interrupted jobs.
- [ ] Validate actual Store-installed Windows app, licensing and packaging.
- [ ] Review FFmpeg redistribution notices/source obligations and third-party
  libraries before selling; verify the actual bundled build's licenses.
- [ ] If payment integration or review is not ready, release only the free
  improvements or keep a Pro preview on a review branch. No Store submission
  without owner confirmation. Store review duration is outside this plan.

## Later

Exact duration (with correct final track trimming and timestamps), audio-only
exports for cafe owners, output folder presets, crossfade/normalization if not
already covered, exportable video metadata, and official YouTube OAuth/API upload
with explicit consent and rights reminders. Avoid automatic posting without
review, new server costs or general-purpose editing scope.

## References

- [MIT license](../LICENSE.md)
- [Microsoft: in-app purchases and trials](https://learn.microsoft.com/en-us/windows/uwp/monetize/in-app-purchases-and-trials)
- [Microsoft: enable app and add-on purchases](https://learn.microsoft.com/en-us/windows/uwp/monetize/enable-in-app-purchases-of-apps-and-add-ons)
- [Existing Store build checklist](../STORE_BUILD_CHECKLIST.md)
