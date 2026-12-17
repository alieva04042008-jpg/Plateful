-- Run once in a new Supabase project as the database owner.
-- Money uses integer cents. Diet 0 = unrestricted, 1 = vegetarian, 2 = vegan.
create table public.recipes (
  id integer primary key,
  name text not null,
  minutes smallint not null check (minutes > 0),
  diet smallint not null check (diet between 0 and 2),
  instructions jsonb not null check (jsonb_typeof(instructions)='array'),
  owner_id uuid references auth.users(id) on delete cascade
);
create unique index recipes_catalogue_name on public.recipes(name) where owner_id is null;
create table public.ingredients (
  id text primary key check (id ~ '^[a-z]+$'),
  name text not null unique,
  pack_size integer not null check (pack_size>0),
  unit text not null,
  price_cents integer not null check (price_cents>=0),
  category text not null,
  allergen text not null default '',
  diet smallint not null default 2 check (diet between 0 and 2)
);
create table public.recipe_ingredients (
  recipe_id integer references public.recipes(id) on delete cascade,
  ingredient_id text references public.ingredients(id),
  quantity integer not null check(quantity>0),
  primary key(recipe_id,ingredient_id)
);
create index recipes_by_product on public.recipe_ingredients(ingredient_id);

create table public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  week_start date not null check(extract(isodow from week_start)=1),
  budget_cents integer not null check(budget_cents between 3500 and 10000),
  diet smallint not null check(diet between 0 and 2),
  avoid text[] not null,
  home text[] not null,
  ai_notes text not null default '' check(length(ai_notes)<=500),
  revision integer not null default 1,
  last_write uuid not null,
  updated_at timestamptz not null default now()
);
create table public.meal_plan_entries (
  plan_id uuid references public.meal_plans(id) on delete cascade,
  day_index smallint check(day_index between 0 and 6),
  status text not null check(status in ('cook','quick','out','open')),
  recipe_id integer references public.recipes(id),
  primary key(plan_id,day_index),
  check((status in ('cook','quick')) = (recipe_id is not null))
);
create index entries_by_recipe on public.meal_plan_entries(recipe_id);
create table public.shopping_list_items (
  plan_id uuid references public.meal_plans(id) on delete cascade,
  item_key text,
  ingredient_id text references public.ingredients(id),
  name text not null check(length(trim(name)) between 1 and 60),
  required_qty integer not null check(required_qty>0),
  extra_qty integer not null check(extra_qty between 0 and 100000),
  unit text not null,
  pack_size integer not null check(pack_size > 0),
  price_cents integer not null check(price_cents >= 0),
  status text not null check(status in ('buy','home','removed')),
  packs integer generated always as (case when status='buy' then (required_qty+pack_size-1)/pack_size else 0 end) stored,
  checked boolean not null default false check(not checked or status='buy'),
  primary key(plan_id,item_key),
  check((ingredient_id is not null and ingredient_id=item_key)
     or (ingredient_id is null and item_key ~ '^x-[a-f0-9-]{36}$' and extra_qty=required_qty
       and pack_size=1 and unit='items' and price_cents<=99999 and extra_qty<=999))
);
create unique index list_item_name on public.shopping_list_items(plan_id,lower(trim(name)));

-- No direct API writes. Only the two authenticated functions below can mutate a week.
alter table public.recipes enable row level security;
alter table public.ingredients enable row level security;
alter table public.recipe_ingredients enable row level security;
alter table public.meal_plans enable row level security;
alter table public.meal_plan_entries enable row level security;
alter table public.shopping_list_items enable row level security;
revoke all on public.recipes,public.ingredients,public.recipe_ingredients,
 public.meal_plans,public.meal_plan_entries,public.shopping_list_items from public,anon,authenticated;
grant select on public.recipes,public.ingredients,public.recipe_ingredients,
 public.meal_plans,public.meal_plan_entries,public.shopping_list_items to authenticated;
create policy recipes_read on public.recipes for select to authenticated
 using(owner_id is null or owner_id=(select auth.uid()));
create policy ingredients_read on public.ingredients for select to authenticated using(true);
create policy links_read on public.recipe_ingredients for select to authenticated
 using(exists(select 1 from public.recipes r where r.id=recipe_id
   and (r.owner_id is null or r.owner_id=(select auth.uid()))));
create policy own_plans on public.meal_plans for select to authenticated
 using (owner_id=(select auth.uid()));
create policy own_days on public.meal_plan_entries for select to authenticated
 using (plan_id in (select id from public.meal_plans where owner_id=(select auth.uid())));
create policy own_items on public.shopping_list_items for select to authenticated
 using (plan_id in (select id from public.meal_plans where owner_id=(select auth.uid())));

create function public.save_week(payload jsonb, expected integer, write_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  p public.meal_plans;
  allergies text[] := array(select jsonb_array_elements_text(payload->'avoid'));
  pantry text[] := array(select jsonb_array_elements_text(payload->'home'));
  amount bigint;
begin
  if who is null then raise exception 'Sign in required'; end if;
  if jsonb_array_length(payload->'week') is distinct from 7
    or jsonb_array_length(payload->'schedule') is distinct from 7
    or jsonb_array_length(payload->'extras') > 100 or length(payload::text)>50000
    or (payload ? 'notes' and (jsonb_typeof(payload->'notes') is distinct from 'string' or length(payload->>'notes')>500))
    or exists(select from unnest(pantry) as h where not exists(select from public.ingredients where id=h))
    or exists(select from unnest(allergies) as a where not exists(select from public.ingredients where allergen=a and a<>''))
    then raise exception 'Invalid preferences'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));
  select * into p from public.meal_plans where owner_id=who for update;
  -- Existing lower budgets can retain shopping progress. New or changed
  -- spending limits must use the current range.
  if (payload->>'budget')::int not between 3500 and 10000 and
    (p.id is null or (payload->>'budget')::int is distinct from p.budget_cents)
    then raise exception 'Choose a weekly budget between €35 and €100'; end if;
  if p.last_write is distinct from write_id then
    if coalesce(p.revision,0) is distinct from expected or
       p.id is distinct from (payload->>'id')::uuid then raise exception 'Stale plan'; end if;
    insert into public.meal_plans(owner_id,week_start,budget_cents,diet,avoid,home,ai_notes,last_write)
    values(who,(payload->>'start')::date,(payload->>'budget')::int,(payload->>'diet')::int,allergies,pantry,coalesce(payload->>'notes',''),write_id)
    on conflict(owner_id) do update set week_start=excluded.week_start,
      budget_cents=excluded.budget_cents,diet=excluded.diet,avoid=excluded.avoid,home=excluded.home,ai_notes=excluded.ai_notes,
      last_write=excluded.last_write,revision=meal_plans.revision+1,updated_at=now()
    returning * into p;

    delete from public.meal_plan_entries where plan_id=p.id;
    insert into public.meal_plan_entries(plan_id,day_index,status,recipe_id)
      select p.id,d,payload->'schedule'->>d,(payload->'week'->>d)::int from generate_series(0,6) d;
    if exists (
      select from public.meal_plan_entries e join public.recipes r on e.recipe_id=r.id
      where e.plan_id=p.id and ((r.owner_id is not null and r.owner_id<>who)
        or r.diet<p.diet or (e.status='quick' and r.minutes>20) or exists (
        select from public.recipe_ingredients ri join public.ingredients i on i.id=ri.ingredient_id
        where ri.recipe_id=r.id and i.allergen=any(allergies)))
    ) then raise exception 'Recipe conflicts with preferences'; end if;

    -- Pool every recipe first, then include manual quantities and round once per product.
    delete from public.shopping_list_items where plan_id=p.id;
    with needs as (
      select ri.ingredient_id as k,sum(ri.quantity)::int as qty
      from public.meal_plan_entries e join public.recipe_ingredients ri on ri.recipe_id=e.recipe_id
      where e.plan_id=p.id group by ri.ingredient_id
    ), extra as (
      select * from jsonb_to_recordset(payload->'extras') as x(k text,name text,q int,price integer)
    ), combined as (
      select coalesce(n.k,x.k) k, coalesce(n.qty,0)+coalesce(x.q,0) qty,
        coalesce(x.q,0) added,x.name,x.price
      from needs n full join extra x using(k)
    ), lines as (
      select c.*,i.id,i.name product,i.unit,i.pack_size,i.price_cents,
      case when c.k=any(pantry) then 'home'
           when payload->'removed' ? c.k then 'removed' else 'buy' end state
      from combined c left join public.ingredients i on c.k=i.id
    )
    insert into public.shopping_list_items(plan_id,item_key,ingredient_id,name,required_qty,extra_qty,
      unit,pack_size,price_cents,status,checked)
    select p.id,k,id,coalesce(product,name),qty,added,coalesce(unit,'items'),
      coalesce(pack_size,1),coalesce(price_cents,price),state,
      state='buy' and coalesce(payload->'checked' ? k,false) from lines;
  end if;
  select coalesce(sum(packs::bigint*price_cents),0) into amount from public.shopping_list_items where plan_id=p.id;
  if amount is distinct from (payload->>'total')::bigint then raise exception 'Prices changed'; end if;
  return jsonb_build_object('id',p.id,'revision',p.revision,'total',amount);
end $$;

create function public.delete_week(plan uuid, expected integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  delete from public.meal_plans where id=plan and owner_id=auth.uid() and revision=expected;
  if not found and exists(select from public.meal_plans where owner_id=auth.uid()) then
    raise exception 'Stale plan';
  end if;
end $$;
revoke all on function public.save_week(jsonb,integer,uuid),public.delete_week(uuid,integer) from public,anon,authenticated;
grant execute on function public.save_week(jsonb,integer,uuid),public.delete_week(uuid,integer) to authenticated;
notify pgrst,'reload schema';
