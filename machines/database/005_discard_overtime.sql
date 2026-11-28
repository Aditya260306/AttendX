ALTER TABLE public.daily_attendance ADD COLUMN IF NOT EXISTS discard_overtime BOOLEAN DEFAULT FALSE;
