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
- [x] Export long audio-only playlists as 192 kbps MP3 or AAC/M4A, with
  1/3/10-hour presets or custom 1–720 minute targets. Maintain track order,
  loop/trim to target within codec framing tolerance, validate entitlement
  at execution, cancel safely, and publish the completed file beside the
  first track. Extra disk space is needed for a temporary lossless cycle.
  Video fades/padding do not apply to this workflow.
- [x] Add an optional publishing kit to completed video queue/history cards.
  Edit title, description, chapters, tags, and intended visibility (defaults
  to private); validate metadata, warn about unsuitable chapter markers,
  copy prepared fields, or save TXT/JSON through the native save dialog.
  No media upload, OAuth, Google account, or absolute media path in the export.
  Existing timestamp copying remains free.
- [x] Preserve existing free rendering and queue features.
- [x] Keep the MIT/public implementation (including the Pro orchestration).
  A source build can be modified by its owner; charge for the convenience of
  the packaged Store edition, not secrecy or DRM.
- [x] Add an entitlement boundary in Electron main. Developer preview is
  limited to unpackaged non-Store development; no commerce provider means
  packaged Pro operations are unavailable. Recheck access on each new template
  or batch operation. Batch-created video jobs are ordinary free jobs and
  can resume without a purchase; new audio-only jobs check entitlement again
  when they start or resume.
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
For long audio, select tracks in the main playlist and expand the Pro panel,
choose duration and format, then queue the export. The render does not
include video or use video transition settings.
After completing a video, choose **YouTube publishing kit** in its queue or
history card. The existing chapter markers become editable draft text; you
can copy title/description or save metadata as TXT/JSON. Visibility is
an intended setting for manual upload, not a change to any online video.
Templates hold local file references, not copies; removed or moved files need
to be selected again. No sign-in, server, subscription, YouTube upload, or
payment is implemented. The free operations do not depend on Pro.

For a quick regression, run `npm test -- --runInBand` and
`npx playwright install chromium && npm run test:e2e`. CI runs the short
media smoke test plus renderer E2E with a mocked Electron bridge.
A renderer E2E does not substitute for a real Electron/Windows Store test.

Run `npm test -- --runInBand --coverage` to generate coverage reports, including
the three main-process creator services. CI fails when the scoped coverage
thresholds in `jest.config.js` are missed and saves an Actions coverage artifact.
The initial local measurement (January 2, 2027, 136 tests) reported line/branch
coverage of 100%/87.87% for creatorAudio, 98.85%/85.71% for creatorPro,
100%/100% for creatorPublish, 100%/98.86% for publishKit, and 100%/100%
for queueState and loopDuration. These are unit-test instrumentation figures,
not whole Electron app coverage; the renderer and actual packaged Store app
need separate E2E verification.

Follow-up persistence regression suite: 151 local Jest tests across 17 suites.
The instrumented report measured 97.8% lines and 89.34% branches, with
100% lines for history, settings and shared settings validation. History
and settings now have scoped coverage gates as well. The history tests cover
old records, invalid snapshots, storage quota retries, failed deletion/clear,
and StrictMode; settings test both persisted and failed IPC reads/writes.

### Smart Concat regression checks

The original analyzer was not imported by the Electron main handler. Matching
H.264 streams can now use stream copy only after FFprobe verifies stream layout,
codec configuration (including extradata hash), time base, dimensions, pixel
format and audio configuration. Effects and unverified/mismatched streams take
the existing re-encoding path. In particular, the previously unreachable
sample-rate-only resample optimization is not enabled until cancellation of its
intermediate jobs is tracked. These checks are deliberately conservative and do
not guarantee compatibility for every container or codec.

Run `npm test -- --runInBand smartConcat` for tiny synthetic video/silent-audio
fixtures; the test probes, concatenates, and decodes an actual output. It also
checks mismatched inputs, effects, malformed inputs and line-break rejection
before concat file creation. This tests the analysis and selection functions
and FFmpeg binary, not the full native Electron IPC handler. Coverage of the
analyzer is enforced separately in Jest.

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

Exact video duration (with correct final track trimming and timestamps),
output folder presets, crossfade/normalization if not
already covered, and official YouTube OAuth/API upload
with explicit consent and rights reminders. Avoid automatic posting without
review, new server costs or general-purpose editing scope.

## Production integration gates (not yet implemented)

### Microsoft Store

- Create a durable Pro add-on in Partner Center; confirm its actual Store ID,
  SKU/offer identity and localized price. Keep this configuration in main
  rather than accepting a product ID, price or entitlement from the renderer.
- In a Store-installed Windows package, use a native Windows.Services.Store
  bridge. Associate StoreContext with the owning window (HWND); invoke
  purchase UI on the UI thread and do not run the app elevated.
- Use GetAppLicenseAsync and the matching durable entry in AddOnLicenses
  as the authoritative entitlement. A purchase status of Succeeded or
  AlreadyPurchased alone is not sufficient: refresh and verify entitlement.
  Restore refreshes the existing Store license, not a second purchase.
  Handle delayed license propagation, cancellation, offline cached Store
  licenses, network/server errors, account changes, refunds and revocation.
  Refresh on OfflineLicensesChanged and recheck on every new Pro operation.
  Never invent a local license or persist an editable unlocked flag.
- Require an explicit click and native Store confirmation for purchase. Prevent
  simultaneous purchase requests; do not retry a financial transaction
  automatically. Keep purchase/restore controls hidden until a real provider
  is configured, tested and verified in a Store package.

### YouTube upload (future, separate from local publishing kit)

- Enable YouTube Data API v3 in a Google Cloud project and configure the
  Desktop app OAuth client and consent screen. Verify applicable scope,
  verification and quota requirements; use the minimum upload scope.
- Authorize via the system browser with PKCE, state, one-use loopback redirect
  and timeout; store tokens using secure OS storage, never in the renderer
  or log files. Provide disconnect/revoke. Do not bundle server credentials.
- Show the verified channel, selected local video, editable metadata,
  intended visibility, audience/designations and required disclosure fields.
  Require user review and explicit upload confirmation. Never automatically
  publish as public; default private. Prefer resumable upload with
  cancellation, tracking of uncertain completion and no automatic duplicates.
- Confirm actual project quota and visibility behavior at integration time;
  Google's currently documented default quota and compliance/audit process
  can change. Do not promise unlimited uploads or a specific review date.
  No live uploads or account credentials are required for the local kit.

## References

- [MIT license](../LICENSE.md)
- [Microsoft: in-app purchases and trials](https://learn.microsoft.com/en-us/windows/uwp/monetize/in-app-purchases-and-trials)
- [Microsoft: enable app and add-on purchases](https://learn.microsoft.com/en-us/windows/uwp/monetize/enable-in-app-purchases-of-apps-and-add-ons)
- [Microsoft: app and add-on licenses](https://learn.microsoft.com/en-us/windows/uwp/monetize/get-license-info-for-apps-and-add-ons)
- [Microsoft: StoreContext desktop window requirements](https://learn.microsoft.com/en-us/uwp/api/windows.services.store.storecontext)
- [Google: Desktop OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)
- [YouTube: video metadata](https://developers.google.com/youtube/v3/docs/videos)
- [YouTube: manual chapters](https://support.google.com/youtube/answer/9884579)
- [YouTube: videos.insert](https://developers.google.com/youtube/v3/docs/videos/insert)
- [YouTube: API quota and compliance](https://developers.google.com/youtube/data/guides/quota_and_compliance_audits)
- [Existing Store build checklist](../STORE_BUILD_CHECKLIST.md)
