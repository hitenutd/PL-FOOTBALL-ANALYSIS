/*
 * Live Premier League data for PL Football Analysis.
 *
 * Sources (both public JSON, fetched server-side so the browser has no CORS
 * problem):
 *  - Fantasy Premier League bootstrap-static: every registered player
 *    (can_select === true), club, position, goals, assists, starts, minutes
 *    and the official photo code. Per-gameweek live endpoints are used to
 *    count real appearances (fixtures in which the player played minutes),
 *    because bootstrap-static only reports starts.
 *  - ESPN eng.1 standings: the current league table. The season is read
 *    from the response, so no season id is hard-coded.
 *
 * Responses are cached at the Vercel edge for five minutes, matching the
 * page's refresh interval, so upstream sources are not hammered.
 */

const FPL_BOOTSTRAP = 'https://fantasy.premierleague.com/api/bootstrap-static/';
const FPL_EVENT_LIVE = (gw) =>
  `https://fantasy.premierleague.com/api/event/${gw}/live/`;
const ESPN_STANDINGS =
  'https://site.api.espn.com/apis/v2/sports/soccer/eng.1/standings';

const HEADERS = {
  accept: 'application/json',
};

// Display names used by the site, keyed by each source's club name.
const CLUB_NAMES = {
  Arsenal: 'Arsenal',
  'Aston Villa': 'Aston Villa',
  Bournemouth: 'Bournemouth',
  'AFC Bournemouth': 'Bournemouth',
  Brentford: 'Brentford',
  Brighton: 'Brighton',
  'Brighton & Hove Albion': 'Brighton',
  Chelsea: 'Chelsea',
  'Coventry City': 'Coventry City',
  'Crystal Palace': 'Crystal Palace',
  Everton: 'Everton',
  Fulham: 'Fulham',
  'Hull City': 'Hull City',
  'Ipswich Town': 'Ipswich Town',
  Leeds: 'Leeds United',
  'Leeds United': 'Leeds United',
  Liverpool: 'Liverpool',
  'Man City': 'Manchester City',
  'Manchester City': 'Manchester City',
  'Man Utd': 'Manchester United',
  'Manchester United': 'Manchester United',
  Newcastle: 'Newcastle United',
  'Newcastle United': 'Newcastle United',
  "Nott'm Forest": 'Nottingham Forest',
  'Nottingham Forest': 'Nottingham Forest',
  Spurs: 'Tottenham Hotspur',
  'Tottenham Hotspur': 'Tottenham Hotspur',
  Sunderland: 'Sunderland',
};

const CLUB_COLOURS = {
  Arsenal: '#ef0107',
  'Manchester City': '#6cabdd',
  Brighton: '#0057b8',
  Liverpool: '#c8102e',
  'Leeds United': '#b8860b',
  Brentford: '#e30613',
  'Newcastle United': '#241f20',
  'Hull City': '#dd7a00',
  Chelsea: '#034694',
  Bournemouth: '#b50e12',
  'Aston Villa': '#670e36',
  'Tottenham Hotspur': '#132257',
  'Nottingham Forest': '#dd0000',
  Everton: '#003399',
  'Coventry City': '#0598d6',
  Sunderland: '#eb172b',
  Fulham: '#333333',
  'Crystal Palace': '#1b458f',
  'Ipswich Town': '#003da5',
  'Manchester United': '#da291c',
};

const POSITIONS = { 1: 'GK', 2: 'DF', 3: 'MF', 4: 'FW' };

function clubName(name) {
  return CLUB_NAMES[name] || name;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.json();
}

async function appearancesByElement(currentGameweek) {
  const gameweeks = [];
  for (let gw = 1; gw <= Math.min(currentGameweek, 38); gw += 1) {
    gameweeks.push(gw);
  }
  const payloads = await Promise.all(
    gameweeks.map((gw) => fetchJson(FPL_EVENT_LIVE(gw)).catch(() => null)),
  );
  const appearances = new Map();
  let complete = true;
  for (const payload of payloads) {
    if (!payload || !Array.isArray(payload.elements)) {
      complete = false;
      continue;
    }
    for (const element of payload.elements) {
      let playedFixtures = 0;
      if (Array.isArray(element.explain) && element.explain.length) {
        for (const fixture of element.explain) {
          const minutes = (fixture.stats || []).find(
            (s) => s.identifier === 'minutes',
          );
          if (minutes && Number(minutes.value) > 0) playedFixtures += 1;
        }
      } else if (element.stats && Number(element.stats.minutes) > 0) {
        playedFixtures = 1;
      }
      if (playedFixtures) {
        appearances.set(
          element.id,
          (appearances.get(element.id) || 0) + playedFixtures,
        );
      }
    }
  }
  return { appearances, complete };
}

function parseStandings(espn) {
  const group = espn && Array.isArray(espn.children) ? espn.children[0] : null;
  const standings = group && group.standings;
  const entries = standings && standings.entries;
  if (!Array.isArray(entries) || entries.length !== 20) {
    throw new Error('ESPN standings did not return 20 clubs');
  }
  const seasonLabel = String(standings.seasonDisplayName || '')
    .replace(/\s*English Premier League\s*/i, '')
    .replace('-', '/')
    .trim();
  const table = entries.map((entry, index) => {
    const stats = {};
    for (const stat of entry.stats || []) stats[stat.name] = stat.value;
    const club = clubName(entry.team.displayName || entry.team.name);
    return {
      position: index + 1,
      club,
      color: CLUB_COLOURS[club] || '#666666',
      played: Number(stats.gamesPlayed || 0),
      won: Number(stats.wins || 0),
      drawn: Number(stats.ties || 0),
      lost: Number(stats.losses || 0),
      goalDifference: Number(stats.pointDifferential || 0),
      points: Number(stats.points || 0),
    };
  });
  return { seasonLabel, table };
}

async function getLiveData() {
  const [bootstrap, espn] = await Promise.all([
    fetchJson(FPL_BOOTSTRAP),
    fetchJson(ESPN_STANDINGS),
  ]);

  if (
    !bootstrap ||
    !Array.isArray(bootstrap.elements) ||
    !Array.isArray(bootstrap.teams) ||
    bootstrap.teams.length !== 20
  ) {
    throw new Error('FPL bootstrap-static did not return 20 clubs');
  }

  const currentEvent =
    bootstrap.events.find((e) => e.is_current) ||
    [...bootstrap.events].reverse().find((e) => e.finished) ||
    bootstrap.events[0];
  const currentGameweek = currentEvent ? Number(currentEvent.id) : 0;

  const { appearances, complete: appearancesComplete } =
    await appearancesByElement(currentGameweek);

  const teamsById = new Map(bootstrap.teams.map((t) => [t.id, t]));
  const players = bootstrap.elements
    .filter((e) => e.can_select)
    .map((e) => {
      const team = teamsById.get(e.team);
      const club = clubName(team ? team.name : 'Unknown');
      const photoCode = String(e.photo || '').replace(/\.(jpg|png)$/i, '');
      return {
        code: Number(e.code) || null,
        name:
          e.known_name ||
          `${e.first_name || ''} ${e.second_name || ''}`.trim() ||
          e.web_name,
        club,
        color: CLUB_COLOURS[club] || '#666666',
        pos: POSITIONS[e.element_type] || 'MF',
        apps: appearances.get(e.id) || 0,
        starts: Number(e.starts || 0),
        minutes: Number(e.minutes || 0),
        goals: Number(e.goals_scored || 0),
        assists: Number(e.assists || 0),
        photo: photoCode || null,
      };
    })
    .sort(
      (a, b) =>
        b.goals + b.assists - (a.goals + a.assists) ||
        b.goals - a.goals ||
        a.name.localeCompare(b.name),
    );

  if (players.length < 400) {
    throw new Error(`FPL returned only ${players.length} selectable players`);
  }

  const { seasonLabel, table } = parseStandings(espn);

  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    season: seasonLabel || null,
    gameweek: currentGameweek || null,
    appearancesComplete,
    playerCount: players.length,
    players,
    table,
    sources: {
      players: 'Fantasy Premier League (official Premier League data)',
      table: 'ESPN Premier League standings',
    },
  };
}

async function handler(req, res) {
  try {
    const data = await getLiveData();
    res.setHeader(
      'Cache-Control',
      'public, s-maxage=300, stale-while-revalidate=600',
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(200).json(data);
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.status(502).json({
      ok: false,
      error: 'Live Premier League data is temporarily unavailable.',
      detail: String(error && error.message ? error.message : error),
    });
  }
}

module.exports = handler;
module.exports.getLiveData = getLiveData;
