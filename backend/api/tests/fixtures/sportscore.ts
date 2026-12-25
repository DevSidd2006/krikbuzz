// Minimal recorded fixtures based on official SportScore widget responses
// fetched on 2026-12-25.
export const SPORTSCORE_LIST_FIXTURE = {
  sport: "cricket",
  count: 5,
  matches: [
    {
      home: "Citizens Bank",
      away: "Walton",
      home_logo: "",
      away_logo: "",
      home_score: null,
      away_score: null,
      status: "upcoming",
      status_text: "Postponed",
      coverage_mlive: false,
      live_minute: null,
      time: "2026-12-25T05:00:00+00:00",
      competition: "D3 Trophy T20",
      competition_logo: "",
      url: "/cricket/match/citizens-bank-vs-walton/",
      home_slug: "citizens-bank",
      away_slug: "walton",
      competition_slug: "d3-trophy-t20",
      country: ""
    },
    {
      home: "Islamabad Leopards",
      away: "Peshawar Panthers",
      home_logo: "",
      away_logo: "",
      home_score: "155/4",
      away_score: "0/0",
      status: "live",
      status_text: "1st innings (home)",
      coverage_mlive: true,
      live_minute: null,
      time: "2026-12-25T06:30:00+00:00",
      competition: "National T20 Cup Silver",
      competition_logo: "",
      url: "/cricket/match/peshawar-panthers-vs-islamabad-leopards/",
      home_slug: "islamabad-leopards",
      away_slug: "peshawar-panthers",
      competition_slug: "national-t20-cup-silver",
      country: ""
    },
    {
      home: "Australia",
      away: "New Zealand",
      home_logo: "https://img.thesports.com/v2/team/cd9304f60c2064bbee0b1554c32614fa.png",
      away_logo: "https://img.thesports.com/v2/team/2fbdcf65cdd2318ff7b852a55d43c14d.png",
      home_score: null,
      away_score: null,
      status: "upcoming",
      status_text: "Not started",
      coverage_mlive: true,
      live_minute: null,
      time: "2026-12-25T23:30:00+00:00",
      competition: "Test Series Australia vs New Zealand",
      competition_logo: "https://img.thesports.com/v2/unique-tournament/28fb13a6e0af43f3b2894dd42707cc86.png",
      url: "/cricket/match/australia-vs-new-zealand/",
      home_slug: "australia",
      away_slug: "new-zealand",
      competition_slug: "test-series-australia-vs-new-zealand",
      country: ""
    },
    {
      home: "India",
      away: "England",
      home_logo: "",
      away_logo: "",
      home_score: "182/5",
      away_score: "170/8",
      status: "finished",
      status_text: "Ended",
      coverage_mlive: false,
      live_minute: null,
      time: "2026-12-24T13:30:00+00:00",
      competition: "T20I Series",
      competition_logo: "",
      url: "/cricket/match/india-vs-england/",
      home_slug: "india",
      away_slug: "england",
      competition_slug: "t20i-series",
      country: ""
    },
    {
      // Malformed URL should be dropped safely rather than leaking an arbitrary URL
      home: "Bad Row",
      away: "Evil Team",
      home_score: null,
      away_score: null,
      status: "live",
      status_text: "In progress",
      time: "2026-12-25T07:00:00+00:00",
      competition: "Bad Cup",
      url: "https://evil.example/redirect"
    }
  ],
  updated: "2026-12-25T07:54:38.335684+00:00"
};

export const SPORTSCORE_DETAIL_FIXTURE = {
  sport: "cricket",
  match: {
    home: "Islamabad Leopards",
    away: "Peshawar Panthers",
    home_logo: "",
    away_logo: "",
    home_score: "156/4",
    away_score: "0/0",
    status: "live",
    status_text: "1st innings (home)",
    coverage_mlive: true,
    live_minute: null,
    time: "2026-12-25T06:30:00+00:00",
    competition: "National T20 Cup Silver",
    competition_logo: "",
    url: "/cricket/match/peshawar-panthers-vs-islamabad-leopards/",
    home_slug: "islamabad-leopards",
    away_slug: "peshawar-panthers",
    competition_slug: "national-t20-cup-silver",
    country: "",
    id: "965mkzc0dvd1m1g",
    incidents: [],
    stats: [],
    lineups: null,
    cricket: {
      home: { runs: 156, wickets: 4, overs: "18" },
      away: { runs: 0, wickets: 0 }
    },
    odds: {
      markets: [
        {
          key: "ml",
          label: "Match Winner",
          type: "2way",
          rows: [{ company: "BET365", home: 2.75, away: 1.4 }]
        }
      ]
    },
    tracker: {
      id: "965mkzc0dvd1m1g",
      profile: "47q3ktv6gh1u8mx",
      sport: "cricket"
    }
  },
  updated: "2026-12-25T07:55:57.906555+00:00"
};
