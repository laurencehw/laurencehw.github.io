-- Counters for the textbook tutor's usage limits. Run once in the Supabase SQL
-- editor of the project that holds them. Only the service role can call the
-- two functions; the tables have row-level security on and no policies, so
-- the public API keys can neither read nor write them. Visitors are stored as
-- salted hashes of their IP address and kept for seven days; no question text
-- is stored.

create table if not exists public.tutor_visitors (
  day date not null,
  visitor text not null,
  n int not null default 0,
  minute_start timestamptz not null default now(),
  minute_n int not null default 0,
  primary key (day, visitor)
);

create table if not exists public.tutor_spend (
  day date primary key,
  usd numeric(12, 6) not null default 0,
  questions int not null default 0
);

alter table public.tutor_visitors enable row level security;
alter table public.tutor_spend enable row level security;

-- Returns 'ok' and counts the question, or the name of the limit that was hit.
create or replace function public.tutor_admit(
  p_visitor text, p_per_day int, p_per_minute int, p_daily_usd numeric, p_monthly_usd numeric
) returns text
language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'utc')::date;
  v public.tutor_visitors;
begin
  if coalesce((select usd from tutor_spend where day = d), 0) >= p_daily_usd then
    return 'budget_day';
  end if;
  if coalesce((select sum(usd) from tutor_spend where day >= date_trunc('month', d)::date), 0) >= p_monthly_usd then
    return 'budget_month';
  end if;

  insert into tutor_visitors (day, visitor) values (d, p_visitor) on conflict do nothing;
  select * into v from tutor_visitors where day = d and visitor = p_visitor for update;

  if v.n >= p_per_day then
    return 'visitor_day';
  end if;
  if v.minute_start > now() - interval '1 minute' and v.minute_n >= p_per_minute then
    return 'visitor_minute';
  end if;

  update tutor_visitors
     set n = n + 1,
         minute_start = case when minute_start > now() - interval '1 minute' then minute_start else now() end,
         minute_n = case when minute_start > now() - interval '1 minute' then minute_n + 1 else 1 end
   where day = d and visitor = p_visitor;
  return 'ok';
end $$;

-- Adds the cost of one answered question to today's total.
create or replace function public.tutor_record(p_usd numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  d date := (now() at time zone 'utc')::date;
begin
  insert into tutor_spend (day, usd, questions) values (d, p_usd, 1)
  on conflict (day) do update set usd = tutor_spend.usd + excluded.usd, questions = tutor_spend.questions + 1;
  delete from tutor_visitors where day < d - 7;
end $$;

revoke all on function public.tutor_admit(text, int, int, numeric, numeric) from public, anon, authenticated;
revoke all on function public.tutor_record(numeric) from public, anon, authenticated;
grant execute on function public.tutor_admit(text, int, int, numeric, numeric) to service_role;
grant execute on function public.tutor_record(numeric) to service_role;

-- What the tutor has cost, by day:
--   select day, questions, usd, round(usd / nullif(questions, 0), 5) as usd_per_question
--   from tutor_spend order by day desc;
