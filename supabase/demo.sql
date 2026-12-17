-- Read-only presentation queries. Use a dedicated demo database.
-- The latest plan in this database may belong to another session.
select r.name as recipe, i.name as ingredient, ri.quantity, i.unit, i.pack_size, i.price_cents
from public.recipes r
join public.recipe_ingredients ri on ri.recipe_id = r.id
join public.ingredients i on i.id = ri.ingredient_id
where r.name in ('Tomato pasta', 'Tuna pasta')
order by r.name, i.name;

with recent as (
  select * from public.meal_plans order by updated_at desc limit 1
)
select p.revision, p.week_start + e.day_index as date, e.status, r.name, r.minutes
from recent p join public.meal_plan_entries e on e.plan_id = p.id
left join public.recipes r on r.id = e.recipe_id
order by e.day_index;

with recent as (
  select * from public.meal_plans order by updated_at desc limit 1
)
select s.name, s.required_qty, s.unit, s.status, s.packs, s.checked,
       round(s.price_cents * s.packs / 100.0, 2) as line_eur
from recent p join public.shopping_list_items s on s.plan_id = p.id
order by s.status, s.name;

with recent as (
  select * from public.meal_plans order by updated_at desc limit 1
)
select round(p.budget_cents / 100.0, 2) as budget_eur,
       round(coalesce(sum(s.packs * s.price_cents),0) / 100.0, 2) as groceries_eur,
       round((p.budget_cents - coalesce(sum(s.packs * s.price_cents),0)) / 100.0, 2) as left_eur
from recent p left join public.shopping_list_items s on s.plan_id = p.id
group by p.budget_cents;
