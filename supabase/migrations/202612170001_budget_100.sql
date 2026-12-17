begin;
alter table public.meal_plans drop constraint if exists meal_plans_budget_cents_check;
alter table public.meal_plans add constraint meal_plans_budget_cents_check
  check (budget_cents between 1000 and 10000);
commit;
