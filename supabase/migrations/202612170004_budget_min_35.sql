begin;
-- Validate new and changed budgets without rewriting any existing saved plans.
-- Unchanged older limits may still save shopping progress.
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


notify pgrst,'reload schema';
commit;
