begin;
alter table public.recipes add column if not exists owner_id uuid references auth.users(id) on delete cascade;
alter table public.recipes drop constraint if exists recipes_name_key;
create unique index if not exists recipes_catalogue_name on public.recipes(name) where owner_id is null;
alter table public.ingredients add column if not exists diet smallint not null default 2 check(diet between 0 and 2);
update public.ingredients set diet=case
  when id in ('salmon','tuna') then 0 when id in ('eggs','cheese') then 1 else 2 end
  where id in ('salmon','tuna','eggs','cheese');

drop policy if exists recipes_read on public.recipes;
create policy recipes_read on public.recipes for select to authenticated
  using(owner_id is null or owner_id=(select auth.uid()));
drop policy if exists links_read on public.recipe_ingredients;
create policy links_read on public.recipe_ingredients for select to authenticated
  using(exists(select 1 from public.recipes r where r.id=recipe_id
    and (r.owner_id is null or r.owner_id=(select auth.uid()))));

create sequence if not exists public.ai_recipe_id start with 20;

create or replace function public.create_ai_recipes(dishes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  dish jsonb;
  recipe_id integer;
  derived_diet smallint;
  result jsonb := '[]'::jsonb;
begin
  if who is null then raise exception 'Sign in required'; end if;
  if jsonb_typeof(dishes) is distinct from 'array' or jsonb_array_length(dishes) not between 1 and 7
    or length(dishes::text)>50000 then raise exception 'Invalid AI recipes'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));
  if (select count(*) from public.recipes where owner_id=who)+jsonb_array_length(dishes)>200
    then raise exception 'AI recipe library is full'; end if;
  for dish in select value from jsonb_array_elements(dishes) loop
    if jsonb_typeof(dish->'name') is distinct from 'string' or length(trim(dish->>'name')) not between 3 and 100
      or (dish->>'minutes')::int not between 5 and 120
      or jsonb_typeof(dish->'instructions') is distinct from 'array'
      or jsonb_array_length(dish->'instructions') not between 2 and 12
      or exists(select from jsonb_array_elements(dish->'instructions') s
        where jsonb_typeof(s) <> 'string' or length(trim(s#>>'{}')) not between 1 and 600)
      or jsonb_typeof(dish->'ingredients') is distinct from 'array'
      or jsonb_array_length(dish->'ingredients') not between 2 and 12
      then raise exception 'Invalid AI recipe'; end if;
    if exists(select from jsonb_to_recordset(dish->'ingredients') as x(id text,quantity integer)
      left join public.ingredients i on i.id=x.id
      where i.id is null or x.quantity is null or x.quantity not between 1 and
        case when i.unit='eggs' then 4 when i.id='salt' then 10 when i.id in ('oil','curry') then 40 else 1000 end)
      or (select count(distinct x->>'id') from jsonb_array_elements(dish->'ingredients') x)
        <>jsonb_array_length(dish->'ingredients')
      then raise exception 'Unknown ingredient or invalid quantity'; end if;
    select min(i.diet) into derived_diet
      from jsonb_to_recordset(dish->'ingredients') as x(id text) join public.ingredients i on i.id=x.id;
    recipe_id := nextval('public.ai_recipe_id');
    insert into public.recipes(id,name,minutes,diet,instructions,owner_id)
      values(recipe_id,trim(dish->>'name'),(dish->>'minutes')::int,derived_diet,dish->'instructions',who);
    insert into public.recipe_ingredients(recipe_id,ingredient_id,quantity)
      select recipe_id,x.id,x.quantity from jsonb_to_recordset(dish->'ingredients') as x(id text,quantity integer);
    result := result || jsonb_build_array(jsonb_build_object('id',recipe_id,'day',(dish->>'day')::int));
  end loop;
  return result;
end $$;
revoke all on function public.create_ai_recipes(jsonb) from public,anon,authenticated;
grant execute on function public.create_ai_recipes(jsonb) to authenticated;
create or replace function public.save_week(payload jsonb, expected integer, write_id uuid)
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
    or exists(select from unnest(pantry) as h where not exists(select from public.ingredients where id=h))
    or exists(select from unnest(allergies) as a where not exists(select from public.ingredients where allergen=a and a<>''))
    then raise exception 'Invalid preferences'; end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text,0));
  select * into p from public.meal_plans where owner_id=who for update;
  if p.last_write is distinct from write_id then
    if coalesce(p.revision,0) is distinct from expected or
       p.id is distinct from (payload->>'id')::uuid then raise exception 'Stale plan'; end if;
    insert into public.meal_plans(owner_id,week_start,budget_cents,diet,avoid,home,last_write)
    values(who,(payload->>'start')::date,(payload->>'budget')::int,(payload->>'diet')::int,allergies,pantry,write_id)
    on conflict(owner_id) do update set week_start=excluded.week_start,
      budget_cents=excluded.budget_cents,diet=excluded.diet,avoid=excluded.avoid,home=excluded.home,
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


notify pgrst,'reload schema';
commit;
