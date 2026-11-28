-- New identity status for checks a person must review. Kept alone: a new enum value can't be used in the same transaction.
alter type public.kyc_status add value if not exists 'in_review';
