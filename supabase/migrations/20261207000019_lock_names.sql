-- Security check, 7 Dec 2026: payout accounts must be in the member's own name, and that check compares against
-- the name on their profile. Members could change their profile name directly through the API (no screen in the
-- app does this), which would let a verified member rename themselves and add someone else's account, or look
-- like another member in a group. Names now come only from sign-up; support can correct them on the server.
revoke update (first_name, last_name) on public.profiles from authenticated;
