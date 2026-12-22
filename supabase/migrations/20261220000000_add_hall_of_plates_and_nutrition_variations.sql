-- Migration: Add public.hall_of_plates, Tier x Variation nutrition support on
-- public.this_week_menu, canonical plate linking, and hall-of-plates-images storage.
-- Date: 2026-12-20
--
-- Notes:
-- 1. Existing public.this_week_menu rows, columns, and constraints are preserved.
-- 2. Existing nutrition_by_tier values are copied verbatim into each tier's
--    "original" variation without coercion or scaling; missing, non-numeric, or
--    negative values are rejected by validation rather than replaced with zero.
--    no_veg, no_carbs, no_egg, and carb_swap remain JSON null until verified
--    laboratory values are entered by an admin.
-- 3. Database rollback (SQL) and Supabase Storage recovery (Storage API) are
--    intentionally separate. Never delete storage.objects rows directly via SQL,
--    and never delete the hall-of-plates-images bucket if files may still be in use.

-- ============================================================================
-- 1. Nutrition Validation & Legacy Conversion Helpers
-- ============================================================================

create or replace function public.is_valid_nutrition_snapshot(snapshot jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  nutrient_key text;
  nutrient_val jsonb;
  required_keys constant text[] := array[
    'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sodium', 'potassium'
  ];
begin
  if snapshot is null or jsonb_typeof(snapshot) <> 'object' then
    return false;
  end if;

  if not (snapshot ?& required_keys) then
    return false;
  end if;

  if (select count(*) from jsonb_object_keys(snapshot)) <> array_length(required_keys, 1) then
    return false;
  end if;

  foreach nutrient_key in array required_keys loop
    nutrient_val := snapshot -> nutrient_key;
    if nutrient_val is null or jsonb_typeof(nutrient_val) <> 'number' then
      return false;
    end if;
    if (snapshot ->> nutrient_key)::numeric < 0 then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

comment on function public.is_valid_nutrition_snapshot(jsonb) is
  'Validates a single nutrition snapshot object with all 7 non-negative numeric parameters (kcal, protein, carbs, fat, fiber, sodium, potassium).';

create or replace function public.is_valid_nutrition_variations(data jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  tier_key text;
  tier_obj jsonb;
  variation_key text;
  variation_val jsonb;
  required_tiers constant text[] := array['25', '40', '60', '80', '100'];
  all_variations constant text[] := array['original', 'no_veg', 'no_carbs', 'no_egg', 'carb_swap'];
  optional_variations constant text[] := array['no_veg', 'no_carbs', 'no_egg', 'carb_swap'];
begin
  if data is null or jsonb_typeof(data) <> 'object' then
    return false;
  end if;

  if not (data ?& required_tiers) then
    return false;
  end if;

  if (select count(*) from jsonb_object_keys(data)) <> array_length(required_tiers, 1) then
    return false;
  end if;

  foreach tier_key in array required_tiers loop
    tier_obj := data -> tier_key;
    if tier_obj is null or jsonb_typeof(tier_obj) <> 'object' then
      return false;
    end if;

    if not (tier_obj ?& all_variations) then
      return false;
    end if;

    if (select count(*) from jsonb_object_keys(tier_obj)) <> array_length(all_variations, 1) then
      return false;
    end if;

    -- "original" is mandatory for every protein tier and must contain all 7 valid numeric values.
    if not public.is_valid_nutrition_snapshot(tier_obj -> 'original') then
      return false;
    end if;

    -- The other 4 variations may remain JSON null; if entered, all 7 values must be complete and valid.
    foreach variation_key in array optional_variations loop
      variation_val := tier_obj -> variation_key;
      if variation_val is null then
        return false;
      end if;
      if jsonb_typeof(variation_val) <> 'null'
         and not public.is_valid_nutrition_snapshot(variation_val) then
        return false;
      end if;
    end loop;
  end loop;

  return true;
end;
$$;

comment on function public.is_valid_nutrition_variations(jsonb) is
  'Validates Tier x Variation nutrition JSONB: tiers 25/40/60/80/100, mandatory valid "original", and optional JSON-null or fully valid no_veg/no_carbs/no_egg/carb_swap.';

create or replace function public.build_variations_from_legacy_tiers(tiers jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_object_agg(
    tier_key,
    jsonb_build_object(
      'original', jsonb_build_object(
        'kcal',      tiers -> tier_key -> 'kcal',
        'protein',   tiers -> tier_key -> 'protein',
        'carbs',     tiers -> tier_key -> 'carbs',
        'fat',       tiers -> tier_key -> 'fat',
        'fiber',     tiers -> tier_key -> 'fiber',
        'sodium',    tiers -> tier_key -> 'sodium',
        'potassium', tiers -> tier_key -> 'potassium'
      ),
      'no_veg',    'null'::jsonb,
      'no_carbs',  'null'::jsonb,
      'no_egg',    'null'::jsonb,
      'carb_swap', 'null'::jsonb
    )
  )
  from unnest(array['25', '40', '60', '80', '100']) as t(tier_key);
$$;

comment on function public.build_variations_from_legacy_tiers(jsonb) is
  'Wraps legacy nutrition_by_tier snapshots verbatim into each tier''s "original" key with null for the four optional variations (no coercion, estimation, or scaling).';

create or replace function public.extract_legacy_tiers_from_variations(variations jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_object_agg(
    tier_key,
    variations -> tier_key -> 'original'
  )
  from unnest(array['25', '40', '60', '80', '100']) as t(tier_key);
$$;

comment on function public.extract_legacy_tiers_from_variations(jsonb) is
  'Extracts each tier''s "original" nutrition snapshot into legacy nutrition_by_tier format.';

-- ============================================================================
-- 2. New Table: public.hall_of_plates
-- ============================================================================

create table if not exists public.hall_of_plates (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  name text not null check (length(trim(name)) > 0),
  desc_id text not null default '',
  desc_en text not null default '',
  badge_label text not null default '',
  photo_url text not null default '',
  photo_path text,
  display_order integer not null default 0 check (display_order >= 0),
  nutrition_variations jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hall_of_plates_nutrition_variations_check
    check (public.is_valid_nutrition_variations(nutrition_variations))
);

create index if not exists hall_of_plates_display_order_idx
  on public.hall_of_plates (display_order, created_at);

comment on table public.hall_of_plates is
  'Curated Clean Plate Lab menu collection ("The Hall of Plates") and canonical nutrition source for linked weekly menus.';

comment on column public.hall_of_plates.photo_path is
  'Storage object path inside hall-of-plates-images when uploaded via Supabase Storage; NULL for legacy local /images/*.webp paths.';

create or replace function public.set_hall_of_plates_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_hall_of_plates_updated_at on public.hall_of_plates;
create trigger trg_hall_of_plates_updated_at
  before update on public.hall_of_plates
  for each row
  execute function public.set_hall_of_plates_updated_at();

-- RLS Policies on public.hall_of_plates (matching public.this_week_menu security model)
alter table public.hall_of_plates enable row level security;

revoke all on table public.hall_of_plates from anon, authenticated;
grant select on table public.hall_of_plates to anon, authenticated;
grant insert, update, delete on table public.hall_of_plates to authenticated;

drop policy if exists "Public reads hall of plates" on public.hall_of_plates;
create policy "Public reads hall of plates"
  on public.hall_of_plates
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins insert hall of plates" on public.hall_of_plates;
create policy "Admins insert hall of plates"
  on public.hall_of_plates
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.admin_users as admin_user
      where admin_user.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins update hall of plates" on public.hall_of_plates;
create policy "Admins update hall of plates"
  on public.hall_of_plates
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users as admin_user
      where admin_user.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.admin_users as admin_user
      where admin_user.user_id = (select auth.uid())
    )
  );

drop policy if exists "Admins delete hall of plates" on public.hall_of_plates;
create policy "Admins delete hall of plates"
  on public.hall_of_plates
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.admin_users as admin_user
      where admin_user.user_id = (select auth.uid())
    )
  );

-- ============================================================================
-- 3. Extend public.this_week_menu (Non-Destructive, Single Source of Truth)
-- ============================================================================

alter table public.this_week_menu
  add column if not exists plate_id uuid references public.hall_of_plates(id) on delete set null;

alter table public.this_week_menu
  add column if not exists nutrition_variations jsonb;

create index if not exists this_week_menu_plate_id_idx
  on public.this_week_menu (plate_id)
  where plate_id is not null;

comment on column public.this_week_menu.plate_id is
  'Optional canonical link to public.hall_of_plates. When set and nutrition_variations is NULL, nutrition is read live from the linked plate.';

comment on column public.this_week_menu.nutrition_variations is
  'Tier x Variation nutrition for unlinked weekly menus or explicit weekly-only overrides. NULL when linked to hall_of_plates using canonical nutrition.';

-- Backfill existing unlinked rows verbatim from nutrition_by_tier into "original" (zero estimates/scaling).
update public.this_week_menu
set nutrition_variations = public.build_variations_from_legacy_tiers(nutrition_by_tier)
where plate_id is null
  and nutrition_variations is null;

alter table public.this_week_menu
  drop constraint if exists this_week_menu_nutrition_source_check;

alter table public.this_week_menu
  add constraint this_week_menu_nutrition_source_check
  check (
    (plate_id is not null and nutrition_variations is null)
    or (
      nutrition_variations is not null
      and public.is_valid_nutrition_variations(nutrition_variations)
    )
  );

-- ============================================================================
-- 4. Canonical Deletion Safeguard & Legacy Frontend Transition Trigger
-- ============================================================================

-- If a linked Hall of Plates dish is deleted, preserve its nutrition snapshot on
-- any scheduled weekly menu slot that relied on it before detaching plate_id,
-- and keep legacy nutrition_by_tier / top-level 40g columns aligned.
create or replace function public.snapshot_plate_nutrition_before_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  fallback_tiers jsonb;
  fallback_40 jsonb;
begin
  fallback_tiers := public.extract_legacy_tiers_from_variations(old.nutrition_variations);
  fallback_40 := old.nutrition_variations -> '40' -> 'original';

  update public.this_week_menu
  set
    nutrition_variations = coalesce(nutrition_variations, old.nutrition_variations),
    nutrition_by_tier = case
      when nutrition_variations is null then fallback_tiers
      else nutrition_by_tier
    end,
    protein = case
      when nutrition_variations is null then (fallback_40 ->> 'protein')::numeric
      else protein
    end,
    carbs = case
      when nutrition_variations is null then (fallback_40 ->> 'carbs')::numeric
      else carbs
    end,
    fat = case
      when nutrition_variations is null then (fallback_40 ->> 'fat')::numeric
      else fat
    end,
    fiber = case
      when nutrition_variations is null then (fallback_40 ->> 'fiber')::numeric
      else fiber
    end,
    sodium = case
      when nutrition_variations is null then (fallback_40 ->> 'sodium')::numeric
      else sodium
    end,
    potassium = case
      when nutrition_variations is null then (fallback_40 ->> 'potassium')::numeric
      else potassium
    end,
    kcal = case
      when nutrition_variations is null then (fallback_40 ->> 'kcal')::numeric
      else kcal
    end,
    plate_id = null,
    updated_at = now()
  where plate_id = old.id;

  return old;
end;
$$;

drop trigger if exists trg_snapshot_plate_nutrition_before_delete on public.hall_of_plates;
create trigger trg_snapshot_plate_nutrition_before_delete
  before delete on public.hall_of_plates
  for each row
  execute function public.snapshot_plate_nutrition_before_delete();

-- Transition guard so the currently deployed frontend (which writes nutrition_by_tier
-- without sending plate_id or nutrition_variations) continues working safely until
-- the new frontend is deployed. Preserves existing values verbatim without coercion
-- and never fabricates values for the 4 optional variations.
create or replace function public.sync_legacy_weekly_menu_nutrition()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  tier_key text;
  updated_variations jsonb;
  updated_original jsonb;
begin
  -- Linked canonical mode: plate_id is set and nutrition_variations is intentionally NULL.
  if new.plate_id is not null and new.nutrition_variations is null then
    return new;
  end if;

  -- Legacy INSERT from pre-deployment frontend.
  if tg_op = 'INSERT' and new.plate_id is null and new.nutrition_variations is null then
    new.nutrition_variations := public.build_variations_from_legacy_tiers(new.nutrition_by_tier);
    return new;
  end if;

  -- Legacy UPDATE on an unlinked row where only nutrition_by_tier was sent.
  if tg_op = 'UPDATE'
     and new.plate_id is null
     and new.nutrition_variations is not distinct from old.nutrition_variations
     and new.nutrition_by_tier is distinct from old.nutrition_by_tier then
    updated_variations := coalesce(
      new.nutrition_variations,
      public.build_variations_from_legacy_tiers(new.nutrition_by_tier)
    );
    foreach tier_key in array array['25', '40', '60', '80', '100'] loop
      updated_original := jsonb_build_object(
        'kcal',      new.nutrition_by_tier -> tier_key -> 'kcal',
        'protein',   new.nutrition_by_tier -> tier_key -> 'protein',
        'carbs',     new.nutrition_by_tier -> tier_key -> 'carbs',
        'fat',       new.nutrition_by_tier -> tier_key -> 'fat',
        'fiber',     new.nutrition_by_tier -> tier_key -> 'fiber',
        'sodium',    new.nutrition_by_tier -> tier_key -> 'sodium',
        'potassium', new.nutrition_by_tier -> tier_key -> 'potassium'
      );
      updated_variations := jsonb_set(updated_variations, array[tier_key, 'original'], updated_original, true);
    end loop;
    new.nutrition_variations := updated_variations;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_legacy_weekly_menu_nutrition on public.this_week_menu;
create trigger trg_sync_legacy_weekly_menu_nutrition
  before insert or update on public.this_week_menu
  for each row
  execute function public.sync_legacy_weekly_menu_nutrition();

-- ============================================================================
-- 5. Idempotent Seed of Existing 15 Dishes into public.hall_of_plates
--    (Preserves exact 5-tier "original" values from src/data/meals.js;
--     optional variations are initialized to JSON null.)
-- ============================================================================

insert into public.hall_of_plates (
  slug,
  name,
  desc_id,
  desc_en,
  badge_label,
  photo_url,
  photo_path,
  display_order,
  nutrition_variations
)
values
  (
    'oyakodon',
    'Oyakodon',
    'Rice bowl khas Jepang dengan ayam empuk dan telur yang dimasak dalam kuah dashi soy yang gurih manis.',
    'Classic Japanese rice bowl with tender chicken and egg simmered in a sweet soy dashi broth.',
    '',
    '/images/oyakodon.webp',
    null,
    1,
    '{
      "25":  {"original":{"kcal":323.09,"protein":26.26,"carbs":36.13,"fat":7.36,"fiber":0.02,"sodium":243.69,"potassium":38.25},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":454.63,"protein":40.49,"carbs":50.85,"fat":8.64,"fiber":0.03,"sodium":378.33,"potassium":70.13},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":649.24,"protein":60.64,"carbs":63.19,"fat":15.39,"fiber":0.04,"sodium":579.93,"potassium":102},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":819.74,"protein":81.12,"carbs":79.83,"fat":17.24,"fiber":0.06,"sodium":779.79,"potassium":146.63},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":961.47,"protein":100.47,"carbs":90.89,"fat":18.99,"fiber":0.07,"sodium":974.4,"potassium":188.06},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'taichan',
    'Taichan',
    'Sate bakar gaya Indonesia dengan cocolan jeruk nipis dan cabai rawit yang segar, disajikan dengan nasi.',
    'Indonesian-style grilled skewers with a zesty lime and bird''s-eye chilli dip, served with rice.',
    '',
    '/images/taichan.webp',
    null,
    2,
    '{
      "25":  {"original":{"kcal":321.92,"protein":25.22,"carbs":33.52,"fat":8.8,"fiber":0.04,"sodium":200.34,"potassium":51.5},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":486.15,"protein":40.46,"carbs":50.6,"fat":12.55,"fiber":0.08,"sodium":367.61,"potassium":80.18},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":683.43,"protein":60.07,"carbs":61.38,"fat":20.56,"fiber":0.12,"sodium":534.2,"potassium":122.12},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":893.26,"protein":80.67,"carbs":81.22,"fat":25.86,"fiber":0.17,"sodium":768.24,"potassium":160.37},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1077.28,"protein":100.73,"carbs":95.47,"fat":31.1,"fiber":0.22,"sodium":1002.28,"potassium":198.62},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-bawang-putih',
    'Ayam Bawang Putih',
    'Ayam bawang putih keemasan dengan saus gurih yang harum, nasi putih, dan sayuran musiman segar.',
    'Golden garlic chicken with a fragrant savory sauce, steamed rice, and fresh seasonal vegetables.',
    '',
    '/images/ayam_bawang_putih.webp',
    null,
    3,
    '{
      "25":  {"original":{"kcal":362.34,"protein":26.17,"carbs":36.79,"fat":11.7,"fiber":0.05,"sodium":258.87,"potassium":51.5},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":535.31,"protein":40.66,"carbs":53.45,"fat":16.82,"fiber":0.07,"sodium":442.58,"potassium":83.37},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":755.57,"protein":60.07,"carbs":66.63,"fat":26.69,"fiber":0.12,"sodium":641.16,"potassium":122.12},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":996.31,"protein":80.67,"carbs":88.72,"fat":34.61,"fiber":0.17,"sodium":921.04,"potassium":160.37},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1206.52,"protein":101.13,"carbs":103.41,"fat":42.27,"fiber":0.21,"sodium":1198.05,"potassium":204.99},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-kemangi',
    'Ayam Kemangi',
    'Ayam aromatik yang ditumis dengan daun kemangi segar, bawang putih, dan saus gurih yang ringan.',
    'Aromatic chicken stir-fried with fresh holy basil leaves, garlic, and a light savory sauce.',
    '',
    '/images/ayam_kemangi.webp',
    null,
    4,
    '{
      "25":  {"original":{"kcal":341.65,"protein":25.22,"carbs":36.55,"fat":10.1,"fiber":0.04,"sodium":282.84,"potassium":51.5},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":515.74,"protein":40.86,"carbs":54.46,"fat":14.52,"fiber":0.07,"sodium":522.1,"potassium":86.56},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":730.52,"protein":60.26,"carbs":68.26,"fat":23.69,"fiber":0.11,"sodium":746.45,"potassium":125.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":971.29,"protein":80.27,"carbs":93.86,"fat":31.01,"fiber":0.18,"sodium":1063.75,"potassium":153.99},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1078.55,"protein":94.08,"carbs":98.55,"fat":34.61,"fiber":0.2,"sodium":1288.75,"potassium":192.24},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'honey-soy-glazed-chicken',
    'Honey Soy Glazed Chicken',
    'Ayam juicy dengan glaze madu-soy yang seimbang, disajikan dengan nasi pulen dan pendamping sayuran segar.',
    'Juicy chicken with a balanced honey-soy glaze, served with fluffy rice and a clean vegetable side.',
    '',
    '/images/honey_soy_glazed_chicken.webp',
    null,
    5,
    '{
      "25":  {"original":{"kcal":352.13,"protein":25.38,"carbs":43.88,"fat":7.65,"fiber":0.1,"sodium":251.03,"potassium":74.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":519.63,"protein":40.61,"carbs":65.82,"fat":9.43,"fiber":0.16,"sodium":374.27,"potassium":95.06},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":711.9,"protein":60.22,"carbs":87.96,"fat":12.04,"fiber":0.25,"sodium":595.64,"potassium":145.35},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":953.12,"protein":80.36,"carbs":111.51,"fat":18.97,"fiber":0.32,"sodium":774.17,"potassium":193.66},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1138.79,"protein":100.87,"carbs":131.54,"fat":21.25,"fiber":0.41,"sodium":979.25,"potassium":246.08},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'salt-pepper-chicken',
    'Salt & Pepper Chicken',
    'Ayam renyah dengan bumbu garam-lada racikan kami, nasi, dan sayuran musiman.',
    'Crispy chicken seasoned with a house salt-and-pepper blend, rice, and seasonal vegetables.',
    '',
    '/images/salt_pepper_chicken.webp',
    null,
    6,
    '{
      "25":  {"original":{"kcal":325.99,"protein":25.84,"carbs":30.69,"fat":9.71,"fiber":0.06,"sodium":200.44,"potassium":77.49},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":463.53,"protein":39.98,"carbs":43.27,"fat":12.39,"fiber":0.06,"sodium":273.31,"potassium":96.48},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":632.69,"protein":60.59,"carbs":51.27,"fat":17.5,"fiber":0.09,"sodium":447.51,"potassium":151.73},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":847.24,"protein":80.2,"carbs":64.55,"fat":25.78,"fiber":0.13,"sodium":579.08,"potassium":200.04},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1007.33,"protein":100.16,"carbs":72.38,"fat":30.28,"fiber":0.15,"sodium":739.39,"potassium":253.16},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'thai-basil-chicken',
    'Thai Basil Chicken',
    'Tumis gaya Thailand dengan kemangi, saus tiram, dan sedikit kepedasan dari cabai, disajikan dengan nasi.',
    'Bold Thai-style stir-fry with holy basil, oyster sauce, and a touch of chilli heat, served over rice.',
    '',
    '/images/thai_basil_chicken.webp',
    null,
    7,
    '{
      "25":  {"original":{"kcal":312.33,"protein":25.9,"carbs":32.47,"fat":7.75,"fiber":0.03,"sodium":223.77,"potassium":61.06},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":454.13,"protein":40.87,"carbs":46.97,"fat":9.97,"fiber":0.04,"sodium":392.37,"potassium":99.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":633.19,"protein":59.98,"carbs":55.94,"fat":16.78,"fiber":0.06,"sodium":559.94,"potassium":147.62},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":812.59,"protein":80.73,"carbs":71.81,"fat":19.88,"fiber":0.08,"sodium":798.79,"potassium":201.81},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":991.64,"protein":99.85,"carbs":80.78,"fat":26.69,"fiber":0.1,"sodium":966.36,"potassium":250.12},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'egg-mayo-chicken',
    'Egg Mayo Chicken',
    'Ayam empuk dengan topping mayo telur yang creamy, nasi putih, dan pendamping sayuran segar.',
    'Tender chicken with a creamy egg mayo topping, steamed rice, and a fresh vegetable side.',
    '',
    '/images/egg_mayo_chicken.webp',
    null,
    8,
    '{
      "25":  {"original":{"kcal":432.88,"protein":31.16,"carbs":37.65,"fat":15.91,"fiber":0.09,"sodium":188.48,"potassium":54.68},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":582.9,"protein":41.87,"carbs":54.44,"fat":19.78,"fiber":0.13,"sodium":296.08,"potassium":80.18},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":774.68,"protein":60.71,"carbs":68.7,"fat":25.48,"fiber":0.21,"sodium":491.19,"potassium":138.89},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":994.88,"protein":80.65,"carbs":88.61,"fat":31.26,"fiber":0.29,"sodium":678.73,"potassium":193.01},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1220.14,"protein":101,"carbs":105.43,"fat":38.81,"fiber":0.38,"sodium":897.21,"potassium":245.99},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-sambal-matah',
    'Ayam Sambal Matah',
    'Sambal matah Bali dengan sereh, bawang merah, dan daun jeruk di atas ayam panggang dan nasi.',
    'Balinese-style raw sambal with lemongrass, shallots, and kaffir lime over grilled chicken and rice.',
    '',
    '/images/ayam_sambal_matah.webp',
    null,
    9,
    '{
      "25":  {"original":{"kcal":354.3,"protein":25.55,"carbs":40.37,"fat":9.38,"fiber":0.08,"sodium":235.6,"potassium":48.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":528.79,"protein":40.56,"carbs":60.86,"fat":12.57,"fiber":0.12,"sodium":411.11,"potassium":80.18},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":731.25,"protein":60.55,"carbs":80.23,"fat":17.33,"fiber":0.18,"sodium":662.39,"potassium":121.62},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":978.54,"protein":80.87,"carbs":101.73,"fat":25.91,"fiber":0.25,"sodium":855.23,"potassium":160.37},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1173.91,"protein":100.53,"carbs":118.28,"fat":31.99,"fiber":0.33,"sodium":1129.78,"potassium":192.24},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-cabe-garam',
    'Ayam Cabe Garam',
    'Ayam renyah dibumbui garam dan cabai yang ringan, disajikan dengan nasi dan sayuran.',
    'Crispy chicken tossed in a light salt-and-chilli seasoning, served with rice and vegetables.',
    '',
    '/images/ayam_cabe_garam.webp',
    null,
    10,
    '{
      "25":  {"original":{"kcal":353.86,"protein":25.55,"carbs":38.36,"fat":9.9,"fiber":0.09,"sodium":223.58,"potassium":63.61},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":531.14,"protein":40.32,"carbs":57.92,"fat":13.87,"fiber":0.14,"sodium":388.56,"potassium":103.77},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":750.52,"protein":60.87,"carbs":72.02,"fat":22.03,"fiber":0.23,"sodium":552.74,"potassium":155.91},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":979.93,"protein":80.39,"carbs":94.67,"fat":28.49,"fiber":0.28,"sodium":816.72,"potassium":215.2},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1183.74,"protein":100.13,"carbs":112.04,"fat":34.18,"fiber":0.36,"sodium":1056.49,"potassium":272.57},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'chicken-nanban',
    'Chicken Nanban',
    'Ayam goreng gaya Miyazaki Jepang dengan saus cuka manis dan tartar creamy di atasnya.',
    'Japanese Miyazaki-style fried chicken dipped in sweet vinegar sauce and topped with creamy tartar.',
    '',
    '/images/chicken_nanban.webp',
    null,
    11,
    '{
      "25":  {"original":{"kcal":394.99,"protein":26.38,"carbs":40.67,"fat":12.98,"fiber":0.06,"sodium":200.98,"potassium":48.51},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":566.95,"protein":41.05,"carbs":60.89,"fat":16.13,"fiber":0.11,"sodium":400.79,"potassium":87.11},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":776.75,"protein":60.74,"carbs":81.29,"fat":21.22,"fiber":0.18,"sodium":713.1,"potassium":138.89},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":992.33,"protein":80.67,"carbs":104.58,"fat":25.39,"fiber":0.25,"sodium":983.86,"potassium":193.01},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1204.83,"protein":100.61,"carbs":118.89,"fat":33.16,"fiber":0.32,"sodium":1201.18,"potassium":251.44},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-saus-tiram',
    'Ayam Saus Tiram',
    'Ayam juicy dengan glaze saus tiram yang kaya rasa, nasi, dan pendamping sayuran segar.',
    'Succulent chicken in a rich oyster sauce glaze with rice and a fresh vegetable side.',
    '',
    '/images/ayam_saus_tiram.webp',
    null,
    12,
    '{
      "25":  {"original":{"kcal":346.26,"protein":25.05,"carbs":37.06,"fat":10.07,"fiber":0.04,"sodium":283.65,"potassium":63.61},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":514.34,"protein":41.84,"carbs":51.05,"fat":14.52,"fiber":0.05,"sodium":477.42,"potassium":109.51},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":704.17,"protein":60.49,"carbs":59.98,"fat":22.8,"fiber":0.08,"sodium":664.65,"potassium":159.1},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":905.28,"protein":80.13,"carbs":76.41,"fat":28.74,"fiber":0.1,"sodium":944.49,"potassium":216.47},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1101.43,"protein":101.13,"carbs":88.48,"fat":35.63,"fiber":0.11,"sodium":1263.93,"potassium":281.5},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'chicken-yakitori',
    'Chicken Yakitori',
    'Sate ayam berbumbu tare racikan kami yang dibakar dengan arang, disajikan dengan nasi hangat.',
    'Charcoal-kissed chicken skewers glazed with house tare sauce, served with steamed rice.',
    '',
    '/images/chicken_yakitori.webp',
    null,
    13,
    '{
      "25":  {"original":{"kcal":333.46,"protein":25.82,"carbs":39.21,"fat":7.75,"fiber":0.04,"sodium":213.27,"potassium":61.06},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":493.23,"protein":40.7,"carbs":59.45,"fat":9.97,"fiber":0.06,"sodium":372.87,"potassium":99.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":696.44,"protein":60.91,"carbs":74,"fat":16.96,"fiber":0.09,"sodium":546.25,"potassium":150.81},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":892.27,"protein":80.39,"carbs":97.25,"fat":19.88,"fiber":0.11,"sodium":759.05,"potassium":201.81},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1071.31,"protein":100.49,"carbs":115.66,"fat":22.91,"fiber":0.13,"sodium":985.15,"potassium":255.99},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'creamy-curry-chicken',
    'Creamy Curry Chicken',
    'Ayam kari creamy yang ringan dengan saus berbasis santan yang sedang pedasnya, di atas nasi hangat.',
    'Mild and velvety curry chicken with a lightly spiced coconut-based sauce over steamed rice.',
    '',
    '/images/creamy_curry_chicken.webp',
    null,
    14,
    '{
      "25":  {"original":{"kcal":307.2,"protein":25.35,"carbs":34.65,"fat":6.17,"fiber":0.08,"sodium":198.68,"potassium":57.87},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":451.06,"protein":40.87,"carbs":51.37,"fat":7.1,"fiber":0.14,"sodium":357.09,"potassium":96.12},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":632,"protein":60.44,"carbs":62.24,"fat":12.83,"fiber":0.2,"sodium":516.17,"potassium":144.43},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":798.93,"protein":79.57,"carbs":80.35,"fat":13.96,"fiber":0.27,"sodium":714.18,"potassium":192.24},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":955.43,"protein":100.56,"carbs":93.78,"fat":15.16,"fiber":0.35,"sodium":938.59,"potassium":246.43},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  ),
  (
    'ayam-sambal-embe',
    'Ayam Sambal Embe',
    'Sambal embe Bali — sambal kering bawang merah dan cabai yang harum — di atas ayam panggang dan nasi.',
    'Balinese sambal embe — a fragrant dry shallot and chilli sambal — over grilled chicken and rice.',
    '',
    '/images/ayam_sambal_embe.webp',
    null,
    15,
    '{
      "25":  {"original":{"kcal":361.05,"protein":25.55,"carbs":40.37,"fat":10.13,"fiber":0.08,"sodium":235.6,"potassium":48.31},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "40":  {"original":{"kcal":542.29,"protein":40.56,"carbs":60.86,"fat":14.07,"fiber":0.12,"sodium":411.11,"potassium":80.18},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "60":  {"original":{"kcal":753.53,"protein":60.55,"carbs":80.23,"fat":19.81,"fiber":0.18,"sodium":662.39,"potassium":121.62},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "80":  {"original":{"kcal":991.93,"protein":80.17,"carbs":100,"fat":28.19,"fiber":0.24,"sodium":836.47,"potassium":163.56},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null},
      "100": {"original":{"kcal":1187.63,"protein":100.11,"carbs":122.67,"fat":31.55,"fiber":0.32,"sodium":1113.28,"potassium":192.24},"no_veg":null,"no_carbs":null,"no_egg":null,"carb_swap":null}
    }'::jsonb
  )
on conflict (slug) do nothing;

-- ============================================================================
-- 6. Supabase Storage Bucket & Admin-Only Object Policies
--    Public visitors load images directly via public bucket URLs.
--    Mutations and object listing are restricted to registered public.admin_users.
--
--    Recovery Note (Separate from PostgreSQL Rollback):
--    PostgreSQL transaction rollback does NOT roll back external object files
--    uploaded via the Supabase Storage API. If reverting post-deploy:
--      a) Handle SQL rollback separately (drop policies below, then DB objects).
--      b) Never DELETE rows directly from storage.objects in SQL.
--      c) Never empty or delete the hall-of-plates-images bucket while any
--         uploaded objects may still be referenced or in use; verify zero active
--         references first, then use the Supabase Storage API to clean up.
-- ============================================================================

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'hall-of-plates-images',
  'hall-of-plates-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Registered admins can view hall of plates images" on storage.objects;
create policy "Registered admins can view hall of plates images"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'hall-of-plates-images'
    and exists (
      select 1
      from public.admin_users
      where admin_users.user_id = (select auth.uid())
    )
  );

drop policy if exists "Registered admins can upload hall of plates images" on storage.objects;
create policy "Registered admins can upload hall of plates images"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'hall-of-plates-images'
    and exists (
      select 1
      from public.admin_users
      where admin_users.user_id = (select auth.uid())
    )
  );

drop policy if exists "Registered admins can update hall of plates images" on storage.objects;
create policy "Registered admins can update hall of plates images"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'hall-of-plates-images'
    and exists (
      select 1
      from public.admin_users
      where admin_users.user_id = (select auth.uid())
    )
  )
  with check (
    bucket_id = 'hall-of-plates-images'
    and exists (
      select 1
      from public.admin_users
      where admin_users.user_id = (select auth.uid())
    )
  );

drop policy if exists "Registered admins can delete hall of plates images" on storage.objects;
create policy "Registered admins can delete hall of plates images"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'hall-of-plates-images'
    and exists (
      select 1
      from public.admin_users
      where admin_users.user_id = (select auth.uid())
    )
  );
