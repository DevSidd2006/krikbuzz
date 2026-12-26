import type { PlayingXI, ScorecardInnings } from "../lib/types";
import { CricketIcon } from "./CricketIcon";
import { TeamFlag } from "./TeamFlag";

interface ScorecardPanelProps {
  scorecard: ScorecardInnings[] | undefined;
}

export function ScorecardPanel({ scorecard }: ScorecardPanelProps) {
  if (!scorecard || scorecard.length === 0) {
    return (
      <section className="sheet" aria-label="Full scorecard">
        <div className="sheet-body">
          <div className="empty-state">
            <p className="empty-title">Scorecard unavailable</p>
            <p className="sheet-meta">
              Batting, bowling, and fall-of-wickets tables will appear once play begins and scorecard data is recorded.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="stack">
      {scorecard.map((inn) => (
        <section
          key={inn.innings}
          className="sheet"
          aria-labelledby={`scorecard-inn-${inn.innings}`}
        >
          <div className="sheet-head">
            <div className="row" style={{ gap: 8 }}>
              <TeamFlag code={inn.battingTeamCode} />
              <h2 className="sheet-title" id={`scorecard-inn-${inn.innings}`}>
                {inn.battingTeamName} ({inn.battingTeamCode}) — Innings {inn.innings}
              </h2>
            </div>
            <span className="sheet-meta" style={{ fontVariantNumeric: "tabular-nums" }}>
              <strong>
                {inn.runs}/{inn.wickets}
              </strong>{" "}
              ({inn.overs} ov · RR {inn.runRate.toFixed(2)})
            </span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="icon-label">
                      <CricketIcon name="bat" size={14} />
                      <span>Batter</span>
                    </span>
                  </th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">B</th>
                  <th scope="col" className="num">4s</th>
                  <th scope="col" className="num">6s</th>
                  <th scope="col" className="num">SR</th>
                </tr>
              </thead>
              <tbody>
                {inn.batters.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      No batters recorded yet.
                    </td>
                  </tr>
                ) : (
                  inn.batters.map((batter) => (
                    <tr key={batter.name}>
                      <td>
                        <div className="batter-name">
                          <span>{batter.name}</span>
                          {batter.onStrike && (
                            <span className="icon-live" title="On strike" aria-label="on strike">
                              <CricketIcon name="bat" size={13} />
                            </span>
                          )}
                        </div>
                        <div className="batter-sub">
                          {batter.out ? (batter.dismissal ?? "out").replace("c (fielder not recorded) b ", "caught b ").replace(/^st b /, "stumped b ") : "not out"}
                        </div>
                      </td>
                      <td className="num">
                        <strong>{batter.runs}</strong>
                      </td>
                      <td className="num">{batter.balls}</td>
                      <td className="num">{batter.fours}</td>
                      <td className="num">{batter.sixes}</td>
                      <td className="num">{batter.strikeRate.toFixed(1)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="scorecard-extras">
            <div className="between">
              <span className="sheet-meta icon-label">
                <CricketIcon name="extras" size={14} className="icon-amber" />
                <span>Extras</span>
              </span>
              <span className="scorecard-extras-val">
                <strong>{inn.extras.total}</strong> (w {inn.extras.wides}, nb {inn.extras.noBalls}, b{" "}
                {inn.extras.byes}, lb {inn.extras.legByes})
              </span>
            </div>
            {inn.yetToBat.length > 0 && (
              <p className="sheet-meta" style={{ margin: "6px 0 0" }}>
                <strong>Yet to bat:</strong> {inn.yetToBat.join(", ")}
              </p>
            )}
          </div>

          <div className="scorecard-subhead">
            <h3 className="sheet-title icon-label" style={{ fontSize: 13 }}>
              <CricketIcon name="ball" size={15} />
              <span>Bowling — {inn.bowlingTeamName} ({inn.bowlingTeamCode})</span>
            </h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="icon-label">
                      <CricketIcon name="ball" size={14} />
                      <span>Bowler</span>
                    </span>
                  </th>
                  <th scope="col" className="num">O</th>
                  <th scope="col" className="num">M</th>
                  <th scope="col" className="num">R</th>
                  <th scope="col" className="num">W</th>
                  <th scope="col" className="num">Econ</th>
                </tr>
              </thead>
              <tbody>
                {inn.bowlers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="empty-cell">
                      No overs bowled yet.
                    </td>
                  </tr>
                ) : (
                  inn.bowlers.map((bowler) => (
                    <tr key={bowler.name}>
                      <td>{bowler.name}</td>
                      <td className="num">{bowler.overs}</td>
                      <td className="num">{bowler.maidens}</td>
                      <td className="num">{bowler.runs}</td>
                      <td className="num">
                        <strong>{bowler.wickets}</strong>
                      </td>
                      <td className="num">{bowler.economy.toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="scorecard-subhead">
            <h3 className="sheet-title icon-label" style={{ fontSize: 13 }}>
              <CricketIcon name="wicket" size={15} className="icon-live" />
              <span>Fall of wickets</span>
            </h3>
          </div>
          <div className="sheet-body">
            {inn.fallOfWickets.length === 0 ? (
              <p className="sheet-meta" style={{ margin: 0 }}>
                No wickets fallen yet.
              </p>
            ) : (
              <ul className="fow-list">
                {inn.fallOfWickets.map((fow) => (
                  <li key={`${inn.innings}-${fow.wicketNumber}`} className="fow-item">
                    <strong>{fow.score}</strong> ({fow.batter}, {fow.overDisplay} ov
                    {fow.dismissalType === "run_out"
                      ? " · run out"
                      : fow.bowler
                        ? ` · ${fow.dismissalType === "bowled" ? "b" : `${fow.dismissalType} b`} ${fow.bowler}`
                        : ` · ${fow.dismissalType.replace("_", " ")}`})
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}

      {scorecard.length === 1 && (
        <section className="sheet" aria-label="Second innings status">
          <div className="sheet-body">
            <div className="empty-state compact">
              <p className="empty-title">2nd innings not started yet</p>
              <p className="sheet-meta">
                The second innings scorecard will appear once the chase begins.
              </p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

interface PlayingXIPanelProps {
  playingXI: PlayingXI | null | undefined;
}

export function PlayingXIPanel({ playingXI }: PlayingXIPanelProps) {
  if (!playingXI) {
    return (
      <section className="sheet" aria-label="Playing XI">
        <div className="sheet-body">
          <div className="empty-state">
            <p className="empty-title">Playing XI unavailable</p>
            <p className="sheet-meta">
              Official team lineups will appear here once announced.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const teams = [playingXI.team1, playingXI.team2];

  return (
    <div className="xi-grid">
      {teams.map((team) => (
        <section key={team.code} className="sheet" aria-labelledby={`xi-${team.code}`}>
          <div className="sheet-head">
            <div className="row" style={{ gap: 8 }}>
              <TeamFlag code={team.code} />
              <CricketIcon name="helmet" size={16} className="icon-muted" />
              <h2 className="sheet-title" id={`xi-${team.code}`}>
                {team.name} ({team.code})
              </h2>
            </div>
            <span className="sheet-meta">{team.players.length} players</span>
          </div>
          <div className="sheet-body">
            {team.players.length === 0 ? (
              <p className="sheet-meta" style={{ margin: 0 }}>
                Lineup not announced yet.
              </p>
            ) : (
              <ol className="xi-list">
                {team.players.map((player) => (
                  <li key={player} className="xi-player">
                    {player}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
