# Cricket rules for implementation

Cric was consulted for this review on 2026-12-23. Treat the competition contract in info.md as binding. Confirm unusual dismissal cases against the MCC Laws before coding them.

## Scorecard rules to implement
- A wide or no-ball does not advance the legal-ball count. An over ends after six legal deliveries.
- Byes and leg-byes advance the legal-ball count when the delivery is otherwise legal; they add to the team total but not the batter runs.
- A wicket can occur on an illegal delivery: for example, a stumping on a wide. The over still continues.
- A chase ends as soon as the target is reached, including mid-over. An innings ends when ten wickets fall.
- Store each delivery as structured runs, extras, legality, dismissal, and participants so the scoreboard can be recalculated.

## Test examples
1. Five legal deliveries, then a wide with a stumping: one wicket, extra run, still five legal deliveries in the over.
2. Five legal deliveries, then a no-ball: add the no-ball extra, still five legal deliveries. The next legal delivery completes the over.
3. A chase reaches its target after three legal deliveries: end the innings at x.3 and do not generate the remaining balls.

## Project choices still open
- Decide whether an over prediction is void or settled from runs scored when the innings ends mid-over. The spec says scored after the over, so do not silently choose a policy.
- Define how the demo match resets after its final innings while per-match replay sequence numbers keep increasing.
- Define tie and super-over behavior only if included in scope.

## Verification note
Cric supplied this as advisory review without source links. The unusual dismissal claims in the review, particularly hit wicket on a no-ball, were not adopted here pending an authoritative law check.
