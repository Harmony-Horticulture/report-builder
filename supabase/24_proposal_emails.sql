-- =====================================================================
-- 24: Proposal emails on the to-do list
--
-- A "Proposal to review" can carry the drafted homeowner email (the
-- Next Steps for Your Landscaping and Plant Assessment email): who it
-- goes to and the filled-in fields (name, service, fees, consultant,
-- estimate). The app builds the email from these with the same wording
-- and bolding as always (js/proposal-email.js).
-- Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================
alter table public.todos add column if not exists email jsonb;
notify pgrst, 'reload schema';
select 'Proposal emails are set up' as result;
