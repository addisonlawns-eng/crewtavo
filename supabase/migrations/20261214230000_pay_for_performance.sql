-- Pay for performance (packages/core/src/p4p.ts): each person's share of the revenue of the work they
-- finish, paid whenever it comes to more than their hourly pay for the week. A pay period line keeps
-- the top-up it paid on its own, as it does piece pay and commission, so `amount` stays hourly,
-- piece pay, commission and this together, and the line still says what each part was.
alter table public.pay_period_lines
  add column p4p_amount numeric(12,2) not null default 0
    constraint pay_period_lines_p4p_amount_check check (p4p_amount >= 0);

comment on column public.pay_period_lines.p4p_amount is 'Their pay for performance top-up in the period: their share of the revenue of the work they finished, less their hourly pay, week by week (never below 0). amount is hourly, piece pay, commission and this together.';
