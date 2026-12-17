# Plateful presentation guide

This five-minute walkthrough uses the original seed prices. Rehearse in a dedicated local database with the server running. Use a fresh browser profile for the initial plan. If you have an existing plan, open a private window to keep that plan intact.

## 1. Start with two dinners

Set **€35/week**, leave the diet unrestricted and select **Peanuts** under Allergies. Keep olive oil and salt marked at home. In the scheduling step, use the following week.

| Monday | Tuesday | Wednesday | Thursday | Friday | Saturday | Sunday |
| --- | --- | --- | --- | --- | --- | --- |
| Cook at home | Leave unplanned | Quick meal | Leave unplanned | Eating out | Leave unplanned | Leave unplanned |

For the reproducible catalogue prices in this walkthrough, open **Plan without AI** and click **Generate from saved recipes**. The first dinner is Lentils & rice. The second is Tomato pasta. The €35 limit leaves **€29.81** after **€5.19** in estimated groceries. Friday and open days add no grocery charges. The primary **Generate my week with AI** action instead creates a complete AI week from these selections; its recipes and total can vary.

## 2. Show Search

1. Click **Swap** on Wednesday. On a phone the alternatives expand below the day. On desktop the week stays alongside them.
2. Enter `PaStA`. Four matches appear. Tomato pasta is marked as current. Peanut noodles is excluded by the saved allergy.
3. Open **Filters** and combine **Vegan**, **Not already planned** and **Within remaining budget**. Lentil pasta is the remaining match. Add **Under 20 minutes**. There are no matches because it takes exactly 20 minutes.
4. Click **Clear filters**. Search `peanut` to show that clearing search filters preserves the allergy. Then search `canned tuna` to find Tuna pasta by ingredient. Its 15 minutes fit the quick evening.
5. Select **Tuna pasta**. The weekly grocery estimate increases by **€2.35**, from **€5.19** to **€7.54**. The budget remainder becomes **€27.46**. The change comes from one can of tuna. The smaller tomato quantity still needs the same pack.
6. Wait for **Saved**. Open the shopping list, check **Canned tuna**, wait for **Saved** again and reload. The check remains.

## 3. Prove the database connection

Run the following command in another terminal from the project directory. It only reads data. The queries intentionally inspect the newest plan, so use a dedicated demo database with no other users. For hosted Supabase, paste `supabase/demo.sql` into SQL Editor instead.

```sh
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 < supabase/demo.sql
```

PowerShell users can run this equivalent command.

```powershell
Get-Content -Raw supabase/demo.sql | docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1
```

Point out the following four results.

1. The recipes and ingredients join through `recipe_ingredients`. Tomato pasta uses 200 g of tomatoes. Tuna pasta uses 130 g, plus 120 g of canned tuna.
2. The current plan contains seven day rows. Wednesday is `quick` with a real recipe reference. Friday is `out` with a null recipe reference.
3. Canned tuna has a required quantity of 120, one pack and a true check mark. Olive oil and salt have zero packs to buy.
4. The database calculation shows €35.00, €7.54 and €27.46, matching the interface.

Open the same address in a second tab of the same browser profile. Change Wednesday to **Eating out** in the first tab. Wait for **Saved** and focus the second tab to see the revised week. Return to the first tab and click **Undo**. A separate browser profile receives a distinct anonymous identity and starts with an empty planner.

## 4. Show everyday adjustments

- Click **Add** for Tuesday, search `Tuna pasta` and click it once. Nothing changes until **Repeat meal** is confirmed. Confirm, then use **Undo**.
- Open Wednesday's picker and choose Monday under **Exchange dinner with**. The two dinners and their types move together. The grocery total stays the same.
- Use **Export & Share** on the planner, then separately on the shopping list. The week file includes skipped days. The list file shows checked items, quantities, estimated costs and pantry items.
- For a disposable demo only, click **Delete plan** and confirm. Reload to show that the setup screen returns. The catalogue remains available. In a dedicated single-plan database the last three demonstration queries now return no plan rows.

## If something goes wrong

If saving fails, keep the tab open. Restore connectivity, click **Retry** and wait for **Saved**. If an anonymous profile is lost, the previous plan cannot be recovered through a new anonymous session. Use the same profile and address throughout the demo.
