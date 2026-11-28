-- Optional local time of day. NULL uses reporting time + company grace.
ALTER TABLE public.devices
  ADD COLUMN IF NOT EXISTS late_after TIME WITHOUT TIME ZONE
    CHECK (late_after IS NULL OR shift_start IS NULL OR late_after >= shift_start);
