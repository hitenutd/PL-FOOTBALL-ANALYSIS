# PL Football Analysis

Premier League football players analysis website created by Hiten Kumar.

Live website: https://plfootballanalysis.vercel.app

## About

A professional Premier League performance-analysis website covering every
registered squad player from the 20 clubs, with player rankings, performance
charts, head-to-head comparison and the league table.

## Automatic updates

Player stats and the league table update automatically. When the page opens —
and every five minutes while it stays open — it fetches fresh data from
`/api/live`, a Vercel serverless function (`api/live.js`) that reads:

- **Player stats:** official Fantasy Premier League data
  (`fantasy.premierleague.com/api/bootstrap-static/`), with real appearances
  counted from the per-gameweek live endpoints.
- **League table:** ESPN Premier League standings
  (`site.api.espn.com/apis/v2/sports/soccer/eng.1/standings`).

The page shows a visible "last updated" time. If live data cannot be fetched,
it falls back to the embedded 21 December 2026 snapshot and labels it as a
snapshot, then keeps retrying automatically.

Player photos are loaded from the official Premier League photo CDN. Players
without a published official headshot are shown with initials.

## Run locally

Opening `index.html` directly shows the embedded snapshot. For live data, run
the site through Vercel (for example `vercel dev`) so `/api/live` is available,
or use the live website above.
