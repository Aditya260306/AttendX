ALTER TABLE public.daily_attendance 
ADD COLUMN IF NOT EXISTS is_modified BOOLEAN DEFAULT FALSE,
ADD COLUMN IF NOT EXISTS modification_history JSONB DEFAULT '[]'::jsonb;
