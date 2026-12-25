ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS toss_winner_code TEXT,
  ADD COLUMN IF NOT EXISTS toss_winner_name TEXT,
  ADD COLUMN IF NOT EXISTS toss_decision TEXT;

ALTER TABLE matches
  DROP CONSTRAINT IF EXISTS matches_toss_decision_check;

ALTER TABLE matches
  ADD CONSTRAINT matches_toss_decision_check
  CHECK (toss_decision IS NULL OR toss_decision IN ('bat', 'field'));

UPDATE matches
SET toss_winner_code = team1_code,
    toss_winner_name = team1_name,
    toss_decision = 'bat'
WHERE id = 'demo'
  AND toss_winner_code IS NULL;
