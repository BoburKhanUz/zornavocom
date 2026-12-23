# Zornavo: acceptance test report (W32)

**Date:** 2026-12-23 · **Branch:** `w32-acceptance` (base `e4b33c4`) · **Method:** end-to-end user journeys driven by Playwright against the real stack. This was not mock mode.

Everything ran as the real product:
- API: NestJS production build.
- BullMQ worker: FFmpeg HLS + AES-128 encryption, royalty, stats.
- web, studio and admin: `next build` + `next start`.
- Expo web export for mobile.
- SMS: the mock provider, with OTP codes read from the API log.
- Payme: Merchant API sandbox.

Each step has a screenshot (deviceScaleFactor 1). Screenshot paths are relative to the acceptance scratchpad folder, which also holds an HTML gallery (`index.html`). That folder is session-local and not part of the repository.

## Summary

| Journey | PASS | FAIL | SKIP |
|---|---|---|---|
| A-listener | 26 | 0 | 0 |
| B-artist | 29 | 4 | 0 |
| C-label | 10 | 0 | 0 |
| D-admin | 55 | 0 | 0 |
| E-mobile | 3 | 0 | 1 |

Most steps that failed first were fixed and then re-run. Their final result is PASS, and the note names the fix commit.

The remaining FAIL rows:
- **B07:** a sequencing problem in the test harness, superseded by B10. Not a product bug.
- **B09, B15:** real bugs. They were fixed, and the re-tests are B13 and B33.
- **B30:** an open HIGH issue (I-1).

**E04 (SKIP):** the web export's player is a design-preview engine. The native player cannot run here.

## Bugs found and fixed (all with regression tests)

| Commit | Area | Bug (found in step) | Regression test |
|---|---|---|---|
| `b971b3f` | worker | Worker crashed on boot with MODULE_NOT_FOUND because BillingModule/SmsModule pulled in API-only HTTP deps (swagger, throttler). Found in environment bring-up. | `apps/worker/src/worker-import-graph.spec.ts` |
| `d2e63d2` | api/admin | Partner application summary had no stage or company name, so admin lists showed "Tinglovchi". First-admin bootstrap actions failed on a missing step-up. Found in B03, D01. | `application-summary.spec.ts`, `apps/admin/src/lib/mfa-errors.test.ts` |
| `914a69c` | moderation | The admin panel sent reason codes that the API seed did not know, so studio showed a raw `[low_audio_quality]`. Found in B09. | `reason-codes.spec.ts`, `admin-moderation.e2e-spec.ts` |
| `a4082bc` | web | hls.js requested the AES key without cookies, so `/media/keys` returned 401 and encrypted HLS did not play on web. Found in A05. | `apps/web/src/lib/audio/hls-xhr.test.ts` |
| `0c52b5b` | moderation | Approving a release left studio lyrics in draft, so `GET /tracks/:id/lyrics` returned 404. Found in B16/B17. | `admin-moderation.e2e-spec.ts` (approve publishes lyrics) |
| `7c1a53a` | studio | An artist reply from studio "Muxlislar izohlari" sent no `comment_reply` notification to the fan. Found in A15. | `studio-insights.e2e-spec.ts` |
| `dbc29df` | clients | A quota 429 (`SKIP_LIMIT_REACHED`) was retried and also showed a "Server hozir band" toast. Found in D11. | `apps/web/src/lib/api/retry.test.ts` |
| `e5f330f` | admin | Deciding a partner application left its moderation item pending, so the dashboard badge never cleared. Found in B04, re-verified in C03. | `admin-partners-trust.e2e-spec.ts` |
| `91e3cc2` | web | Hidden icon tooltips widened the page on touch screens (scrollWidth 401 at 390 px). Found in A32. | `apps/web/src/app/globals-css.test.ts` |
| `9979482` | studio | The revenue page always said "Platforma hozircha bepul … 0 so'm", even with `all_free_mode=false` and a real balance. Found in B23. | `apps/studio/src/lib/api-gaps.test.ts` (platformFreeModeOf) |
| `9554cda` | moderation | Moderators could not listen to tracks under review. `/media/keys` returned 404 for unpublished tracks, and the admin `<audio>` had no hls.js. Found in B15, re-test B33. | `apps/api/test/media-keys.e2e-spec.ts`, `packages/panel-ui/src/lib/hls-source.test.ts` |
| `8dfa748` | studio | The label application rejected "+998 93 555 03 03", the exact format its own error text asks for. Found in C02. | `apps/studio/src/lib/phone.test.ts` |
| `3a58706` | studio | PhoneInput turned a pasted "+998 93 555 01 01" into 998935550, so a label invite SMS went to a stranger's number (+998998935550). Found in C05. | `apps/studio/src/components/phone-input.test.ts` |

Data backfills on the acceptance DB only, for rows created before a fix: one lyrics row set to `published`, and one stale `partner_application` moderation item set to `approved`. The invite sent to the wrong number was revoked.

## Open issues (not fixed: design decision or larger change needed)

| ID | Severity | Issue | Where / suggestion |
|---|---|---|---|
| I-1 | **High** | **Studio payout requests are never processed.** `POST /studio/payout/requests` creates `payout_requests` plus a `payout_hold` ledger entry. Nothing on the admin side reads `payout_requests`: no endpoint, no UI, no job. The admin payout batch (Royalti → "To'lov paketini so'rash" → four-eyes `payouts.export`) pays *available − in-flight* from the ledger. That is the balance **after** the hold, and the request is never touched. B30: the artist asked for 500 000 so'm, the batch paid 204 797 so'm, and the request stays "Kutilmoqda" with 500 000 so'm held indefinitely. | `apps/api/src/studio/revenue/studio-revenue.service.ts`, `apps/api/src/royalty/royalty-ledger.service.ts` (`createPayoutBatch`). Decide on one of two models: (a) the batch consumes open requests (payout per request, hold → payout, request `paid`), or (b) an admin approve/reject queue for requests, with `payout_hold_reversal` on reject. |
| I-2 | **High** (design) | A single super admin cannot onboard a second admin from the UI. `admins.create` and `roles.grant` are four-eyes, and `FOUR_EYES_SELF` forbids self-approval. `docs/runbooks/first-deploy.md` (§ second admin) describes exactly this UI path. Workaround used here: the seed CLI with another `SUPER_ADMIN_EMAIL`, then the enrolment token from the UI. | Add a bootstrap exception while only one active admin exists, or document the CLI path in the runbook. |
| I-3 | Medium | The studio dashboard "Tinglovchilar" over-counts. It sums `daily_track_stats.unique_listeners` across tracks and days: 1 listener on 2 tracks shows 2, while `daily_artist_stats` says 1. | `apps/api/src/studio/stats/studio-stats.service.ts` (`sums`/`series`). Use artist-level stats for the artist scope; cross-day uniqueness needs HLL or a raw query. |
| I-4 | Medium | Bank details entered in the artist application are never turned into a payout account. After approval, studio says "Rekvizitlar kiritilmagan" and the artist has to type them again. | `partners-admin.service.ts` `decideApplication`. Create a `pending_verification` account, or drop the fields from the form. |
| I-5 | Medium | Studio draft "Davom ettirish" loses language, cover and uploaded tracks. The server draft only stores type, title and genre; the rest lives in `localStorage`. | `apps/studio` release wizard `saveDraft`. |
| I-6 | Low | The approvals list summary for `admins.create` / `roles.grant` / `staff.mfa_reset` shows a raw user UUID, so the approver cannot see who is getting rights. | `users-admin.service.ts` summary. |
| I-7 | Low | The admin "Ochish" button for an application document leaves a blank tab open (the file is served as an attachment). | admin artists dialog. |
| I-8 | Low | The web premium page says "320 kbit/s", but settings and quality config say 256 kbit/s for Premium. | web i18n / premium page. |
| I-9 | Low | The web track page has no "…" / add-to-playlist action; it is only available from list rows. | `apps/web` track page. |
| I-10 | Low | Moderation shows the type "Albom" for a single, and "Yuborgan: Tinglovchi" (the user's default display name) instead of the artist. | admin moderation item header. |
| I-11 | Low | The token-link invitation card in studio does not name the inviting label ("Sizga taklif yuborildi") and greets the user by their default display name "Tinglovchi". | `apps/studio` invitations page. |

## Not tested / limitations

- **Mobile native player (E04):** `apps/mobile/src/player/engine.web.ts` is a design-preview engine (plain `HTMLAudioElement`, no hls.js), so encrypted HLS does not play in the web export. The real player is react-native-track-player, and there is no iOS/Android emulator here. E covered home → login (SMS OTP) → search on the web export. Like, playlist and follow on mobile were not covered.
  - The web export keeps tokens in memory only (by design, `secureStorage.web.ts`), so the session does not survive a page reload.
  - A production web export requires an `https://` API, so the API was put behind a local TLS proxy with a self-signed cert.
- **Google / Apple / Telegram sign-in:** no OAuth client IDs in this environment.
- **Meilisearch:** not available. Search used the built-in `pg_trgm` fallback (`MEILI_URL` pointed at a dead port).
- **Real payment providers:** Payme was exercised through its Merchant API sandbox protocol. Checkout was intercepted, then CheckPerformTransaction → CreateTransaction → PerformTransaction was posted to `/billing/webhooks/payme` with the sandbox test key. Click/Uzum and real card entry were not tested.
- **Real SMS delivery:** the mock SMS provider was used; OTPs were read from the API log.

## Environment notes

- No Docker. Services ran natively on dedicated ports:
  - PostgreSQL 16 on 55671 (DB `zornavo_acc_test`; tests on `zornavo_test`)
  - Redis on 56621
  - API on 57671
  - worker HTTP on 57672
  - web 3721, studio 3722, admin 3723
  - Expo web export served on 3724
- **S3 mock:** [moto](https://github.com/getmoto/moto) server on 57673, in a Python venv.
  - Buckets: originals, media and private, with CORS `*`.
  - `zornavo-media` has a public-read policy and acts as the CDN.
  - Presigned uploads, worker HLS output and signed private-document URLs all went through it.
- **Browser:** Google Chrome for Testing 159 (`/usr/bin/google-chrome`) through Playwright. Playwright's bundled Chromium has no AAC/H.264, so it cannot play HLS audio.
  - Listener contexts use a normal Chrome UA. The anti-fraud rule `bot_ua` correctly refuses to count plays from `HeadlessChrome`. That was the cause of B18's first run and is not a bug.
- **Admins:**
  - A second super admin was created with the seed CLI (see I-2).
  - Every admin used TOTP 2FA, step-up dialogs and four-eyes approvals (settings, integrations, royalties, payouts) for real.
- **Worker jobs:**
  - `aggregate-daily-stats` was enqueued manually on the `maintenance` queue for B22.
  - The royalty run was started from the admin UI and executed by the worker.
- **Final gate:** `pnpm turbo run build typecheck lint test --env-mode=loose --concurrency=2 --continue`, with `TEST_DATABASE_URL`/`TEST_REDIS_URL` on the ports above. Result is in *Final gate*.

## Final gate

**Green.** `Tasks: 35 successful, 35 total`, 31 cached, 11m47s. The API ran: Jest 378 passed, plus node:test e2e (277 top-level tests, 0 failed, including the new `HLS kalitlari` suite). Worker 112 passed. Mobile 271 passed. All web, studio, admin, panel-ui and shared builds, typechecks, lint and tests passed.

The first gate run failed only `@zornavo/api#typecheck`: the new e2e read `rawPayload`, which was missing from the inject helper's type. That was fixed in `b7ea5ca`, and the re-run is green.

## Step results

### A-listener

| # | Step | Result | Notes | Screenshot |
|---|---|---|---|---|
| 01 | Register by phone + SMS OTP (1440) | **PASS** |  | `A-listener/01-register-by-phone-sms-otp-1440.png` |
| 02 | Set display name in profile settings | **PASS** | PATCH /me 200; persisted after reload | `A-listener/02-set-display-name-in-profile-settings.png` |
| 03 | Link email login method (Google not configured locally) + verify via dev mailbox link | **PASS** | Email+password linked after SMS step-up ("Bu sizmisiz?"); dev-mail link /verify-email#token=… → "Email tasdiqlandi"; settings no longer shows Tasdiqlanmagan. Google: GOOGLE_CLIENT_IDS empty → provider not offered (cannot fake Google end-to-end). | `A-listener/03-link-email-login-method-google-not-configured-loca.png` |
| 04 | Search finds the new release track "Tong Sadosi" | **PASS** | found /track/01a2a182-4555-7051-a889-01822c75fe75 (Meilisearch down → pg_trgm fallback) | `A-listener/04-search-finds-the-new-release-track-tong-sadosi.png` |
| 05 | Play track: HLS stream plays (audio.currentTime advances) | **PASS** | stream 200; [{"t":5.700499,"paused":false,"err":null,"src":"blob:http://localhost:3721/bee5377a-76b9-46af-8fbf-061aeba32"},{"t":0,"paused":true,"err":null,"src":""}] (first run FAILED: hls.js AES key request 401 without cookies → fixed in a4082bc) | `A-listener/05-play-track-hls-stream-plays-audio-currenttime-adva.png` |
| 06 | Like the track → appears in Sevimlilar | **PASS** |  | `A-listener/06-like-the-track-appears-in-sevimlilar.png` |
| 07 | Create playlist from sidebar "+" | **PASS** | /playlist/01a2a195-ba6e-7670-a082-aaa57de1166b | `A-listener/07-create-playlist-from-sidebar.png` |
| 08 | Add 3 tracks to playlist via track "…" menu | **PASS** | 3× POST /playlists/:id/tracks 2xx; order: Tong Sadosi → Kechki Shamol → Qora Atirgullar | `A-listener/08-add-3-tracks-to-playlist-via-track-menu.png` |
| 09 | Reorder: move first track down (persists after reload) | **PASS** | Tong Sadosi → Kechki Shamol → Qora Atirgullar ⇒ Kechki Shamol → Tong Sadosi → Qora Atirgullar | `A-listener/09-reorder-move-first-track-down-persists-after-reloa.png` |
| 10 | Rename + set visibility "Faqat men" (private) | **PASS** | PATCH 200; Yopiq | `A-listener/10-rename-set-visibility-faqat-men-private.png` |
| 11 | Private playlist: anonymous context gets 404; secret share link opens it | **PASS** | direct URL anon: hidden; secret link /playlist/shared/<token> → visible with 3 track rows (screenshots 11a/11b) | `A-listener/11-private-playlist-anonymous-context-gets-404-secret.png` |
| 12 | Post a comment on the track | **PASS** | POST 201 (visible) | `A-listener/12-post-a-comment-on-the-track.png` |
| 13 | Artist replies from studio "Izohlar" (as artist); listener sees reply with ARTIST badge | **PASS** | studio reply 200; web shows "A Acc Sado" | `A-listener/13-artist-replies-from-studio-izohlar-as-artist-liste.png` |
| 14 | Follow artist from artist page | **PASS** | follow 200 | `A-listener/14-follow-artist-from-artist-page.png` |
| 15 | Notifications: studio (artist) reply → fan gets "Izohingizga javob" from Acc Sado in bell panel | **PASS** | bell "Bildirishnomalar: 1 ta oʻqilmagan"; "Acc Sado «Tong Sadosi» ostidagi izohingizga javob yozdi." (after fix 7c1a53a) | `A-listener/15-notifications-studio-artist-reply-fan-gets-izohing.png` |
| 16 | Premium checkout: Individual monthly via Payme (sandbox) → redirected to Payme checkout | **PASS** | POST /billing/checkout 200 → checkout.test.paycom.uz; decoded m=acc0sandbox0merchant0001 order=9800939074395766 amount=2500000 tiyin | `A-listener/16-premium-checkout-individual-monthly-via-payme-sand.png` |
| 17 | Payme sandbox callbacks (CheckPerform → Create → Perform, Basic Paycom:test-key) → back to /premium/return → Premium active | **PASS** | allow=true create.state=1 perform.state=2; subscription "active individual"; page: "To'lov muvaffaqiyatli! Premium faollashtirildi. Yoqimli tinglash! Obunamga o'tish Bosh sahifa" | `A-listener/17-payme-sandbox-callbacks-checkperform-create-perfor.png` |
| 18 | Data export: request archive → worker builds ZIP → download link works | **PASS** | POST /me/data-export 201; ZIP zornavo-data.zip 9499 bytes | `A-listener/18-data-export-request-archive-worker-builds-zip-down.png` |
| 19 | Account deletion: request (14-day grace) → banner/status shown | **PASS** | password step-up; POST /me/account-deletion 201; Shu vaqtgacha bekor qilishingiz mumkin. | `A-listener/19-account-deletion-request-14-day-grace-banner-statu.png` |
| 20 | Account deletion: cancel within grace period → account stays active | **PASS** | cancel via "Oʻchirishni bekor qilish" (POST 201 in first run); delete:cancelled, user.deleted_at=null; privacy page shows "Hisobni oʻchirish" again | `A-listener/20-account-deletion-cancel-within-grace-period-accoun.png` |
| 30 | [390px] Register by phone + OTP on mobile web | **PASS** | home at 390px, no horizontal overflow | `A-listener/30-390px-register-by-phone-otp-on-mobile-web.png` |
| 31 | [390px] Search "tong" → result list | **PASS** | Tong Sadosi found | `A-listener/31-390px-search-tong-result-list.png` |
| 32 | [390px] Play: HLS currentTime advances; mini-player visible | **PASS** | currentTime 5.6s; no horizontal overflow (after fix 91e3cc2; before: scrollWidth 401px from header tooltip) | `A-listener/32-390px-play-hls-currenttime-advances-mini-player-vi.png` |
| 33 | [390px] Like track | **PASS** |  | `A-listener/33-390px-like-track.png` |
| 34 | [390px] Create playlist from Library and add the track via album row menu | **PASS** | playlist created from menu; tracks in it: 1 | `A-listener/34-390px-create-playlist-from-library-and-add-the-tra.png` |
| 35 | [390px] Premium page and Settings/Privacy render without overflow | **PASS** | /premium ok, /settings ok, /settings/privacy ok, /library ok | `A-listener/35-390px-premium-page-and-settings-privacy-render-wit.png` |

### B-artist

| # | Step | Result | Notes | Screenshot |
|---|---|---|---|---|
| 01 | Artist signs in to studio by phone + SMS OTP | **PASS** |  | `B-artist/01-artist-signs-in-to-studio-by-phone-sms-otp.png` |
| 02 | Artist application form with ID documents submitted | **PASS** |  | `B-artist/02-artist-application-form-with-id-documents-submitte.png` |
| 03 | Admin opens artist application (stage name visible) and reviews ID document | **PASS** | stage name shown, PII revealed after TOTP step-up, passport.jpg (7294 B) downloaded via 60s signed private-bucket URL (Content-Disposition: attachment — blank tab stays open, see issue) | `B-artist/03-admin-opens-artist-application-stage-name-visible-.png` |
| 04 | Admin approves artist application | **PASS** | application approved; artist "Acc Sado" created | `B-artist/04-admin-approves-artist-application.png` |
| 05 | Artist creates single release: type, metadata, cover 3000x3000, 2 WAV tracks, credits, date | **PASS** |  | `B-artist/05-artist-creates-single-release-type-metadata-cover-.png` |
| 06 | Artist reviews and submits release to moderation | **PASS** | POST submit 200 release 01a2a182-3016-7cb0-81bb-0d940db8a5df | `B-artist/06-artist-reviews-and-submits-release-to-moderation.png` |
| 07 | Artist adds synced lyrics (LRC) to a track | **FAIL** | Harness/sequence issue, not a product bug: the lyrics page track picker only lists editable (draft/rejected) tracks and the release was already in review, so the option never appeared. Superseded by step 10 (LRC added during edit-and-resubmit, PUT …/lyrics 200). locator.click: Timeout 15000ms exceeded. / Call log: / - … | `B-artist/07-artist-adds-synced-lyrics-lrc-to-a-track.png` |
| 08 | Admin moderation queue: auto-checks (LUFS, fingerprint, cover) shown; rejects release with reason "Audio sifati past" + note | **PASS** | album status rejected | `B-artist/08-admin-moderation-listens-preview-auto-checks-shown.png` |
| 09 | Artist sees rejection reason on release page (cover loads) | **FAIL** | raw reason code shown: Rad etish sababi [low_audio_quality] Muqovada matn o'qilmaydi va 1-trek ovozi juda past (-26 LUFS). Iltimos, qayta mastering qiling. Kamchiliklarni tuzating va «Tuzatib qayta yuborish» tugmasini bosin | `B-artist/09-artist-sees-rejection-reason-on-release-page-cover.png` |
| 10 | Artist edits: adds synced LRC lyrics to track 1 | **PASS** | PUT /studio/releases/01a2a182-3016-7cb0-81bb-0d940db8a5df/tracks/01a2a182-4555-7051-a889-01822c75fe75/lyrics 200; lyrics rows=1 | `B-artist/10-artist-edits-adds-synced-lrc-lyrics-to-track-1.png` |
| 11 | Artist resubmits ("Tuzatib qayta yuborish") | **PASS** | resubmit 200, album in_review | `B-artist/11-artist-resubmits-tuzatib-qayta-yuborish.png` |
| 12 | Admin moderation: listens/preview, auto-checks shown, rejects release with reason (re-check after fix: cover reason) | **PASS** | album status rejected | `B-artist/12-admin-moderation-listens-preview-auto-checks-shown.png` |
| 13 | Artist sees localized rejection reason after fix (no raw code) | **PASS** | Rad etish sababi Muqova sifati past: Muqovada matn o'qilmaydi va 1-trek ovozi juda past (-26 LUFS). Iltimos, qayta mastering qiling. Kamchiliklarni tuzating va «Tuzatib qayta yuborish» tugmasini bosin | `B-artist/13-artist-sees-localized-rejection-reason-after-fix-n.png` |
| 14 | Artist resubmits ("Tuzatib qayta yuborish") | **PASS** | resubmit 200, album in_review | `B-artist/14-artist-resubmits-tuzatib-qayta-yuborish.png` |
| 15 | Admin moderation: plays preview audio (currentTime advances) | **FAIL** | Bundled Playwright Chromium: <audio src=*.m3u8> → MEDIA_ERR_SRC_NOT_SUPPORTED (no native HLS, no hls.js in admin). Re-test with Google Chrome pending (queue empty). — ROOT CAUSE: /media/keys 404 for unpublished tracks + admin <audio> without hls.js; fixed in 9554cda, re-verified in step 33 (Chrome). | `B-artist/15-admin-moderation-plays-preview-audio-currenttime-a.png` |
| 16 | Admin approves release (undo window) → album published | **PASS** | album status published after 3s (5 s undo window). Screenshot retaken after the re-run (queue empty). | `B-artist/16-admin-approves-release-undo-window-album-published.png` |
| 17 | Worker transcoded audio (HLS low/normal/high + waveform) and release is live; studio shows published | **PASS** | HLS renditions ready=6 (2 tracks × low/normal/high), waveforms=2; album published (lyrics stayed draft → GET lyrics 404 after approve → fixed in 0c52b5b; acc DB row backfilled) | `B-artist/17-worker-transcoded-audio-hls-low-normal-high-wavefo.png` |
| 18 | Listener plays the whole album (2 tracks, ≥30 s each) → plays recorded (counted play_events) | **PASS** | POST /plays statuses 201,201; counted play_events 0 → 2 (first attempt: all plays not_counted_reason=fraud / rule bot_ua because Playwright UA contains "HeadlessChrome" — correct anti-fraud behaviour; harness now sends a regular Chrome UA) | `B-artist/18-listener-plays-the-whole-album-2-tracks-30-s-each-.png` |
| 19 | Admin Royalti 2026-12: sync subscription revenue + add ad revenue 1 000 000 so'm | **PASS** | sync-revenue 200, revenue-inputs 201; card totals refresh after run (see step 20: fund 704 797 so'm) | `B-artist/19-admin-royalti-2026-12-sync-subscription-revenue-ad.png` |
| 20 | Admin: "Hisoblashni boshlash" → worker executes run → status Hisoblangan; owner breakdown shows Acc Sado | **PASS** | run created 201; Fond / Tinglashlar / Acc Sado Artist 2 100.00% 704 797 so'm | `B-artist/20-admin-hisoblashni-boshlash-worker-executes-run-sta.png` |
| 21 | Admin: request approval (four-eyes) → 2nd super admin approves → period Tasdiqlangan | **PASS** | "Tasdiq so'rash" → approval royalties.approve pending → admin2 approved (step-up TOTP) → executed; royalty_periods 2026-12 status=approved (harness SQL column typo fixed after run) | `B-artist/21-admin-request-approval-four-eyes-2nd-super-admin-a.png` |
| 22 | Studio dashboard: plays/listeners/likes after aggregation (aggregate-daily-stats job triggered) | **PASS** | Tinglashlar 2, Tinglovchilar 2, Obunachilar 1, Layklar 2; top tracks Tong Sadosi / Kechki Shamol | `B-artist/22-studio-dashboard-plays-listeners-likes-after-aggre.png` |
| 23 | Studio revenue: December 2026 statement 704 797 so'm, balance shown; no stale "free platform" notice | **PASS** | Joriy balans 704 797 so'm; statement Dekabr 2026 Dekabr 2026 2 100% 704 797 so'm 704 797 so'm Hisoblangan | `B-artist/23-studio-revenue-december-2026-statement-704-797-so-.png` |
| 24 | Payout account: SMS step-up → bank details saved (masked, pending verification) | **PASS** | SMS step-up; PUT /studio/payout/bank 200; •••• 6001 Tekshiruvda Rekvizitlar Zornavo moliya bo'limi tomonidan tekshirilmoqda | `B-artist/24-payout-account-sms-step-up-bank-details-saved-mask.png` |
| 25 | Admin Royalti: verify artist payout details (decrypt with step-up → Tasdiqlash) | **PASS** | POST /admin/payout-accounts/:id/verify 200 | `B-artist/25-admin-royalti-verify-artist-payout-details-decrypt.png` |
| 26 | Artist: payout request 500 000 so'm (step-up) → pending | **PASS** | POST /studio/payout/requests 201; 500 000 so'm 2020 •••• 6001 · 23-dek, 2026, 12:21 Kutilmoqda Moliya bo'limi so'rovni ko'rib chiqadi; tasdiqlangach mabl | `B-artist/26-artist-payout-request-500-000-so-m-step-up-pending.png` |
| 27 | Admin: "To'lov paketini so'rash" → payouts.export approval request (pending) | **PASS** | approval payouts.export:pending (created by admin; button click from step exploration at 07:22) | `B-artist/27-admin-to-lov-paketini-so-rash-payouts-export-appro.png` |
| 28 | 2nd admin approves payouts.export → batch created (payouts processing) | **PASS** | To'lov eksporti To'lovlar eksporti: royalti balanslari Super Admin 1 daq. oldin — Kutilmoq → payout processing 204797 so'm | `B-artist/28-2nd-admin-approves-payouts-export-batch-created-pa.png` |
| 29 | Admin: batch CSV download + "To'langan" (mark paid) → payout paid | **PASS** | CSV zornavo-payouts-01a2a1c7-b57e-7413-90a1-f3631166fb7f.csv; payout paid 204797 | `B-artist/29-admin-batch-csv-download-to-langan-mark-paid-payou.png` |
| 30 | Studio revenue after payout: balance and the artist's own 500 000 so'm request status | **FAIL** | studio payout request never processed (payout_requests.status=pending); batch paid the post-hold balance instead. Balance 0 so'm; 500 000 so'm 2020 •••• 6001 · 23-dek, 2026, 12:21 Kutilmoqda Moliya bo'limi so'rovni ko'rib chiqadi; tasdiqlangach mabl | `B-artist/30-studio-revenue-after-payout-balance-and-the-artist.png` |
| 31 | Re-test B15 prep: artist creates 2nd single "Kuz Navosi" (1 WAV track) | **PASS** |  | `B-artist/31-re-test-b15-prep-artist-creates-2nd-single-kuz-nav.png` |
| 32 | Re-test B15 prep: submit "Kuz Navosi" to moderation | **PASS** | POST submit 200 release 01a2a1cf-57ac-77c2-be18-ba8f519acb71 | `B-artist/32-re-test-b15-prep-submit-kuz-navosi-to-moderation.png` |
| 33 | B15 re-test (Chrome, after fix): moderator previews encrypted HLS of in-review "Kuz Navosi" | **PASS** | audio currentTime 6.9 (hls.js, MSE blob src); key requests 200 | `B-artist/33-b15-re-test-chrome-after-fix-moderator-previews-en.png` |

### C-label

| # | Step | Result | Notes | Screenshot |
|---|---|---|---|---|
| 01 | Label owner signs in (studio ?mode=label, SMS OTP) → access-denied → "Ariza topshirish" → onboarding | **PASS** |  | `C-label/01-label-owner-signs-in-studio-mode-label-sms-otp-acc.png` |
| 02 | Label application: company, STIR, address, registration certificate, contacts → submitted | **PASS** | First run FAILED: phone typed as '+998 93 555 03 03' (the format the error text suggests) was rejected → fixed in 8dfa748, studio rebuilt; re-run submitted: partner_applications label/submitted, summary companyName 'Acc Ritm Records' (harness SQL column typo fixed after run) | `C-label/02-label-application-company-stir-address-registratio.png` |
| 03 | Admin: Leybllar → review application (company name, document) → approve | **PASS** | application approved; label "Acc Ritm Records" created; moderation item approved (e5f330f) | `C-label/03-admin-leybllar-review-application-company-name-doc.png` |
| 04 | Label owner reloads studio → label cabinet (menu: Ростер/Jamoa) | **PASS** | url /; nav Zornavo LEYBL, Umumiy ko‘rinish, Relizlar, Yangi reliz, Qo'shiq matni, Kliplar, Ringtonlar, San'atkorlar, Jamoa, Daromad, Shartnomalar 1, Takliflar, Sozlamalar | `C-label/04-label-owner-reloads-studio-label-cabinet-menu-jamo.png` |
| 05 | Label invites artist Acc Sado by SMS (+998 93 555 01 01) with permissions (release upload, profile, revenue) | **PASS** | First run FAILED: '+998 93 555 01 01' typed into the +998-prefixed PhoneInput was stored as +998998935550 and the invite SMS went to a stranger; the artist's inbox stayed empty → fixed in 3a58706 (studio rebuilt, wrong invite revoked). Re-run: POST /studio/label/artists/invite 201; phone +998935550101; SMS: +99893***01… | `C-label/05-label-invites-artist-acc-sado-by-sms-998-93-555-01.png` |
| 06 | Artist opens the token link (studio /invitations?token=…) and accepts | **PASS** | POST /studio/invitations/accept-token 200; label_artists.status=active | `C-label/06-artist-opens-the-token-link-studio-invitations-tok.png` |
| 07 | Label roster lists Acc Sado (active, permissions) | **PASS** | AS Acc Sado — 0 Faol Reliz yuklash Profilni tahrirlash Daromadni ko'rish 23-dek, 2026 | `C-label/07-label-roster-lists-acc-sado-active-permissions.png` |
| 08 | Label owner: Jamoa → "Xodim qo'shish" (+998 93 555 05 05, role Menejer) → invite | **PASS** | POST /studio/label/team 201 (UI, confirmed in API log); invitation member +998935550505 member_role=manager, later accepted (step 09). Harness SQL column typo (role→member_role) raised after the UI call succeeded; result corrected manually. | `C-label/08-label-owner-jamoa-xodim-qo-shish-998-93-555-05-05-.png` |
| 09 | New team member signs in (SMS OTP) via the token link and accepts → label cabinet | **PASS** | accept 200; label_members.role=manager; header: Tezkor qidiruv… ⌘ K O'z AR Acc Ritm Records Leybl kabineti | `C-label/09-new-team-member-signs-in-sms-otp-via-the-token-lin.png` |
| 10 | Owner sees the new member (Menejer, Faol) in Jamoa | **PASS** | T Tinglovchi +99893***0505 Menejer Faol 23-dek, 2026 | `C-label/10-owner-sees-the-new-member-menejer-faol-in-jamoa.png` |

### D-admin

| # | Step | Result | Notes | Screenshot |
|---|---|---|---|---|
| 01 | Super admin login with first-time 2FA enrolment | **PASS** |  | `D-admin/01-super-admin-login-with-first-time-2fa-enrolment.png` |
| 02 | Super admin issues one-time 2FA enrolment token for 2nd super admin (created via seed CLI — see bug: UI bootstrap deadlock) | **PASS** | token shown once (43 chars) | `D-admin/02-super-admin-issues-one-time-2fa-enrolment-token-fo.png` |
| 03 | 2nd super admin: login + TOTP enrolment with the one-time token + recovery codes | **PASS** | landed on / | `D-admin/03-2nd-super-admin-login-totp-enrolment-with-the-one-.png` |
| 04 | New staff member registers on web with email + password and verifies email | **PASS** | registered + verified via /verify-email | `D-admin/04-new-staff-member-registers-on-web-with-email-passw.png` |
| 05 | Super admin: "Admin qo'shish" (Moderator) → four-eyes request created (202) | **PASS** | POST /admin/admins 202 (step-up TOTP); request pending in To'rt ko'z tasdiqlari (summary shows raw UUID — low issue) | `D-admin/05-super-admin-admin-qo-shish-moderator-four-eyes-req.png` |
| 06 | 2nd super admin approves in "To'rt ko'z tasdiqlari" → one-time enrolment token shown | **PASS** | approved; token 43 chars | `D-admin/06-2nd-super-admin-approves-in-to-rt-ko-z-tasdiqlari-.png` |
| 07 | New moderator logs into admin, enrols TOTP with one-time token, sees only permitted sections | **PASS** | nav (11): Zornavo ADMIN, Bosh sahifa, Moderatsiya 1, Katalog, Video va ringtonlar, Tahrirlar tarixi, Foydalanuvchilar, Qo'llab-quvvatlash…; token reuse → 403 | `D-admin/07-new-moderator-logs-into-admin-enrols-totp-with-one.png` |
| 08 | Settings: request free skip limit = 2/hour → 202 pending second approval | **PASS** | PUT /admin/settings/free_skip_limit_per_hour → 202 | `D-admin/08-settings-request-free-skip-limit-2-hour-202-pendin.png` |
| 09 | Plans: turn off "Hamma uchun bepul rejim" → 202 pending second approval | **PASS** | Switch → step-up → four-eyes request "Sozlama: all_free_mode" created (my response wait used the wrong URL pattern; the request was verified in step 10 approvals list and executed → all_free_mode=false) | `D-admin/09-plans-turn-off-hamma-uchun-bepul-rejim-202-pending.png` |
| 10 | 2nd super admin approves both setting changes; settings show new values | **PASS** | Sozlamalarni o‘zgartirish Sozlama: all_free_mode ; Sozlamalarni o‘zgartirish Sozlama: free_skip_limit_per_hour → all_free_mode=false, free_skip_limit_per_hour=2 | `D-admin/10-2nd-super-admin-approves-both-setting-changes-sett.png` |
| 11 | Skip limit 2/h visible on web: 3rd skip → 429 SKIP_LIMIT_REACHED, "limit tugadi" toast only (after fix dbc29df) | **PASS** | stream calls: -:200, ?skip=1:200, -:200, ?skip=1:200, -:200, ?skip=1:429 ; toast: Oʻtkazib yuborish limiti tugadi. 60 daqiqadan keyin yana urinib koʻring. Premium / (first run: an extra "Server hozir band" toast was shown next to the limit toast → fixed in dbc29df, re-verified) | `D-admin/11-skip-limit-2-h-visible-on-web-3rd-skip-429-skip-li.png` |
| 12 | Feature flag listener.charts OFF → web hides "Chartlar" in sidebar and /charts shows unavailable | **PASS** | PATCH /admin/flags/listener.charts 200; sidebar link gone; /charts → "Chartlar vaqtincha mavjud emas Bu boʻlim hozircha oʻchirilgan. Keyinroq qaytib koʻring. Bosh sahifa" | `D-admin/12-feature-flag-listener-charts-off-web-hides-chartla.png` |
| 13 | Feature flag back ON → "Chartlar" returns | **PASS** | PATCH /admin/flags/listener.charts 200; sidebar link back | `D-admin/13-feature-flag-back-on-chartlar-returns.png` |
| 14 | Integrations: configure Payme sandbox keys → "Tasdiqlashga yuborish" (four-eyes) | **PASS** | PUT /admin/integrations/payments.payme → 202 approvalRequired | `D-admin/14-integrations-configure-payme-sandbox-keys-tasdiqla.png` |
| 15 | Plans: set Individual trial days = 0 (direct save, step-up) | **PASS** | PATCH /admin/plans/individual 200 | `D-admin/15-plans-set-individual-trial-days-0-direct-save-step.png` |
| 16 | 2nd super admin approves Payme keys; integration shows "Sozlangan" | **PASS** | approval integrations.update executed; Integratsiyalar → Payme "Sozlangan · Seyf" | `D-admin/16-2nd-super-admin-approves-payme-keys-integration-sh.png` |
| 20 | Nav: Bosh sahifa (/) renders + safe action | **PASS** | view only; "Bosh sahifa — Platformaning bugungi holati" | `D-admin/20-nav-bosh-sahifa-renders-safe-action.png` |
| 21 | Nav: Analitika (/analytics) renders + safe action | **PASS** | view only; "Analitika — Foydalanuvchilar, tinglashlar va qidiruv · 23-dek, 2026, 11:51" | `D-admin/21-nav-analitika-analytics-renders-safe-action.png` |
| 22 | Nav: Moderatsiya (/moderation) renders + safe action | **PASS** | view only; "Moderatsiya — Yangi kontentni tekshiring. Yorliqlar: A — tasdiqlash, R — rad etish, J/K — " | `D-admin/22-nav-moderatsiya-moderation-renders-safe-action.png` |
| 23 | Nav: Katalog (/catalog) renders + safe action | **PASS** | search "acc"; "Katalog — San'atkorlar, albomlar, treklar va janrlar" | `D-admin/23-nav-katalog-catalog-renders-safe-action.png` |
| 24 | Nav: Video va ringtonlar (/catalog/media) renders + safe action | **PASS** | search "acc"; "Video va ringtonlar — Klip, jonli ijro va ringtonlarni qo'shish, nashr qilish va yashirish" | `D-admin/24-nav-video-va-ringtonlar-catalog-media-renders-safe.png` |
| 25 | Nav: Ommaviy import (/catalog/import) renders + safe action | **PASS** | view only; "Ommaviy import — CSV metadata + ZIP audio/muqova arxivi orqali ko‘p relizni bir vaqtda yuk" | `D-admin/25-nav-ommaviy-import-catalog-import-renders-safe-act.png` |
| 26 | Nav: Dublikatlar (/catalog/duplicates) renders + safe action | **PASS** | search "acc"; "Dublikatlar — Audio barmoq izi va metadata o‘xshashligi bo‘yicha topilgan nusxalar" | `D-admin/26-nav-dublikatlar-catalog-duplicates-renders-safe-ac.png` |
| 27 | Nav: Tahrirlar tarixi (/catalog/history) renders + safe action | **PASS** | search "acc"; "Tahrirlar tarixi — Katalog metadata o'zgarishlari, farqlar va qaytarish" | `D-admin/27-nav-tahrirlar-tarixi-catalog-history-renders-safe-.png` |
| 28 | Nav: Bosh sahifa tuzilmasi (/editorial/home) renders + safe action | **PASS** | view only; "Bosh sahifa tuzilmasi — Ilova bosh sahifasidagi bo'limlar tartibi — tillar bo'yicha va jad" | `D-admin/28-nav-bosh-sahifa-tuzilmasi-editorial-home-renders-s.png` |
| 29 | Nav: Muharrir pleylistlari (/editorial/playlists) renders + safe action | **PASS** | search "acc"; "Muharrir pleylistlari — Pleylist yarating, treklarni torting va e'lon qilishni rejalashtir" | `D-admin/29-nav-muharrir-pleylistlari-editorial-playlists-rend.png` |
| 30 | Nav: Premyeralar (/editorial/premieres) renders + safe action | **PASS** | search "acc"; "Premyeralar va tavsiya etilganlar — Reliz premyerasi va bosh sahifada ko'rsatish jadvali" | `D-admin/30-nav-premyeralar-editorial-premieres-renders-safe-a.png` |
| 31 | Nav: Bannerlar (/editorial/banners) renders + safe action | **PASS** | search "acc"; "Bannerlar — Bosh sahifa karuseli uchun bannerlar" | `D-admin/31-nav-bannerlar-editorial-banners-renders-safe-actio.png` |
| 32 | Nav: Statik sahifalar (/editorial/pages) renders + safe action | **PASS** | tab "Ўз"; "Statik sahifalar — Foydalanish shartlari, maxfiylik siyosati va boshqa sahifalar — 4 tilda" | `D-admin/32-nav-statik-sahifalar-editorial-pages-renders-safe-.png` |
| 33 | Nav: Tarjimalar (/editorial/translations) renders + safe action | **PASS** | search "acc"; "Tarjimalar — Ilova matnlari 4 tilda. Bo'sh maydonlar tarjima kutmoqda." | `D-admin/33-nav-tarjimalar-editorial-translations-renders-safe.png` |
| 34 | Nav: Foydalanuvchilar (/users) renders + safe action | **PASS** | search "acc"; "Foydalanuvchilar — Qidiruv, bloklash, sessiyalar va rollar" | `D-admin/34-nav-foydalanuvchilar-users-renders-safe-action.png` |
| 35 | Nav: Qo'llab-quvvatlash (/support) renders + safe action | **PASS** | view only; "Qo'llab-quvvatlash — Foydalanuvchi murojaatlari" | `D-admin/35-nav-qo-llab-quvvatlash-support-renders-safe-action.png` |
| 36 | Nav: Ma'lumot so'rovlari (/privacy) renders + safe action | **PASS** | search "acc"; "Ma'lumot so'rovlari — Shaxsiy ma'lumotlarni eksport qilish va o'chirish so'rovlari (30 kun" | `D-admin/36-nav-ma-lumot-so-rovlari-privacy-renders-safe-actio.png` |
| 37 | Nav: San'atkor va leybllar (/artists) renders + safe action | **PASS** | search "acc"; "San'atkor va leybllar — Arizalar, tasdiq belgisi, sahifa da’volari va avto-tasdiqlash" | `D-admin/37-nav-san-atkor-va-leybllar-artists-renders-safe-act.png` |
| 38 | Nav: Shartnomalar (/contracts) renders + safe action | **PASS** | tab "Imzolar"; "Shartnomalar — Shablonlar, versiyalar va imzolar" | `D-admin/38-nav-shartnomalar-contracts-renders-safe-action.png` |
| 39 | Nav: Firibgarlik (/fraud) renders + safe action | **PASS** | search "acc"; "Firibgarlik — Sun'iy tinglashlar va shubhali faollik" | `D-admin/39-nav-firibgarlik-fraud-renders-safe-action.png` |
| 40 | Nav: Mualliflik huquqi (/copyright) renders + safe action | **PASS** | search "acc"; "Mualliflik huquqi — Olib tashlash so'rovlari va e'tirozlar" | `D-admin/40-nav-mualliflik-huquqi-copyright-renders-safe-actio.png` |
| 41 | Nav: Shikoyatlar (/reports) renders + safe action | **PASS** | open filter; "Shikoyatlar — Tinglovchilar treklar, albomlar, pleylistlar, profillar va izohlar ustidan y" | `D-admin/41-nav-shikoyatlar-reports-renders-safe-action.png` |
| 42 | Nav: Moliya paneli (/finance) renders + safe action | **PASS** | view only; "Moliya paneli — Tushum, obunalar va qaytarishlar" | `D-admin/42-nav-moliya-paneli-finance-renders-safe-action.png` |
| 43 | Nav: Tariflar (/plans) renders + safe action | **PASS** | search "acc"; "Tariflar — Narxlar, sinov muddati va promokodlar" | `D-admin/43-nav-tariflar-plans-renders-safe-action.png` |
| 44 | Nav: To'lovlar (/payments) renders + safe action | **PASS** | search "acc"; "To'lovlar — Click, Payme, Uzum va karta to'lovlari (faqat o'qish)" | `D-admin/44-nav-to-lovlar-payments-renders-safe-action.png` |
| 45 | Nav: Royalti (/royalties) renders + safe action | **PASS** | open filter; "Royalti — Oylik hisob-kitob: ko‘rib chiqish → ikki kishilik tasdiq → to‘lov" | `D-admin/45-nav-royalti-royalties-renders-safe-action.png` |
| 46 | Nav: Reklama (/ads) renders + safe action | **PASS** | search "acc"; "Reklama — Banner, video va pleyer muqovasi reklamalari" | `D-admin/46-nav-reklama-ads-renders-safe-action.png` |
| 47 | Nav: Reklama beruvchilar (/ads/advertisers) renders + safe action | **PASS** | search "acc"; "Reklama beruvchilar — Kampaniyalar egalari: rekvizitlar va aloqa ma'lumotlari" | `D-admin/47-nav-reklama-beruvchilar-ads-advertisers-renders-sa.png` |
| 48 | Nav: Bildirishnomalar (/notifications) renders + safe action | **PASS** | search "acc"; "Bildirishnomalar — Push kampaniyalar va ilova ichidagi xabarlar" | `D-admin/48-nav-bildirishnomalar-notifications-renders-safe-ac.png` |
| 49 | Nav: Tizim holati (/ops/health) renders + safe action | **PASS** | open filter; "Tizim holati — Xizmatlar, navbatlar, transkodlash, SMS va saqlash" | `D-admin/49-nav-tizim-holati-ops-health-renders-safe-action.png` |
| 50 | Nav: Funksiya bayroqlari (/ops/flags) renders + safe action | **PASS** | view only; "Funksiya bayroqlari — Yangi imkoniyatlarni foiz bo‘yicha va nishonli yoqish" | `D-admin/50-nav-funksiya-bayroqlari-ops-flags-renders-safe-act.png` |
| 51 | Nav: Sozlamalar (/settings) renders + safe action | **PASS** | tab "SMS"; "Sozlamalar — Platforma qoidalari. O‘zgartirish ikkinchi tasdiq va qayta autentifikatsiya t" | `D-admin/51-nav-sozlamalar-settings-renders-safe-action.png` |
| 52 | Nav: Adminlar (/security/admins) renders + safe action | **PASS** | search "acc"; "Adminlar — Admin akkauntlari va ularning rollari" | `D-admin/52-nav-adminlar-security-admins-renders-safe-action.png` |
| 53 | Nav: Rollar va ruxsatlar (/security/roles) renders + safe action | **PASS** | view only; "Rollar va ruxsatlar — Maxsus rol yarating va ruxsatlar matritsasini tahrirlang" | `D-admin/53-nav-rollar-va-ruxsatlar-security-roles-renders-saf.png` |
| 54 | Nav: To'rt ko'z tasdiqlari (/security/approvals) renders + safe action | **PASS** | search "acc"; "To'rt ko'z tasdiqlari — Muhim amallar ikkinchi admin tomonidan tasdiqlanadi" | `D-admin/54-nav-to-rt-ko-z-tasdiqlari-security-approvals-rende.png` |
| 55 | Nav: Kirishlar tarixi (/security/logins) renders + safe action | **PASS** | search "acc"; "Kirishlar tarixi — Admin akkauntlariga kirish urinishlari" | `D-admin/55-nav-kirishlar-tarixi-security-logins-renders-safe-.png` |
| 56 | Nav: IP ruxsat ro‘yxati (/security/ip) renders + safe action | **PASS** | view only; "IP ruxsat ro‘yxati — Admin panelga faqat shu manzillardan kirish mumkin (CIDR)" | `D-admin/56-nav-ip-ruxsat-ro-yxati-security-ip-renders-safe-ac.png` |
| 57 | Nav: Audit jurnali (/audit) renders + safe action | **PASS** | open filter; "Audit jurnali — Adminlar va tizimning barcha muhim harakatlari" | `D-admin/57-nav-audit-jurnali-audit-renders-safe-action.png` |
| 58 | Nav: Integratsiyalar (/integrations) renders + safe action | **PASS** | view only; "Integratsiyalar — Uchinchi tomon xizmatlari kalitlari: SMS, to'lov, kirish, pochta, push. " | `D-admin/58-nav-integratsiyalar-integrations-renders-safe-acti.png` |

### E-mobile

| # | Step | Result | Notes | Screenshot |
|---|---|---|---|---|
| 01 | Expo web export (390x844) loads home from the real API (trending: Tong Sadosi by Acc Sado) | **PASS** | home rendered, API https://localhost:57674 (TLS proxy → 57671) | `E-mobile/01-expo-web-export-390x844-loads-home-from-the-real-a.png` |
| 02 | Login: Profil → "Kirish" → phone +998 97 777 04 04 → SMS OTP → signed in | **PASS** | in-memory session (web build keeps tokens in memory by design); profile shows: Tinglovchi. Profilni tahrirlash / Bildirishnoma sozlamalari / Chiqish | `E-mobile/02-login-profil-kirish-phone-998-97-777-04-04-sms-otp.png` |
| 03 | Search "Tong" → Tong Sadosi in results | **PASS** | results: Tong Sadosi / Acc Sado / Acc Sado / Acc Sado | `E-mobile/03-search-tong-tong-sadosi-in-results.png` |
| 04 | Play Tong Sadosi → audio advances (HLS) | **SKIP** | Not supported on the web export: apps/mobile/src/player/engine.web.ts is a design-preview engine (plain HTMLAudioElement, no hls.js), so encrypted HLS cannot play in Chrome; the real player is react-native-track-player (native only, no emulator here). Tap did open the mini player + full player with the right track/sour… | `E-mobile/04-play-tong-sadosi-audio-advances-hls.png` |
