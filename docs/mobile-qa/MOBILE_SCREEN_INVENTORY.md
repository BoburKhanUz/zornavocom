# Mobil ekranlar inventari

`node apps/mobile/scripts/mobile-qa/inventory.js` yaratadi — qo'lda tahrirlanmaydi. `npm run mobile:qa:check` yangi marshrut
ro'yxatga qo'shilmagan bo'lsa yiqiladi.

Marshrutlar: 46. Tekshiriladigan holatlar: 58.

| Holat | Fayl (`src/app/`) | Manzil | Kim | Yuklanish/bo'sh/xato | Klaviatura | Varaq |
|---|---|---|---|---|---|---|
| home | `(tabs)/index.tsx` | `/` | foydalanuvchi | ha | — | — |
| search | `(tabs)/search.tsx` | `/search` | foydalanuvchi | ha | ha | — |
| library | `(tabs)/library.tsx` | `/library` | foydalanuvchi | — | — | — |
| profile | `(tabs)/profile.tsx` | `/profile` | foydalanuvchi | — | — | — |
| home-guest | `(tabs)/index.tsx` | `/` | mehmon | — | — | — |
| library-guest | `(tabs)/library.tsx` | `/library` | mehmon | — | — | — |
| profile-guest | `(tabs)/profile.tsx` | `/profile` | mehmon | — | — | — |
| login | `(auth)/login.tsx` | `/login` | mehmon | — | ha | — |
| otp | `(auth)/otp.tsx` | `/login` | mehmon | — | ha | — |
| email | `(auth)/email.tsx` | `/email` | mehmon | — | ha | — |
| mfa | `(auth)/mfa.tsx` | `/mfa` | mehmon | — | — | — |
| captcha | `(auth)/captcha.tsx` | `/captcha` | mehmon | — | — | — |
| name | `(auth)/name.tsx` | `/name` | foydalanuvchi | — | ha | — |
| album | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| artist | `artist/[id].tsx` | `/artist/a1000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| collection | `collection/[id].tsx` | `/collection/a4000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| track | `track/[id].tsx` | `/track/a3000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| genres | `genres.tsx` | `/genres` | foydalanuvchi | ha | — | — |
| genre | `genre/[id].tsx` | `/genre/milliy-pop` | foydalanuvchi | ha | — | — |
| moods | `moods.tsx` | `/moods` | foydalanuvchi | ha | — | — |
| mood | `mood/[id].tsx` | `/mood/a5000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| charts | `charts.tsx` | `/charts` | foydalanuvchi | ha | — | — |
| discover-weekly | `discover-weekly.tsx` | `/discover-weekly` | foydalanuvchi | ha | — | — |
| following | `following.tsx` | `/following` | foydalanuvchi | ha | — | — |
| playlist-liked | `playlist/[id].tsx` | `/playlist/liked` | foydalanuvchi | — | — | — |
| playlist-edit | `playlist/edit/[id].tsx` | `/playlist/edit/__PLAYLIST__` | foydalanuvchi | — | ha | — |
| playlist-edit-404 | `playlist/edit/[id].tsx` | `/playlist/edit/yoq` | foydalanuvchi | — | — | — |
| playlist-shared | `playlist/shared/[token].tsx` | `/playlist/shared/toka4000000000040008000000000000001` | foydalanuvchi | ha | — | — |
| short-link-404 | `s/[code].tsx` | `/s/abc123` | foydalanuvchi | — | — | — |
| user | `user/[id].tsx` | `/user/b9000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| username-404 | `u/[username].tsx` | `/u/topilmaydigan_nom` | foydalanuvchi | — | — | — |
| video | `video/[id].tsx` | `/video/a6000000-0000-4000-8000-000000000001` | foydalanuvchi | ha | — | — |
| notifications | `notifications/index.tsx` | `/notifications` | foydalanuvchi | ha | — | — |
| notification-settings | `notifications/settings.tsx` | `/notifications/settings` | foydalanuvchi | ha | — | — |
| premium | `premium/index.tsx` | `/premium` | foydalanuvchi | — | — | — |
| premium-invite | `premium/invite.tsx` | `/premium/invite` | foydalanuvchi | — | ha | — |
| premium-return | `premium/return.tsx` | `/premium/return?paymentId=00000000-0000-4000-8000-000000000100` | foydalanuvchi | — | — | — |
| premium-return-invalid | `premium/return.tsx` | `/premium/return` | foydalanuvchi | — | — | — |
| subscription | `premium/subscription.tsx` | `/premium/subscription` | foydalanuvchi | — | — | — |
| subscription-premium | `premium/subscription.tsx` | `/premium/subscription` | premium | — | — | — |
| presale | `presale/[id].tsx` | `/presale/00000000-0000-4000-9000-000000000001` | foydalanuvchi | — | — | — |
| presale-return | `presale/return.tsx` | `/presale/return?purchaseId=00000000-0000-4000-9000-000000000041` | foydalanuvchi | — | — | — |
| account-profile | `account/profile.tsx` | `/account/profile` | foydalanuvchi | — | ha | — |
| account-privacy | `account/privacy.tsx` | `/account/privacy` | foydalanuvchi | — | — | — |
| login-methods | `login-methods.tsx` | `/login-methods` | foydalanuvchi | ha | — | — |
| sessions | `sessions.tsx` | `/sessions` | foydalanuvchi | ha | — | — |
| audio-effects | `audio-effects.tsx` | `/audio-effects` | foydalanuvchi | — | — | — |
| support | `support/index.tsx` | `/support` | foydalanuvchi | — | — | — |
| support-new | `support/new.tsx` | `/support/new` | foydalanuvchi | — | ha | — |
| support-ticket | `support/[id].tsx` | `/support/00000000-0000-4000-a000-000000000101` | foydalanuvchi | — | ha | — |
| report | `report.tsx` | `/report?type=track&id=a3000000-0000-4000-8000-000000000001&title=Toshkent%20oqshomi` | foydalanuvchi | — | ha | — |
| not-found | `+not-found.tsx` | `/bunday-sahifa-yoq` | foydalanuvchi | — | — | — |
| mini-player | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | — | — | — |
| full-player | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | — | — | — |
| queue-sheet | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | — | — | ha |
| track-actions | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | — | — | ha |
| upsell-sheet | `album/[id].tsx` | `/album/a2000000-0000-4000-8000-000000000001` | foydalanuvchi | — | — | ha |
| oqim-sheet | `(tabs)/index.tsx` | `/` | premium | — | — | ha |

## Umumiy komponentlar (65)

`src/components/`: `../../../../brand/AnimatedSplash.tsx`, `../../../../brand/BrandLockup.tsx`, `../../../../captcha/TurnstileChallenge.tsx`, `../../../../captcha/TurnstileChallenge.web.tsx`, `../../../../chrome/AdNowPlaying.tsx`, `../../../../chrome/BottomChrome.tsx`, `../../../../chrome/MiniPlayer.tsx`, `../../../../chrome/TabBar.tsx`, `../../../../media/HomeVideos.tsx`, `../../../../media/MediaExtras.tsx`, `../../../../media/RingtoneSheet.tsx`, `../../../../media/VideoAdOverlay.tsx`, `../../../../media/VideoCard.tsx`, `../../../../media/VideoPlayerView.tsx`, `../../../../media/VideoPlayerView.web.tsx`, `../../../../media/VideoPoster.tsx`, `../../../../player/ArtistAvatar.tsx`, `../../../../player/DownloadButton.tsx`, `../../../../player/FullPlayer.tsx`, `../../../../player/LyricsButton.tsx`, `../../../../player/LyricsView.tsx`, `../../../../player/ProgressRing.tsx`, `../../../../player/SeekBar.tsx`, `../../../../player/WaveFromTrackCard.tsx`, `../../../../premium/FreeTierBanners.tsx`, `../../../../premium/PlanComparison.tsx`, `../../../../premium/PremiumUpsellSheet.tsx`, `../../../../sheets/CreatePlaylistSheet.tsx`, `../../../../sheets/QueueSheet.tsx`, `../../../../sheets/SettingsSheets.tsx`, `../../../../sheets/SheetHost.tsx`, `../../../../sheets/SheetRow.tsx`, `../../../../sheets/TrackActions.tsx`, `../../../../ui/BottomSheet.tsx`, `../../../../ui/Button.tsx`, `../../../../ui/Cover.tsx`, `../../../../ui/Equalizer.tsx`, `../../../../ui/ExplicitBadge.tsx`, `../../../../ui/HeartButton.tsx`, `../../../../ui/Icon.tsx`, `../../../../ui/IconButton.tsx`, `../../../../ui/Marquee.tsx`, `../../../../ui/OfflineBanner.tsx`, `../../../../ui/PlayPauseButton.tsx`, `../../../../ui/PressableScale.tsx`, `../../../../ui/SectionHeader.tsx`, `../../../../ui/SheetPortal.tsx`, `../../../../ui/SheetPortal.web.tsx`, `../../../../ui/Skeleton.tsx`, `../../../../ui/StateViews.tsx`, `../../../../ui/Text.tsx`, `../../../../ui/ToastHost.tsx`, `../../../../ui/ZornavoMark.tsx`, `AdBanner.tsx`, `AuthScaffold.tsx`, `Cards.tsx`, `DetailLayout.tsx`, `DetailSkeleton.tsx`, `FormScrollView.tsx`, `GenreTile.tsx`, `GradientHero.tsx`, `ReorderableTrackList.tsx`, `ScreenHeader.tsx`, `StackScreen.tsx`, `TrackRow.tsx`.
