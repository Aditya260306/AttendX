-- Migration: Add overtime_eligible to employees, add shift_start/shift_end to devices
-- Run this in your Supabase SQL Editor

ALTER TABLE public.employees
ADD COLUMN IF NOT EXISTS overtime_eligible BOOLEAN DEFAULT TRUE;

ALTER TABLE public.devices
ADD COLUMN IF NOT EXISTS shift_start TIME DEFAULT NULL,
ADD COLUMN IF NOT EXISTS shift_end TIME DEFAULT NULL;
