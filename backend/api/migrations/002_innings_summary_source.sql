ALTER TABLE innings_summaries
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'fallback';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'innings_summaries_source_check'
      AND conrelid = 'innings_summaries'::regclass
  ) THEN
    ALTER TABLE innings_summaries
      ADD CONSTRAINT innings_summaries_source_check
      CHECK (source IN ('llm', 'fallback'));
  END IF;
END $$;
