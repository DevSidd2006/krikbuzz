# 21st.dev Component References — Krikbuzz Live

Selected via the connected `21st.dev` MCP server on `2026-12-23`.

## Unlocked (Code Fetched)

1. **[Prediction Market Card](https://21st.dev/@isaiahbjork/components/prediction-market-card)** (`id 2537`)
   - **Adapted in:** `02-predictions-leaderboard.html`
   - **Patterns reused:** Live `MM:SS` lock countdown, crowd pick distribution bar across buckets, reduced-motion handling.
   - **Important adaptation:** Converted to points-only over predictions (`0–5`, `6–10`, `11+`, `+10` exact / `+3` adjacent) with no wagering or currency.

2. **[Leaderboard Card](https://21st.dev/@trophyso/components/leaderboard-card)** (`id 13053`)
   - **Adapted in:** `02-predictions-leaderboard.html`
   - **Patterns reused:** Scope/run selector dropdown, stepped 1st/2nd/3rd podium heights, highlighted current-user row.

## Browsed (Pattern Inspiration Only, Not Unlocked)

- **Activity / Ball Feed:** [Activity Feed](https://21st.dev/@felipemenezes098/components/item-19) (`29394`), [Timeline](https://21st.dev/@kuratlielia/components/timeline) (`35051`), [Activity Stream](https://21st.dev/@rmahammad/components/motiq-activity-stream) (`52281`), [Animated List](https://21st.dev/@connor_b10a638f/components/honest-animated-list) (`49323`)
- **Leaderboard Table:** [Leaderboard Table](https://21st.dev/@arihantcodes_1f7b8c4d/components/leaderboard-table) (`30672`)
- **Chat & Ask Composer:** [Input Bar](https://21st.dev/@serafimcloud/components/input-bar) (`12399`), [Prompt Input](https://21st.dev/@mohammadshehadeh/components/prompt-input) (`28187`)
- **Auth Cards:** [Login / Signup](https://21st.dev/@lyanchouss/components/login-signup) (`7002`), [Login Card](https://21st.dev/@mohammadshehadeh/components/login-01) (`28353`), [Login Card Signup Form](https://21st.dev/@ephraimduncan/components/login-05) (`21492`)
- **Status Badges & Banners:** [Badge](https://21st.dev/@mahmoudilyan/components/badge) (`45651`), [Status Badge](https://21st.dev/@serafimcloud/components/status-badge) (`521`), [Banner](https://21st.dev/@serafimcloud/components/banner) (`350`)
- **Stats & Layout:** [Stats cards with links](https://21st.dev/@ephraimduncan/components/stats-cards-with-links) (`4402`), [Dashboard Sidebar](https://21st.dev/@arunjdass/components/dashboard-sidebar) (`14941`)

## Next Step (React Scaffold)
When we scaffold the React/Next.js frontend, install `clsx` and `tailwind-merge` (for `cn`), map Krikbuzz's existing dark/light CSS tokens from `styles.css`, and implement React versions of these components without importing third-party color schemes.
