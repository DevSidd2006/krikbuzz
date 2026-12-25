# Score Platform UX Research — Navigation & Layout Takeaways for Krikbuzz

Prepared by Research Desk. Based on public reviews, design critiques, and product write-ups for Sofascore, FotMob, Flashscore, OneFootball, and LiveScore (sources accessed 2026-12-25). Facts marked Reported come from those sources; takeaways adapted to Krikbuzz are inference labeled as such.

## Platforms studied

| Platform | Best known for | Standout UX trait |
|---|---|---|
| Sofascore | Deep match stats | Infographic-first data: circular player ratings, heatmaps, shot maps; bottom bar Sport / Favourites / Feed / Fantasy; Trending tab for popular live matches; sport-switcher pill at top |
| FotMob | Matchday experience, football-first | Clean bottom bar Matches / News / Leagues / Following / More; per-team/player push alerts; Live Activities on lock screen and Dynamic Island; xG, shot maps, audio commentary |
| Flashscore | Speed across 30+ sports | Dense but efficient; fixtures, results, tables, H2H one tap away; newest redesign criticized for excess padding reducing info density |
| OneFootball | News + video beside scores | Four bottom tabs Home / Matches / TV / More; "For You" personalization; news between scores (browsing-friendly, slower quick-check) |
| LiveScore | Quick score checks | Simplest layout, closest to a plain scoreboard |

## Navigation patterns worth borrowing

**1. Bottom tab bar as the primary navigation**
Sofascore, FotMob, Flashscore, and OneFootball all use a fixed bottom bar on mobile (3–5 tabs), replacing top hamburger menus. Krikbuzz already does this with Match / Predict / Chat / More. Keep it, and consider making the active tab visually distinct (filled icon + label) like Sofascore's active underline.

**2. Sport switcher pill at the top of the home screen**
Sofascore's October 2025 redesign added a top bar that lets you switch between football, basketball, tennis, etc. in one tap — no extra scrolling. For Krikbuzz this maps to: match types or formats (T20, ODI, Test, domestic leagues) as a horizontal scrollable pill row above the match list. Takeaway: put format/sport switching at the top, not buried in a menu.

**3. Trending / popular-live row**
Sofascore's new Trending tab surfaces the most-watched live matches across all sports. For Krikbuzz: a "Most followed" or "Live now" row at the top of the match list so fans jump straight to hot matches.

**4. Personalization up front**
OneFootball's "For You" curates news by followed teams/players/competitions; Sofascore lets you pin favourite leagues to the top and reorder them. Krikbuzz inference: on the Match centre, let fans pin followed teams or leagues to the top of the list, with a scrollable pill of pinned leagues above the full list.

**5. Filter by status and date**
OneFootball's Matches tab filters live / streamable / by calendar date. FotMob shows Today highlighted with an underline, with scrollable day chips. Krikbuzz inference: add a day-chip row (Today, Tomorrow, Yesterday) and a live-only filter toggle above match cards.

**6. One tap to a match, two taps to detail**
World Football Scoreboard reports: finding a fixture takes two taps on FotMob and Sofascore — one to the competition, one to the match. Scores sit at the top of every screen so you rarely scroll to see a result. Krikbuzz already puts the score in the broadcast band at the top of the match centre. Keep scores visible above the fold on every screen.

**7. Avoid Flashscore's padding mistake**
Flashscore's recent redesign annoyed users with "huge amounts of unnecessary padding that severely reduces the amount of information visible." Krikbuzz takeaway: keep information density high — tight rows, tabular alignment, minimal whitespace between match rows. The existing mockup styles already follow this.

## Layout patterns worth borrowing

**1. Broadcast band / scoreboard at the top**
Sofascore keeps scores at the top of every screen. Krikbuzz's existing `broadcast-band` with team lines, score figures, chase summary, and chase bar is aligned with this. Keep it sticky and always visible.

**2. Ball-by-ball outcome markers as colored circles**
Sofascore's signature visual language includes circular player-rating badges and shot maps. Krikbuzz already uses `.ball` circles (run/four/six/wicket/extra) in the over strip and commentary. Keep these crisp, meaning-only, no pastel fills — matches the locked theme.

**3. Expandable league cards**
FotMob's matches tab groups matches under league cards with `v`/`^` expand/collapse signifiers. Krikbuzz inference: group match cards by competition/league with a chevron to expand/collapse, so the list stays scannable when many matches run at once.

**4. Distribution / crowd-pick bar**
Sofascore and FotMob show crowd percentages beside prediction buckets. Krikbuzz already reuses the 21st prediction-market-card pattern (`dist-bar` with bucket percentages) in `02-predictions-leaderboard.html`. Keep it.

**5. Podium leaderboard with height-stepped steps**
The 21st leaderboard-card pattern (1st/2nd/3rd stepped heights, current-user row highlighted) is already in `02-predictions-leaderboard.html`. Keep it.

## What Krikbuzz already has that aligns

- Fixed bottom mobile nav (Match / Predict / Chat / More) — matches the dominant score-app pattern.
- Topbar with brand, live tag, theme toggle — utilitarian and always visible.
- Broadcast scoreboard band with chase bar and over strip — score always above the fold.
- Dense tabular stats (batter table, plate stats) — high info density, avoids Flashscore's padding problem.
- Color-coded ball outcome circles — meaning-only, matches Sofascore's infographic-first approach.
- Dark/light theme toggle with locked Neutral Charcoal & Daylight White palette.

## Suggested navigation/layout additions for Krikbuzz

1. Add a horizontal sport/format pill row (T20, ODI, Test, domestic) at the top of the Match centre, above match cards — mirroring Sofascore's top sport switcher.
2. Add day chips (Today / Tomorrow / Yesterday) and a "Live only" filter above match cards — mirroring OneFootball/FotMob date filtering.
3. Add a "Most followed / Live now" row at the top of the match list — mirroring Sofascore's Trending tab.
4. Group match cards by league/competition with expand/collapse chevrons — mirroring FotMob's league cards.
5. Let fans pin favourite teams/leagues to the top of the list, reorderable — mirroring Sofascore's pinned leagues and OneFootball's "For You."
6. Keep the score broadcast band sticky at the top of every screen — scores never more than one tap away.

## Sources

1. Sofascore news, "A New, Smarter Home Screen" — https://www.sofascore.com/news/sofascores-new-home-screen-a-smarter-faster-way-to-follow-sports (2025-10-16)
2. Sofascore news, "A new way to navigate your Sofascore experience" — https://www.sofascore.com/news/a-new-way-to-navigate-your-sofascore-experience
3. IXD@Pratt, "Design Critique: Sofascore (iOS App)" — https://ixd.prattsi.org/2026/09/design-critique-sofascore-ios-app (2026-09-06)
4. IXD@Pratt, "Design Critique: FotMob (Android app)" — https://ixd.prattsi.org/2021/09/design-critique-fotmob-android-app (2021-09-13)
5. Prateek Qwer, "SofaScore — Product Teardown" — https://prateekqwer.github.io/TeardownofSofascore
6. Web Football Scoreboard, "The best free football score apps and sites compared" — https://www.worldfootballscoreboard.com/en/news/detail/the-best-free-football-score-apps-and-sites-compared (2026-11-19)
7. AppsApk, "Best Football Score Apps UK: FotMob vs Flashscore vs LiveScore" — https://www.appsapk.com/best-football-score-apps-uk (2026-12-19)
8. Sportspoule, "Best live score app 2026: FotMob, Flashscore and alternatives" — https://sportspoule.com/en/blog/beste-livescore-app-2026 (2026-12-22)
9. BlogTheTech, "Best Soccer Apps for Fans in 2026" — https://www.blogthetech.com/best-soccer-apps-for-fans (2026-05-02)
10. OneFootball Help Center, "What does the OneFootball app offer?" — https://onefootballsupport.zendesk.com/hc/en-us/articles/4412970161937-What-does-the-OneFootball-app-offer
11. Krikbuzz mockups/styles.css and 01–04 mockup HTML files (local, channel folder)

Note: Platform UX details (items 1–10) are Reported from the sources above; application to Krikbuzz (items under "Suggested additions") is inference from this role, not verified on Krikbuzz users.
