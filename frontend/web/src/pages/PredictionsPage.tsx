import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BucketPicker } from "../components/BucketPicker";
import { CricketIcon } from "../components/CricketIcon";
import { PageIntro } from "../components/PageIntro";
import { api, ApiClientError } from "../lib/api";
import type { LeaderboardScope, PredictionBucket, PredictionStatus } from "../lib/types";
import { useAuth } from "../state/AuthContext";
import { useMatch } from "../state/MatchContext";

function statusChipClass(status: PredictionStatus, points: number | null): string {
  if (status === "settled") {
    if (points === 10) return "chip chip-green";
    if (points === 3) return "chip chip-blue";
    return "chip";
  }
  if (status === "locked") return "chip chip-amber";
  if (status === "void") return "chip";
  return "chip chip-blue";
}

function statusLabel(status: PredictionStatus, points: number | null): string {
  if (status === "settled") {
    if (points === 10) return "Exact";
    if (points === 3) return "Adjacent";
    return "Miss";
  }
  if (status === "locked") return "Locked";
  if (status === "void") return "Void";
  return "Open";
}

export function PredictionsPage() {
  const { user, token } = useAuth();
  const {
    match,
    predictions,
    leaderboard,
    leaderboardScope,
    setLeaderboardScope,
    leaderboardInnings,
    setLeaderboardInnings,
    refreshPredictions,
    refreshLeaderboard
  } = useMatch();

  const [selection, setSelection] = useState<{ key: string; bucket: PredictionBucket }>({
    key: "",
    bucket: "6-10"
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedbackState, setFeedback] = useState<{ key: string; kind: "ok" | "err"; text: string } | null>(null);

  const openOver = predictions?.openOver ?? null;
  const openOverKey = openOver && match
    ? `${match.id}:${match.cycle}:${openOver.innings}:${openOver.over}`
    : "";
  const bucket = selection.key === openOverKey ? selection.bucket : "6-10";
  const feedback = feedbackState?.key === openOverKey ? feedbackState : null;
  const existingPick = useMemo(() => {
    if (!openOver || !predictions) return null;
    return predictions.myPredictions.find((p) => p.innings === openOver.innings && p.over === openOver.over) ?? null;
  }, [openOver, predictions]);

  const handleSubmit = async () => {
    if (!match || !openOver || !token) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.createPrediction(
        match.id,
        { innings: openOver.innings, over: openOver.over, bucket },
        token
      );
      setFeedback({
        key: openOverKey,
        kind: "ok",
        text: `Saved ${bucket} for over ${openOver.over}. One pick per over is allowed.`
      });
      await Promise.all([refreshPredictions(), refreshLeaderboard()]);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        await refreshPredictions();
        setFeedback({
          key: openOverKey,
          kind: "err",
          text: `Over ${openOver.over} locked while your pick was being sent. The available over above has been refreshed; choose again.`
        });
        return;
      }
      setFeedback({
        key: openOverKey,
        kind: "err",
        text: err instanceof ApiClientError ? err.message : "Could not save prediction."
      });
    } finally {
      setSubmitting(false);
    }
  };

  const entries = leaderboard?.entries ?? [];
  const top3 = entries.slice(0, 3);

  return (
    <main id="main" className="page">
      <PageIntro
        eyebrow="Predictions"
        title="Call the next over"
        lede="Pick the runs bracket for the over that is open. Exact picks earn 10 points, adjacent brackets earn 3. Points only, no wagering."
      >
        <div className="context-card">
          <span className="context-label">{match ? "Live match" : "No live match"}</span>
          {match ? (
            <>
              <span className="context-value">
                {match.score.runs}/{match.score.wickets}
                <span className="context-sub"> · {match.score.overs} ov</span>
              </span>
              <span className="context-sub">
                {match.title} · Innings {match.currentInnings}
              </span>
            </>
          ) : (
            <span className="context-sub">Predictions open once a match is live.</span>
          )}
        </div>
      </PageIntro>

      <div className="split">
        <div className="stack">
          <section className="sheet" aria-labelledby="active-pred">
            <div className="sheet-head">
              <div>
                <h2 className="sheet-title" id="active-pred">
                  {openOver ? `Over ${openOver.over} runs` : "Over prediction"}
                </h2>
                <p className="sheet-meta">
                  {openOver
                    ? `Innings ${openOver.innings} · Locks when ball ${openOver.locksOnBall} is bowled`
                    : "No over currently open for predictions"}
                </p>
              </div>
              {openOver && (
                <span className="chip chip-amber icon-label">
                  <CricketIcon name="lock" size={12} />
                  <span>Locks {openOver.locksOnBall}</span>
                </span>
              )}
            </div>

            <div className="sheet-body stack" aria-busy={submitting}>
              {openOver ? (
                <>
                  <BucketPicker
                    label={`Runs bracket for over ${openOver.over}`}
                    value={user ? (existingPick?.bucket ?? bucket) : null}
                    onChange={(next) => setSelection({ key: openOverKey, bucket: next })}
                    distribution={openOver.distribution}
                    disabled={!user || Boolean(existingPick) || submitting}
                  />

                  <div className="stack" style={{ gap: 6 }}>
                    <div className="between" style={{ fontSize: 12, color: "var(--text-3)" }}>
                      <span>
                        {openOver.totalPicks} fan pick{openOver.totalPicks === 1 ? "" : "s"}
                      </span>
                      <span>Points only</span>
                    </div>
                    <div
                      className="dist-bar"
                      role="img"
                      aria-label={`Fan picks: ${openOver.distribution["0-5"]}% chose 0 to 5, ${openOver.distribution["6-10"]}% chose 6 to 10, ${openOver.distribution["11+"]}% chose 11 plus`}
                    >
                      <span style={{ width: `${openOver.distribution["0-5"]}%`, background: "var(--blue)" }} />
                      <span style={{ width: `${openOver.distribution["6-10"]}%`, background: "var(--green)" }} />
                      <span style={{ width: `${openOver.distribution["11+"]}%`, background: "var(--amber)" }} />
                    </div>
                    <ul className="dist-legend" aria-hidden="true">
                      <li>
                        <span className="swatch swatch-blue" />
                        0–5
                      </li>
                      <li>
                        <span className="swatch swatch-green" />
                        6–10
                      </li>
                      <li>
                        <span className="swatch swatch-amber" />
                        11+
                      </li>
                    </ul>
                  </div>

                  <div className="between action-row">
                    <span className="sheet-meta">10 pts exact · 3 pts adjacent</span>
                    {!user ? (
                      <Link className="btn btn-primary btn-sm" to="/account">
                        Log in to pick
                      </Link>
                    ) : existingPick ? (
                      <span className="chip chip-green">Picked {existingPick.bucket}</span>
                    ) : (
                      <button
                        className="btn btn-primary btn-sm"
                        type="button"
                        onClick={() => void handleSubmit()}
                        disabled={submitting}
                      >
                        {submitting ? "Saving..." : `Save pick (${bucket})`}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="notice">
                  Predictions open before the first legal delivery of an over. Check back after the current innings
                  transition.
                </div>
              )}

              {feedback && (
                <div
                  className={`notice ${feedback.kind === "ok" ? "notice-green" : "notice-red"}`}
                  role={feedback.kind === "err" ? "alert" : "status"}
                >
                  {feedback.text}
                </div>
              )}
            </div>
          </section>

          <section className="sheet" aria-labelledby="history-title">
            <div className="sheet-head">
              <h2 className="sheet-title" id="history-title">
                Your picks
              </h2>
              <span className="sheet-meta">Scored after 6 legal balls</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Over</th>
                    <th scope="col">Pick</th>
                    <th scope="col">Actual</th>
                    <th scope="col">Result</th>
                    <th scope="col" className="num">
                      Pts
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {!user ? (
                    <tr>
                      <td colSpan={5} className="empty-cell">
                        <Link to="/account" className="touch-link">Log in</Link> to save picks and track points.
                      </td>
                    </tr>
                  ) : !predictions || predictions.myPredictions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="empty-cell">
                        No picks saved yet for this match cycle.
                      </td>
                    </tr>
                  ) : (
                    predictions.myPredictions.map((pred) => (
                      <tr key={pred.id}>
                        <td>
                          Inn {pred.innings} Ov {pred.over}
                        </td>
                        <td>{pred.bucket}</td>
                        <td>
                          {pred.actualRuns !== null && pred.actualBucket
                            ? `${pred.actualRuns} (${pred.actualBucket})`
                            : "—"}
                        </td>
                        <td>
                          <span className={statusChipClass(pred.status, pred.points)}>
                            {statusLabel(pred.status, pred.points)}
                          </span>
                        </td>
                        <td className="num">
                          {pred.points !== null ? (pred.points > 0 ? `+${pred.points}` : "0") : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-foot">
              <span>Incomplete overs at innings end settle as void (0 pts).</span>
            </div>
          </section>
        </div>

        <aside className="sheet" aria-labelledby="lb-title">
          <div className="sheet-head">
            <h2 className="sheet-title icon-label" id="lb-title">
              <CricketIcon name="trophy" size={15} className="icon-green" />
              <span>Leaderboard</span>
            </h2>
            <div className="filter-bar">
              <label className="sr-only" htmlFor="lbScope">
                Filter leaderboard
              </label>
              <select
                id="lbScope"
                className="input input-inline"
                value={leaderboardScope}
                onChange={(e) => setLeaderboardScope(e.target.value as LeaderboardScope)}
              >
                <option value="match">This match</option>
                <option value="innings">Innings</option>
                <option value="all">All matches</option>
              </select>
              {leaderboardScope === "innings" && (
                <>
                  <label className="sr-only" htmlFor="lbInnings">
                    Select innings
                  </label>
                  <select
                    id="lbInnings"
                    className="input input-inline"
                    value={leaderboardInnings}
                    onChange={(e) => setLeaderboardInnings(Number(e.target.value) as 1 | 2)}
                  >
                    <option value={1}>1st inn</option>
                    <option value={2}>2nd inn</option>
                  </select>
                </>
              )}
            </div>
          </div>

          {top3.length === 3 && (
            <div className="podium" aria-label="Top three fans">
              <div className="podium-step second">
                <div className="podium-rank">
                  <span className="sr-only">Rank </span>2
                </div>
                <div className="podium-name">{top3[1]!.name}</div>
                <div className="podium-pts">
                  {top3[1]!.points}
                  <span className="podium-unit"> pts</span>
                </div>
              </div>
              <div className="podium-step first">
                <div className="podium-rank icon-label" style={{ justifyContent: "center" }}>
                  <CricketIcon name="trophy" size={14} className="icon-green" />
                  <span>
                    <span className="sr-only">Rank </span>1
                  </span>
                </div>
                <div className="podium-name">{top3[0]!.name}</div>
                <div className="podium-pts">
                  {top3[0]!.points}
                  <span className="podium-unit"> pts</span>
                </div>
              </div>
              <div className="podium-step third">
                <div className="podium-rank">
                  <span className="sr-only">Rank </span>3
                </div>
                <div className="podium-name">{top3[2]!.name}</div>
                <div className="podium-pts">
                  {top3[2]!.points}
                  <span className="podium-unit"> pts</span>
                </div>
              </div>
            </div>
          )}

          <div className="table-wrap leaderboard-table-wrap">
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Fan</th>
                  <th scope="col" className="num">
                    Exact
                  </th>
                  <th scope="col" className="num">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="empty-cell">
                      Standings appear once overs settle.
                    </td>
                  </tr>
                ) : (
                  entries.map((entry) => (
                    <tr
                      key={entry.userId}
                      className={user && entry.userId === user.id ? "is-you" : undefined}
                    >
                      <td>{entry.rank}</td>
                      <td>
                        {entry.name}
                        {user && entry.userId === user.id ? <span className="you-tag"> (you)</span> : null}
                      </td>
                      <td className="num">{entry.exactCount}</td>
                      <td className="num">
                        <strong>{entry.points}</strong>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </aside>
      </div>

      <footer className="footnote">
        <span>Points only · No real-money wagering</span>
        <span>{match ? match.title : "No active match"}</span>
      </footer>
    </main>
  );
}
