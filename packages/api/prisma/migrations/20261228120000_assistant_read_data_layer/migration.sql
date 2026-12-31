-- Généré par scripts/generate-assistant-views.ts : ne pas modifier à la main.
CREATE SCHEMA IF NOT EXISTS "assistant_read";
REVOKE ALL ON SCHEMA "assistant_read" FROM PUBLIC;

DO $$
DECLARE existing record;
BEGIN
  FOR existing IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'assistant_read' AND c.relkind = 'v'
  LOOP
    EXECUTE format('DROP VIEW "assistant_read".%I', existing.relname);
  END LOOP;
END
$$;

CREATE VIEW "assistant_read"."accounting_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."account_number"::text AS "account_number",
  t."account_name"::text AS "account_name",
  t."account_class" AS "account_class",
  t."account_type"::text AS "account_type",
  t."is_auxiliary" AS "is_auxiliary",
  t."is_active" AS "is_active"
FROM public."chart_of_accounts" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."scope" = 'OPERATIONS';

CREATE VIEW "assistant_read"."accounting_journals" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."code"::text AS "code",
  t."label"::text AS "label",
  t."journal_type"::text AS "journal_type",
  t."fiscal_year" AS "fiscal_year"
FROM public."accounting_journals" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."scope" = 'OPERATIONS';

CREATE VIEW "assistant_read"."activities" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  j1."legal_name"::text AS "contact_company",
  t."deal_id"::text AS "deal_id",
  t."activity_type"::text AS "activity_type",
  t."direction"::text AS "direction",
  t."subject"::text AS "subject",
  t."content"::text AS "content",
  t."outcome"::text AS "outcome",
  t."occurred_at" AS "occurred_at",
  t."next_action_at" AS "next_action_at",
  t."next_action_type"::text AS "next_action_type",
  t."created_by_user_id"::text AS "author_user_id",
  j3."full_name"::text AS "author_name",
  t."correction_of_id"::text AS "corrected_activity_id",
  t."created_at" AS "created_at"
FROM public."crm_activities" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."agency_finance_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."vat_registered" AS "vat_registered",
  t."vat_rate" AS "vat_rate_percent",
  t."taxpayer_number"::text AS "taxpayer_number",
  t."management_fee_mode"::text AS "fee_mode",
  t."management_fee_rate" AS "fee_rate_percent",
  'XOF'::text AS "currency",
  t."management_fee_fixed_amount" AS "fee_fixed_amount",
  t."management_fee_base"::text AS "fee_base",
  t."penalty_beneficiary"::text AS "penalty_beneficiary",
  t."withholding_enabled" AS "withholding_enabled",
  t."withholding_starts_on"::date AS "withholding_starts_on",
  t."withholding_rate_individual" AS "withholding_rate_individual",
  t."withholding_rate_company" AS "withholding_rate_company"
FROM public."agency_finance_settings" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."agency_members" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."user_id"::text AS "user_id",
  j1."full_name"::text AS "full_name",
  j1."email"::text AS "email",
  t."status"::text AS "status",
  t."accepted_at" AS "joined_at"
FROM public."memberships" t
LEFT JOIN public."users" j1 ON j1."id" = t."user_id"
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."agency_modules" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."module_key"::text AS "module_key",
  t."enabled" AS "enabled",
  t."source"::text AS "source",
  t."enabled_at" AS "enabled_at",
  t."expires_at" AS "expires_at",
  t."disabled_at" AS "disabled_at"
FROM public."tenant_modules" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."agency_profile" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."legal_name"::text AS "legal_name",
  t."type"::text AS "type",
  t."status"::text AS "status",
  t."contact_email"::text AS "contact_email",
  t."contact_phone"::text AS "contact_phone",
  t."address"::text AS "address",
  t."city"::text AS "city",
  t."country"::text AS "country",
  t."website"::text AS "website",
  t."time_zone"::text AS "time_zone",
  t."created_at" AS "created_at"
FROM public."tenants" t
WHERE t."id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."agency_roles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."description"::text AS "description",
  t."created_at" AS "created_at"
FROM public."roles" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."scope" = 'TENANT';

CREATE VIEW "assistant_read"."agent_commission_rates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."user_id"::text AS "agent_user_id",
  j2."full_name"::text AS "agent_name",
  t."share_percent" AS "share_percent"
FROM public."agent_commission_rates" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."asset_current_values" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."asset_class"::text AS "asset_class",
  t."status"::text AS "status",
  t."disposed_at"::date AS "disposed_at",
  t."holding_entity_id"::text AS "holding_entity_id",
  j1."name"::text AS "holding_entity_name",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  j2."title"::text AS "property_title",
  left(coalesce(nullif(coalesce((SELECT c1."currency" FROM public."asset_valuations" c1 WHERE c1."property_id" = j3."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."valuated_at" < (now() AT TIME ZONE 'UTC') ORDER BY c1."valuated_at" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1), (SELECT c2."currency" FROM public."asset_valuations" c2 LEFT JOIN public."assets" c2_j1 ON c2_j1."id" = c2."asset_id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."asset_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."valuated_at" < (now() AT TIME ZONE 'UTC') AND c2_j1."property_id" IS NULL ORDER BY c2."valuated_at" DESC, c2."created_at" DESC, c2."id" DESC LIMIT 1), t."currency"), 'FCFA'), 'XOF'), 12) AS "currency",
  coalesce((SELECT c3."estimated_value" FROM public."asset_valuations" c3 WHERE c3."property_id" = j3."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."valuated_at" < (now() AT TIME ZONE 'UTC') ORDER BY c3."valuated_at" DESC, c3."created_at" DESC, c3."id" DESC LIMIT 1), (SELECT c4."estimated_value" FROM public."asset_valuations" c4 LEFT JOIN public."assets" c4_j1 ON c4_j1."id" = c4."asset_id" AND c4_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c4."asset_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c4."valuated_at" < (now() AT TIME ZONE 'UTC') AND c4_j1."property_id" IS NULL ORDER BY c4."valuated_at" DESC, c4."created_at" DESC, c4."id" DESC LIMIT 1)) AS "current_value",
  coalesce((SELECT c5."valuated_at" FROM public."asset_valuations" c5 WHERE c5."property_id" = j3."id" AND c5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c5."valuated_at" < (now() AT TIME ZONE 'UTC') ORDER BY c5."valuated_at" DESC, c5."created_at" DESC, c5."id" DESC LIMIT 1), (SELECT c6."valuated_at" FROM public."asset_valuations" c6 LEFT JOIN public."assets" c6_j1 ON c6_j1."id" = c6."asset_id" AND c6_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c6."asset_id" = t."id" AND c6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c6."valuated_at" < (now() AT TIME ZONE 'UTC') AND c6_j1."property_id" IS NULL ORDER BY c6."valuated_at" DESC, c6."created_at" DESC, c6."id" DESC LIMIT 1))::date AS "valued_on",
  coalesce((SELECT c7."method" FROM public."asset_valuations" c7 WHERE c7."property_id" = j3."id" AND c7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c7."valuated_at" < (now() AT TIME ZONE 'UTC') ORDER BY c7."valuated_at" DESC, c7."created_at" DESC, c7."id" DESC LIMIT 1), (SELECT c8."method" FROM public."asset_valuations" c8 LEFT JOIN public."assets" c8_j1 ON c8_j1."id" = c8."asset_id" AND c8_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c8."asset_id" = t."id" AND c8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c8."valuated_at" < (now() AT TIME ZONE 'UTC') AND c8_j1."property_id" IS NULL ORDER BY c8."valuated_at" DESC, c8."created_at" DESC, c8."id" DESC LIMIT 1))::text AS "method",
  t."exchange_rate_to_xof" AS "exchange_rate_to_xof"
FROM public."assets" t
LEFT JOIN public."holding_entities" j1 ON j1."id" = t."holding_entity_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."properties" j3 ON j3."id" = t."property_id" AND ((j3."ownership_type" = 'TENANT' AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) OR (j3."ownership_type" = 'CLIENT' AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR j3."tenant_id" IS NULL) AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)) OR (j3."ownership_type" = 'CLIENT' AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND NOT EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), ''))))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."asset_valuations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  j1."ownership_type"::text AS "property_ownership",
  t."asset_id"::text AS "asset_id",
  t."valuated_at"::date AS "valuated_at",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."estimated_value" AS "estimated_value",
  t."acquisition_cost" AS "acquisition_cost",
  t."acquisition_date"::date AS "acquisition_date",
  t."method"::text AS "method",
  t."source"::text AS "source",
  t."reliability"::text AS "reliability",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."asset_valuations" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."property_id" IS NOT NULL);

CREATE VIEW "assistant_read"."assets" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."asset_class"::text AS "asset_class",
  t."status"::text AS "status",
  t."exchange_rate_to_xof" AS "exchange_rate_to_xof",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."acquisition_cost" AS "acquisition_cost",
  t."acquisition_date"::date AS "acquisition_date",
  t."disposed_at"::date AS "disposed_at",
  t."holding_entity_id"::text AS "holding_entity_id",
  j1."name"::text AS "holding_entity_name",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  j2."title"::text AS "property_title",
  t."notes"::text AS "notes",
  j4."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."assets" t
LEFT JOIN public."holding_entities" j1 ON j1."id" = t."holding_entity_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."audit_events" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."created_at" AS "occurred_at",
  t."actor_user_id"::text AS "actor_user_id",
  j2."full_name"::text AS "actor_name",
  t."actor_type"::text AS "actor_type",
  t."action_key"::text AS "action",
  t."entity_type"::text AS "object_type",
  t."entity_id"::text AS "object_id",
  t."category"::text AS "category",
  t."outcome"::text AS "outcome"
FROM public."audit_logs" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."actor_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."visibility" = 'TENANT'
  AND t."actor_type" <> 'SUPER_ADMIN';

CREATE VIEW "assistant_read"."billing_runs" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."period_year" AS "period_year",
  t."period_month" AS "period_month",
  t."label"::text AS "label",
  t."status"::text AS "status",
  t."started_at" AS "started_at",
  t."finished_at" AS "finished_at"
FROM public."rent_billing_runs" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."budget_amendment_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."amendment_id"::text AS "amendment_id",
  j1."amendment_date"::date AS "amendment_date",
  j1."status"::text AS "amendment_status",
  j1."budget_id"::text AS "budget_id",
  j2."status"::text AS "budget_status",
  j2."site_id"::text AS "site_id",
  j3."name"::text AS "site_name",
  t."cost_category_id"::text AS "cost_category_id",
  j4."label"::text AS "cost_category_label",
  CASE WHEN j2."currency" = 'FCFA' THEN 'XOF' ELSE left(j2."currency", 12) END AS "currency",
  t."amount_delta" AS "amount_delta",
  t."quantity" AS "quantity",
  t."unit_price" AS "unit_price"
FROM public."budget_amendment_lines" t
LEFT JOIN public."budget_amendments" j1 ON j1."id" = t."amendment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."site_budgets" j2 ON j2."id" = j1."budget_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j3 ON j3."id" = j2."site_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j4 ON j4."id" = t."cost_category_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."budget_amendments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."budget_id"::text AS "budget_id",
  j1."label"::text AS "budget_label",
  j1."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  t."amendment_date"::date AS "amendment_date",
  t."reason"::text AS "reason",
  t."status"::text AS "status",
  j4."full_name"::text AS "created_by",
  j6."full_name"::text AS "validated_by",
  t."validated_at" AS "validated_at",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  coalesce((SELECT sum(c1."amount_delta") FROM public."budget_amendment_lines" c1 LEFT JOIN public."budget_amendments" c1_j1 ON c1_j1."id" = c1."amendment_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."amendment_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "total_delta"
FROM public."budget_amendments" t
LEFT JOIN public."site_budgets" j1 ON j1."id" = t."budget_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = j1."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."validated_by_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."cash_sessions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  j2."full_name"::text AS "cashier_name",
  t."treasury_account_id"::text AS "treasury_account_id",
  t."status"::text AS "status",
  t."opened_at" AS "opened_at",
  t."closed_at" AS "closed_at",
  'XOF'::text AS "currency",
  t."opening_float" AS "opening_float",
  t."expected_amount" AS "expected_amount",
  t."counted_amount" AS "counted_amount",
  t."difference" AS "difference",
  t."difference_reason"::text AS "difference_reason",
  t."opening_note"::text AS "opening_note",
  t."validated_at" AS "validated_at",
  j4."full_name"::text AS "validated_by_name",
  t."validation_comment"::text AS "validation_comment"
FROM public."cash_sessions" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."cashier_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."validated_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('FINANCE_ACCOUNTS_READ' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."cashier_user_id"::text = nullif(current_setting('immotopia.assistant_user', true), ''));

CREATE VIEW "assistant_read"."cash_vouchers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."voucher_year" AS "voucher_year",
  t."voucher_number" AS "voucher_number",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  j2."label"::text AS "cost_category",
  t."beneficiary_name"::text AS "beneficiary_name",
  t."reason"::text AS "reason",
  t."voucher_date"::date AS "voucher_date",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."validated_at" AS "validated_at",
  j4."full_name"::text AS "created_by_name"
FROM public."cash_vouchers" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j2 ON j2."id" = t."cost_category_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."cashier_sessions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  j2."full_name"::text AS "cashier_name",
  t."treasury_account_id"::text AS "treasury_account_id",
  t."status"::text AS "status",
  t."opened_at" AS "opened_at",
  t."closed_at" AS "closed_at",
  'XOF'::text AS "currency",
  t."opening_float" AS "opening_float",
  t."expected_amount" AS "expected_amount",
  t."counted_amount" AS "counted_amount",
  t."difference" AS "difference",
  t."difference_reason"::text AS "difference_reason",
  t."opening_note"::text AS "opening_note",
  t."validated_at" AS "validated_at",
  j4."full_name"::text AS "validated_by_name",
  t."validation_comment"::text AS "validation_comment"
FROM public."cash_sessions" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."cashier_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."validated_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('FINANCE_ACCOUNTS_READ' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."cashier_user_id"::text = nullif(current_setting('immotopia.assistant_user', true), ''));

CREATE VIEW "assistant_read"."clients" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  coalesce(nullif(btrim(j1."full_name"), ''), CASE WHEN j2."contact_type" = 'COMPANY' THEN nullif(btrim(j2."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j2."first_name"), ''), nullif(btrim(j2."last_name"), '')), '') END)::text AS "full_name",
  t."client_type"::text AS "client_type",
  t."newsletter_consent" AS "newsletter_consent",
  t."owner_tax_status"::text AS "owner_tax_status",
  t."created_at" AS "created_at"
FROM public."tenant_clients" t
LEFT JOIN public."users" j1 ON j1."id" = t."user_id"
LEFT JOIN public."crm_contacts" j2 ON j2."id" = (t."details" ->> 'crmContactId') AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."construction_sites" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."zone"::text AS "zone",
  t."status"::text AS "status",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."land_lease_id"::text AS "land_lease_id",
  t."manager_id"::text AS "manager_user_id",
  j3."full_name"::text AS "manager_name",
  t."start_date"::date AS "start_date",
  t."planned_end_date"::date AS "planned_end_date",
  t."progress_percent" AS "progress_percent",
  (SELECT c1."entry_date" FROM public."site_progress_entries" c1 WHERE c1."site_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') ORDER BY c1."entry_date" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::date AS "last_progress_on",
  t."closed_at" AS "closed_at",
  j5."full_name"::text AS "closed_by",
  'XOF'::text AS "currency",
  t."final_cost" AS "final_cost",
  t."stock_enabled_at" AS "stock_enabled_at",
  t."lot_allocation_method"::text AS "lot_allocation_method",
  t."created_at" AS "created_at",
  coalesce((SELECT sum(c2."amount") FROM public."cost_allocations" c2 WHERE c2."site_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."validated_at" IS NOT NULL AND c2."voided_at" IS NULL), 0) AS "actual_cost"
FROM public."construction_sites" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."manager_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."closed_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."construction_sites_progress_board" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."zone"::text AS "zone",
  t."status"::text AS "status",
  t."progress_percent" AS "progress_percent",
  (SELECT c1."entry_date" FROM public."site_progress_entries" c1 WHERE c1."site_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') ORDER BY c1."entry_date" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::date AS "last_progress_on",
  t."closed_at" AS "closed_at"
FROM public."construction_sites" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contact_roles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  j1."legal_name"::text AS "contact_company",
  t."role"::text AS "role",
  t."started_at" AS "started_at"
FROM public."crm_contact_roles" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."active" = true;

CREATE VIEW "assistant_read"."contact_tags" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  j1."legal_name"::text AS "contact_company",
  t."tag_id"::text AS "tag_id",
  j2."name"::text AS "tag_name",
  t."created_at" AS "created_at"
FROM public."crm_contact_tags" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_tags" j2 ON j2."id" = t."tag_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contact_target_zones" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  j1."legal_name"::text AS "contact_company",
  j2."name"::text AS "commune_name"
FROM public."crm_contact_target_zones" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."communes" j2 ON j2."id" = t."commune_id"
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contacts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_type"::text AS "contact_type",
  t."civility"::text AS "civility",
  nullif(concat_ws(' ', nullif(btrim((t."first_name")::text), ''), nullif(btrim((t."last_name")::text), '')), '')::text AS "full_name",
  t."first_name"::text AS "first_name",
  t."last_name"::text AS "last_name",
  t."legal_name"::text AS "legal_name",
  t."legal_form"::text AS "legal_form",
  t."rccm"::text AS "trade_register",
  t."representative_name"::text AS "representative_name",
  t."representative_role"::text AS "representative_role",
  t."nationality"::text AS "nationality",
  t."email"::text AS "email",
  t."email_secondary"::text AS "secondary_email",
  t."phone_primary"::text AS "phone",
  t."phone_secondary"::text AS "secondary_phone",
  t."whatsapp_number"::text AS "whatsapp_number",
  t."address"::text AS "address",
  j1."name"::text AS "commune_name",
  t."location_zone"::text AS "zone",
  t."preferred_language"::text AS "preferred_language",
  t."preferred_contact_channel"::text AS "preferred_channel",
  t."profession"::text AS "profession",
  t."fonction"::text AS "job_title",
  t."sector_of_activity"::text AS "activity_sector",
  t."employer"::text AS "employer",
  t."job_stability"::text AS "job_stability",
  t."borrowing_capacity"::text AS "borrowing_capacity",
  'XOF'::text AS "currency",
  t."income_min" AS "income_min",
  t."income_max" AS "income_max",
  t."salaire" AS "salary",
  t."status"::text AS "status",
  t."lead_source_enum"::text AS "lead_source",
  t."source"::text AS "source_detail",
  t."maturity_level"::text AS "maturity_level",
  t."priority_level"::text AS "priority",
  t."score" AS "score",
  t."last_interaction_at" AS "last_interaction_at",
  t."assigned_to_user_id"::text AS "assigned_to_user_id",
  j3."full_name"::text AS "assigned_to_name",
  t."consent_marketing" AS "marketing_consent",
  t."consent_email" AS "email_consent",
  t."consent_whatsapp" AS "whatsapp_consent",
  t."consent_date" AS "consent_date",
  t."consent_source"::text AS "consent_source",
  t."internal_notes"::text AS "internal_notes",
  t."created_at" AS "created_at",
  t."updated_at" AS "updated_at"
FROM public."crm_contacts" t
LEFT JOIN public."communes" j1 ON j1."id" = t."commune_id"
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."assigned_to_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contractor_contracts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."reference"::text AS "reference",
  t."contractor_id"::text AS "contractor_id",
  j1."full_name"::text AS "contractor_name",
  t."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  t."cost_category_id"::text AS "cost_category_id",
  j3."label"::text AS "cost_category_label",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."agreed_amount" AS "agreed_amount",
  t."signed_date"::date AS "signed_date",
  t."is_active" AS "is_active",
  coalesce((SELECT sum(c1."amount") FROM public."progress_statements" c1 WHERE c1."contract_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."validated_at" IS NOT NULL), 0) AS "statemented_amount",
  (t."agreed_amount" - coalesce((SELECT sum(c2."amount") FROM public."progress_statements" c2 WHERE c2."contract_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."validated_at" IS NOT NULL), 0)) AS "remaining_amount"
FROM public."contractor_contracts" t
LEFT JOIN public."contractors" j1 ON j1."id" = t."contractor_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = t."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j3 ON j3."id" = t."cost_category_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contractor_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contractor_id"::text AS "contractor_id",
  j1."full_name"::text AS "contractor_name",
  t."payment_date"::date AS "payment_date",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."status"::text AS "status",
  j3."full_name"::text AS "created_by",
  j5."full_name"::text AS "validated_by",
  t."validated_at" AS "validated_at"
FROM public."contractor_payments" t
LEFT JOIN public."contractors" j1 ON j1."id" = t."contractor_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."validated_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."contractors" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."full_name"::text AS "full_name",
  t."trade"::text AS "trade",
  t."is_active" AS "is_active",
  t."third_party_account_id"::text AS "third_party_account_id",
  t."created_at" AS "created_at",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  coalesce((SELECT sum(c1."amount") FROM public."contractor_payments" c1 WHERE c1."contractor_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'VALIDATED'), 0) AS "paid_amount",
  j1."balance" AS "account_balance"
FROM public."contractors" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."third_party_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."cost_allocations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."cost_category_id"::text AS "cost_category_id",
  j2."label"::text AS "cost_category",
  t."source_type"::text AS "source_type",
  t."source_id"::text AS "source_id",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."validated_at" AS "validated_at",
  t."voided_at" AS "voided_at"
FROM public."cost_allocations" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j2 ON j2."id" = t."cost_category_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."cost_categories" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."label"::text AS "label",
  t."position" AS "position",
  t."is_active" AS "is_active",
  j1."account_number"::text AS "account_number"
FROM public."cost_categories" t
LEFT JOIN public."chart_of_accounts" j1 ON j1."id" = t."chart_of_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."deal_properties" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."deal_id"::text AS "deal_id",
  nullif(concat_ws(' ', nullif(btrim((j2."first_name")::text), ''), nullif(btrim((j2."last_name")::text), '')), '')::text AS "contact_name",
  j2."legal_name"::text AS "contact_company",
  t."property_id"::text AS "property_id",
  j3."internal_reference"::text AS "property_reference",
  j3."title"::text AS "property_title",
  t."status"::text AS "status",
  t."matchScore" AS "match_score",
  t."created_at" AS "created_at"
FROM public."crm_deal_properties" t
LEFT JOIN public."crm_deals" j1 ON j1."id" = t."deal_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j2 ON j2."id" = j1."contact_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j3 ON j3."id" = t."property_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."deals" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  j1."legal_name"::text AS "contact_company",
  t."type"::text AS "deal_type",
  t."stage"::text AS "stage",
  'XOF'::text AS "currency",
  t."budget_min" AS "budget_min",
  t."budget_max" AS "budget_max",
  t."expected_value" AS "expected_value",
  (t."probability" * 100) AS "probability",
  t."location_zone"::text AS "zone",
  t."assigned_to_user_id"::text AS "assigned_to_user_id",
  j3."full_name"::text AS "assigned_to_name",
  t."closed_reason"::text AS "closed_reason",
  t."closed_at" AS "closed_at",
  t."created_at" AS "created_at",
  t."updated_at" AS "updated_at",
  (SELECT count(1)::int FROM public."crm_deal_properties" c1 WHERE c1."deal_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "property_count"
FROM public."crm_deals" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."assigned_to_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."document_templates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."doc_type"::text AS "doc_type",
  t."status"::text AS "status",
  t."is_default" AS "is_default",
  t."version" AS "version",
  j2."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."document_templates" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" <> 'DELETED';

CREATE VIEW "assistant_read"."email_notification_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."notification_key"::text AS "notification_key",
  t."enabled" AS "enabled",
  t."subject_override"::text AS "subject",
  t."updated_at" AS "updated_at"
FROM public."email_notification_configs" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."employees" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."full_name"::text AS "full_name",
  t."role"::text AS "job_title",
  t."third_party_account_id"::text AS "account_id",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  j1."balance" AS "balance",
  greatest(0, j1."balance") AS "agency_owes",
  greatest(0, (0 - j1."balance")) AS "advance_paid",
  t."is_active" AS "is_active"
FROM public."employees" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."third_party_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."external_access_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."grant_id"::text AS "grant_id",
  j1."recipient_name"::text AS "recipient_name",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  j2."title"::text AS "property_title",
  j3."file_name"::text AS "document_name"
FROM public."external_access_grant_documents" t
LEFT JOIN public."external_access_grants" j1 ON j1."id" = t."grant_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."property_documents" j3 ON j3."id" = t."document_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."external_access_entities" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."grant_id"::text AS "grant_id",
  j1."recipient_name"::text AS "recipient_name",
  t."entity_id"::text AS "entity_id",
  j2."name"::text AS "entity_name"
FROM public."external_access_grant_entities" t
LEFT JOIN public."external_access_grants" j1 ON j1."id" = t."grant_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."holding_entities" j2 ON j2."id" = t."entity_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."external_access_grants" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "access_type",
  t."recipient_name"::text AS "recipient_name",
  t."recipient_email"::text AS "recipient_email",
  t."owner_client_id"::text AS "owner_client_id",
  coalesce(nullif(btrim(j2."full_name"), ''), CASE WHEN j3."contact_type" = 'COMPANY' THEN nullif(btrim(j3."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j3."first_name"), ''), nullif(btrim(j3."last_name"), '')), '') END)::text AS "owner_name",
  (SELECT count(1)::int FROM public."external_access_grant_properties" c1 WHERE c1."grant_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "property_count",
  (SELECT count(1)::int FROM public."external_access_grant_documents" c2 WHERE c2."grant_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "document_count",
  array_to_string(t."sections"::text[], ', ') AS "sections",
  t."expires_at" AS "expires_at",
  t."revoked_at" AS "revoked_at",
  t."view_count" AS "view_count",
  t."last_viewed_at" AS "last_viewed_at",
  j5."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."external_access_grants" t
LEFT JOIN public."tenant_clients" j1 ON j1."id" = t."owner_client_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j2 ON j2."id" = j1."user_id"
LEFT JOIN public."crm_contacts" j3 ON j3."id" = (j1."details" ->> 'crmContactId') AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."created_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."external_access_properties" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."grant_id"::text AS "grant_id",
  j1."recipient_name"::text AS "recipient_name",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  j2."title"::text AS "property_title"
FROM public."external_access_grant_properties" t
LEFT JOIN public."external_access_grants" j1 ON j1."id" = t."grant_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."form_field_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."form_key"::text AS "form_key",
  t."field_key"::text AS "field_key",
  t."mode"::text AS "mode",
  j2."full_name"::text AS "updated_by_name",
  t."updated_at" AS "updated_at"
FROM public."tenant_form_field_settings" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."updated_by_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."form_field_unlocks" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."form_key"::text AS "form_key",
  t."field_key"::text AS "field_key",
  t."created_at" AS "created_at"
FROM public."tenant_form_field_unlocks" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."holding_entities" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."legal_form"::text AS "legal_form",
  t."country"::text AS "country",
  t."rccm"::text AS "rccm",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "contact_name",
  t."parent_entity_id"::text AS "parent_entity_id",
  j2."name"::text AS "parent_entity_name",
  t."fiscal_owner_kind"::text AS "fiscal_owner_kind",
  (SELECT count(1)::int FROM public."property_holdings" c1 WHERE c1."entity_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."property_id" IS NOT NULL) AS "property_count",
  t."is_active" AS "is_active",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."holding_entities" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."holding_entities" j2 ON j2."id" = t."parent_entity_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."insurance_claim_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."claim_id"::text AS "claim_id",
  j2."internal_reference"::text AS "property_reference",
  t."kind"::text AS "kind",
  j3."file_name"::text AS "document_name",
  t."created_at" AS "created_at"
FROM public."insurance_claim_documents" t
LEFT JOIN public."insurance_claims" j1 ON j1."id" = t."claim_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."property_documents" j3 ON j3."id" = t."document_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."insurance_claim_history" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."claim_id"::text AS "claim_id",
  j2."internal_reference"::text AS "property_reference",
  t."from_status"::text AS "from_status",
  t."to_status"::text AS "to_status",
  t."note"::text AS "note",
  j4."full_name"::text AS "changed_by_name",
  t."changed_at" AS "changed_at"
FROM public."insurance_claim_status_history" t
LEFT JOIN public."insurance_claims" j1 ON j1."id" = t."claim_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."changed_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."insurance_claims" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."policy_id"::text AS "policy_id",
  j2."insurer"::text AS "insurer",
  j2."policy_number"::text AS "policy_number",
  t."ticket_id"::text AS "ticket_id",
  t."expense_id"::text AS "expense_id",
  t."occurred_at"::date AS "occurred_at",
  t."declared_at"::date AS "declared_at",
  t."cause"::text AS "cause",
  t."description"::text AS "description",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."claimed_amount" AS "claimed_amount",
  t."indemnified_amount" AS "indemnified_amount",
  t."deductible" AS "deductible",
  t."rejection_reason"::text AS "rejection_reason",
  t."insurer_notified_at"::date AS "insurer_notified_at",
  t."expertise_at"::date AS "expertise_at",
  t."settled_at"::date AS "settled_at",
  t."rejected_at"::date AS "rejected_at",
  t."closed_at"::date AS "closed_at",
  (SELECT count(1)::int FROM public."insurance_claim_documents" c1 WHERE c1."claim_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "document_count",
  j4."full_name"::text AS "created_by_name"
FROM public."insurance_claims" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."insurance_policies" j2 ON j2."id" = t."policy_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."insurance_policies" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."insurer"::text AS "insurer",
  t."policy_number"::text AS "policy_number",
  t."coverage_type"::text AS "coverage_type",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."annual_premium" AS "annual_premium",
  (SELECT count(1)::int FROM public."insurance_claims" c1 WHERE c1."policy_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "claim_count",
  (CASE WHEN t."end_date"::date < (now() AT TIME ZONE 'UTC')::date THEN 'EXPIRED' WHEN t."end_date" IS NOT NULL THEN 'NOT_EXPIRED' END)::text AS "expiry_status",
  t."notes"::text AS "notes",
  j3."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."insurance_policies" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."journal_entries" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."journal_id"::text AS "journal_id",
  j1."code"::text AS "journal_code",
  t."entry_date"::date AS "entry_date",
  t."reference"::text AS "reference",
  t."description"::text AS "description",
  t."source_type"::text AS "source_type",
  t."is_locked" AS "is_locked",
  t."voided_by_entry_id"::text AS "void_linked_entry_id",
  'XOF'::text AS "currency",
  coalesce((SELECT sum(c1."debit") FROM public."journal_entry_lines" c1 LEFT JOIN public."journal_entries" c1_j1 ON c1_j1."id" = c1."entry_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."accounting_journals" c1_j2 ON c1_j2."id" = c1_j1."journal_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."entry_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j2."scope" = 'OPERATIONS'), 0) AS "total_debit"
FROM public."journal_entries" t
LEFT JOIN public."accounting_journals" j1 ON j1."id" = t."journal_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."scope" = 'OPERATIONS';

CREATE VIEW "assistant_read"."journal_entry_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."entry_id"::text AS "entry_id",
  j1."entry_date"::date AS "entry_date",
  j1."reference"::text AS "reference",
  j1."source_type"::text AS "source_type",
  j2."code"::text AS "journal_code",
  t."account_id"::text AS "account_id",
  j3."account_number"::text AS "account_number",
  j3."account_name"::text AS "account_name",
  t."label"::text AS "label",
  'XOF'::text AS "currency",
  t."debit" AS "debit",
  t."credit" AS "credit",
  t."is_lettered" AS "is_lettered",
  t."letter_ref"::text AS "letter_ref",
  t."third_party_account_id"::text AS "third_party_account_id",
  j4."label"::text AS "third_party_name",
  t."funds_nature"::text AS "funds_nature"
FROM public."journal_entry_lines" t
LEFT JOIN public."journal_entries" j1 ON j1."id" = t."entry_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."accounting_journals" j2 ON j2."id" = j1."journal_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."chart_of_accounts" j3 ON j3."id" = t."account_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."third_party_accounts" j4 ON j4."id" = t."third_party_account_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j2."scope" = 'OPERATIONS';

CREATE VIEW "assistant_read"."land_lease_accruals" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."land_lease_id"::text AS "land_lease_id",
  j1."land_label"::text AS "land_label",
  t."period_year" AS "period_year",
  t."period_month" AS "period_month",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount"
FROM public."land_lease_accruals" t
LEFT JOIN public."land_leases" j1 ON j1."id" = t."land_lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."land_lease_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."land_lease_id"::text AS "land_lease_id",
  j1."land_label"::text AS "land_label",
  j1."landlord_name"::text AS "landlord_name",
  t."payment_date"::date AS "paid_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."coverage_start_date"::date AS "coverage_start",
  t."coverage_end_date"::date AS "coverage_end",
  t."validated_at" AS "validated_at"
FROM public."land_lease_payments" t
LEFT JOIN public."land_leases" j1 ON j1."id" = t."land_lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."land_leases" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."land_label"::text AS "land_label",
  t."landlord_name"::text AS "landlord_name",
  t."landlord_account_id"::text AS "account_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  j1."balance" AS "account_balance",
  greatest(0, j1."balance") AS "agency_owes",
  greatest(0, (0 - j1."balance")) AS "advance_paid",
  t."annual_amount" AS "annual_amount",
  coalesce((SELECT sum(c1."amount") FROM public."land_lease_payments" c1 WHERE c1."land_lease_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."validated_at" IS NOT NULL), 0) AS "total_paid",
  coalesce((SELECT sum(c2."amount") FROM public."land_lease_accruals" c2 WHERE c2."land_lease_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "total_accrued",
  j2."label"::text AS "cost_category",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."is_active" AS "is_active"
FROM public."land_leases" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."landlord_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j2 ON j2."id" = t."cost_category_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."land_regularization_steps" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."regularization_id"::text AS "regularization_id",
  j2."internal_reference"::text AS "property_reference",
  t."sort_order" AS "sort_order",
  t."label"::text AS "label",
  t."required" AS "required",
  t."status"::text AS "status",
  t."started_at"::date AS "started_at",
  t."completed_at"::date AS "completed_at",
  t."due_date"::date AS "due_date",
  'XOF'::text AS "currency",
  t."cost_xof" AS "cost",
  t."notes"::text AS "notes"
FROM public."land_regularization_steps" t
LEFT JOIN public."land_regularizations" j1 ON j1."id" = t."regularization_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."land_regularizations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."track"::text AS "track",
  t."status"::text AS "status",
  t."start_date"::date AS "start_date",
  t."ended_at"::date AS "ended_at",
  (SELECT count(1)::int FROM public."land_regularization_steps" c1 WHERE c1."regularization_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "step_count",
  (SELECT count(1)::int FROM public."land_regularization_steps" c2 WHERE c2."regularization_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'TERMINEE') AS "completed_step_count",
  (SELECT count(1)::int FROM public."land_regularization_steps" c3 WHERE c3."regularization_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."required" = true) AS "required_step_count",
  'XOF'::text AS "currency",
  coalesce((SELECT sum(c4."cost_xof") FROM public."land_regularization_steps" c4 WHERE c4."regularization_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "total_cost",
  t."notes"::text AS "notes",
  j3."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."land_regularizations" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."maintenance_attachments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."ticket_id"::text AS "ticket_id",
  j1."title"::text AS "ticket_title",
  t."file_name"::text AS "file_name",
  t."mime_type"::text AS "mime_type",
  t."file_size" AS "size_bytes",
  j3."full_name"::text AS "uploaded_by_name",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "uploaded_by_contact_name",
  t."created_at" AS "created_at"
FROM public."maintenance_ticket_attachments" t
LEFT JOIN public."maintenance_tickets" j1 ON j1."id" = t."ticket_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."uploaded_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."uploaded_by_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('MAINTENANCE_ADMIN' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."maintenance_log_entries" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."category"::text AS "category",
  t."performed_at"::date AS "performed_on",
  t."vendor_id"::text AS "vendor_id",
  j2."name"::text AS "vendor_name",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."cost" AS "cost",
  t."description"::text AS "description",
  t."next_due_date"::date AS "next_due_on",
  t."warranty_end_date"::date AS "warranty_end_on",
  j4."full_name"::text AS "created_by_name"
FROM public."maintenance_log_entries" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."maintenance_vendors" j2 ON j2."id" = t."vendor_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."maintenance_status_history" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."ticket_id"::text AS "ticket_id",
  j1."title"::text AS "ticket_title",
  t."from_status"::text AS "from_status",
  t."to_status"::text AS "to_status",
  t."note"::text AS "note",
  j3."full_name"::text AS "changed_by_name",
  t."changed_at" AS "changed_at"
FROM public."maintenance_ticket_status_history" t
LEFT JOIN public."maintenance_tickets" j1 ON j1."id" = t."ticket_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."changed_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('MAINTENANCE_ADMIN' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."maintenance_ticket_comments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."ticket_id"::text AS "ticket_id",
  j1."title"::text AS "ticket_title",
  t."author_type"::text AS "author_type",
  j3."full_name"::text AS "author_user_name",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "author_contact_name",
  t."content"::text AS "content",
  t."created_at" AS "created_at"
FROM public."maintenance_ticket_comments" t
LEFT JOIN public."maintenance_tickets" j1 ON j1."id" = t."ticket_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."author_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."author_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('MAINTENANCE_ADMIN' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."maintenance_tickets" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."title"::text AS "title",
  t."status"::text AS "status",
  t."category"::text AS "category",
  t."priority"::text AS "priority",
  t."description"::text AS "description",
  t."location_details"::text AS "location_details",
  t."resolution_notes"::text AS "resolution_notes",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number",
  t."tenant_contact_id"::text AS "tenant_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j3."first_name")::text), ''), nullif(btrim((j3."last_name")::text), '')), '')::text AS "tenant_name",
  t."created_by_contact_id"::text AS "created_by_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "created_by_contact_name",
  t."created_by_user_id"::text AS "created_by_user_id",
  j6."full_name"::text AS "created_by_name",
  t."assigned_vendor_id"::text AS "vendor_id",
  j7."name"::text AS "vendor_name",
  t."assigned_to_user_id"::text AS "assigned_user_id",
  j9."full_name"::text AS "assigned_user_name",
  t."contract_due_date"::date AS "contract_due_on",
  t."declared_at" AS "declared_at",
  t."in_progress_at" AS "in_progress_at",
  t."assigned_at" AS "assigned_at",
  t."resolved_at" AS "resolved_at",
  t."canceled_at" AS "canceled_at"
FROM public."maintenance_tickets" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."rental_leases" j2 ON j2."id" = t."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j3 ON j3."id" = t."tenant_contact_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."created_by_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."created_by_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."maintenance_vendors" j7 ON j7."id" = t."assigned_vendor_id" AND j7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j8 JOIN public."users" j9 ON j9."id" = j8."user_id") ON j8."user_id" = t."assigned_to_user_id"::text AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('MAINTENANCE_ADMIN' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."created_by_user_id"::text = nullif(current_setting('immotopia.assistant_user', true), ''));

CREATE VIEW "assistant_read"."maintenance_vendors" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."phone"::text AS "phone",
  t."email"::text AS "email",
  t."address"::text AS "address",
  array_to_string(t."specialties"::text[], ', ') AS "specialties",
  t."is_active" AS "is_active",
  t."created_at" AS "created_at"
FROM public."maintenance_vendors" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."management_fees" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."collected_at"::date AS "collected_on",
  t."lease_id"::text AS "lease_id",
  j3."lease_number"::text AS "lease_number",
  t."property_id"::text AS "property_id",
  j4."internal_reference"::text AS "property_reference",
  t."owner_client_id"::text AS "owner_client_id",
  'XOF'::text AS "currency",
  t."collected_amount" AS "collected_amount",
  t."base_amount" AS "base_amount",
  t."source"::text AS "source",
  t."mode"::text AS "fee_mode",
  t."rate" AS "fee_rate_percent",
  t."fee_amount" AS "fee_amount",
  t."vat_amount" AS "vat_amount",
  j6."full_name"::text AS "agent_name",
  t."agent_share_amount" AS "agent_share_amount"
FROM public."management_fees" t
LEFT JOIN public."rental_payment_allocations" j1 ON j1."id" = t."allocation_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_installments" j2 ON j2."id" = j1."installment_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j3 ON j3."id" = j2."lease_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j4 ON j4."id" = j3."property_id" AND (j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j4."tenant_id" IS NULL AND j4."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j4."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."agent_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."member_roles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."user_id"::text AS "user_id",
  j2."full_name"::text AS "member_name",
  t."role_id"::text AS "role_id",
  j3."name"::text AS "role_name",
  t."created_at" AS "created_at"
FROM public."user_roles" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."roles" j3 ON j3."id" = t."role_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."scope" = 'TENANT'))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."newsletter_campaigns" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."subject"::text AS "subject",
  t."list_id"::text AS "list_id",
  j1."name"::text AS "list_name",
  t."template_id"::text AS "template_id",
  j2."name"::text AS "template_name",
  t."status"::text AS "status",
  t."scheduled_at" AS "scheduled_at",
  t."sent_at" AS "sent_at",
  j4."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at",
  (SELECT count(1)::int FROM public."newsletter_campaign_recipients" c1 WHERE c1."campaign_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'SENT') AS "sent_count",
  (SELECT count(1)::int FROM public."newsletter_campaign_recipients" c2 WHERE c2."campaign_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'FAILED') AS "failed_count",
  (SELECT count(1)::int FROM public."newsletter_campaign_recipients" c3 WHERE c3."campaign_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" = 'SENT' AND c3."opened_at" IS NOT NULL) AS "opened_count"
FROM public."newsletter_campaigns" t
LEFT JOIN public."newsletter_lists" j1 ON j1."id" = t."list_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."newsletter_templates" j2 ON j2."id" = t."template_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."newsletter_lists" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."type"::text AS "list_type",
  t."double_opt_in" AS "double_opt_in",
  t."created_at" AS "created_at"
FROM public."newsletter_lists" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."newsletter_recipients" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."campaign_id"::text AS "campaign_id",
  j1."subject"::text AS "campaign_subject",
  t."subscriber_id"::text AS "subscriber_id",
  t."email"::text AS "email",
  t."status"::text AS "status",
  t."sent_at" AS "sent_at",
  t."opened_at" AS "opened_at"
FROM public."newsletter_campaign_recipients" t
LEFT JOIN public."newsletter_campaigns" j1 ON j1."id" = t."campaign_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."newsletter_subscribers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."list_id"::text AS "list_id",
  j1."name"::text AS "list_name",
  t."email"::text AS "email",
  t."name"::text AS "name",
  t."status"::text AS "status",
  t."subscribed_at" AS "subscribed_at",
  t."confirmed_at" AS "confirmed_at",
  t."unsubscribed_at" AS "unsubscribed_at"
FROM public."newsletter_subscribers" t
LEFT JOIN public."newsletter_lists" j1 ON j1."id" = t."list_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."newsletter_templates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."created_at" AS "created_at",
  t."updated_at" AS "updated_at"
FROM public."newsletter_templates" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."owner_account_movements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."account_id"::text AS "account_id",
  j1."label"::text AS "account_label",
  j1."kind"::text AS "kind",
  t."movement_date"::date AS "moved_on",
  t."type"::text AS "type",
  t."label"::text AS "label",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."debit" AS "debit",
  t."credit" AS "credit",
  t."balance_after" AS "balance_after",
  t."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number"
FROM public."third_party_movements" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = t."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" = 'OWNER';

CREATE VIEW "assistant_read"."owner_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."label"::text AS "label",
  t."tenant_client_id"::text AS "client_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."balance" AS "balance",
  (SELECT c1."movement_date" FROM public."third_party_movements" c1 LEFT JOIN public."third_party_accounts" c1_j1 ON c1_j1."id" = c1."account_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."account_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j1."kind" = 'OWNER' ORDER BY c1."movement_date" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::date AS "last_movement_on",
  (SELECT c2."paid_at" FROM public."owner_payouts" c2 WHERE c2."owner_client_id" = j1."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'VALIDATED' ORDER BY c2."paid_at" DESC, c2."created_at" DESC, c2."year" DESC, c2."sequence" DESC, c2."id" DESC LIMIT 1)::date AS "last_payout_on",
  (SELECT c3."amount" FROM public."owner_payouts" c3 WHERE c3."owner_client_id" = j1."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" = 'VALIDATED' ORDER BY c3."paid_at" DESC, c3."created_at" DESC, c3."year" DESC, c3."sequence" DESC, c3."id" DESC LIMIT 1) AS "last_payout_amount",
  t."is_active" AS "is_active"
FROM public."third_party_accounts" t
LEFT JOIN public."tenant_clients" j1 ON j1."id" = t."tenant_client_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" = 'OWNER';

CREATE VIEW "assistant_read"."owner_management_terms" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."owner_client_id"::text AS "owner_client_id",
  coalesce(nullif(btrim(j2."full_name"), ''), CASE WHEN j3."contact_type" = 'COMPANY' THEN nullif(btrim(j3."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j3."first_name"), ''), nullif(btrim(j3."last_name"), '')), '') END)::text AS "owner_name",
  t."management_fee_mode"::text AS "fee_mode",
  t."management_fee_rate" AS "fee_rate_percent",
  'XOF'::text AS "currency",
  t."management_fee_fixed_amount" AS "fee_fixed_amount",
  t."management_fee_base"::text AS "fee_base"
FROM public."owner_management_terms" t
LEFT JOIN public."tenant_clients" j1 ON j1."id" = t."owner_client_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j2 ON j2."id" = j1."user_id"
LEFT JOIN public."crm_contacts" j3 ON j3."id" = (j1."details" ->> 'crmContactId') AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."owner_payouts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."owner_client_id"::text AS "owner_client_id",
  coalesce(nullif(btrim(j2."full_name"), ''), CASE WHEN j3."contact_type" = 'COMPANY' THEN nullif(btrim(j3."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j3."first_name"), ''), nullif(btrim(j3."last_name"), '')), '') END)::text AS "owner_name",
  t."account_id"::text AS "account_id",
  t."paid_at"::date AS "paid_on",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."method"::text AS "method",
  t."reference"::text AS "reference",
  t."notes"::text AS "notes",
  t."statement_id"::text AS "statement_id",
  t."status"::text AS "status",
  t."void_reason"::text AS "void_reason",
  t."voided_at" AS "voided_at"
FROM public."owner_payouts" t
LEFT JOIN public."tenant_clients" j1 ON j1."id" = t."owner_client_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j2 ON j2."id" = j1."user_id"
LEFT JOIN public."crm_contacts" j3 ON j3."id" = (j1."details" ->> 'crmContactId') AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."owner_portal_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."patrimony_enabled" AS "patrimony_enabled",
  t."patrimony_show_valuation" AS "show_valuation",
  t."patrimony_show_yield" AS "show_yield",
  t."patrimony_show_loans" AS "show_loans",
  t."patrimony_show_works" AS "show_works",
  t."patrimony_show_documents" AS "show_documents",
  j2."full_name"::text AS "updated_by_name",
  t."updated_at" AS "updated_at"
FROM public."owner_portal_settings" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."updated_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."owner_statement_items" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."statement_id"::text AS "statement_id",
  j1."period"::text AS "period",
  j1."computation_version" AS "computation_version",
  j1."status"::text AS "statement_status",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  t."label"::text AS "label",
  t."type"::text AS "type",
  (CASE WHEN left(t."label", 19) = 'Retenue à la source' THEN 'WITHHOLDING_TAX' WHEN left(t."label", 26) = 'Dépôt de garantie conservé' THEN 'DEPOSIT_RETAINED' WHEN t."type" = 'RENT_COLLECTED' THEN 'RENT_COLLECTED' WHEN t."type" = 'EXPENSE_DEDUCTED' THEN 'EXPENSE_DEDUCTED' WHEN t."type" = 'MANAGEMENT_FEE' THEN 'MANAGEMENT_FEE' WHEN t."type" = 'MANAGEMENT_FEE_VAT' THEN 'MANAGEMENT_FEE_VAT' WHEN t."type" = 'ADVANCE' THEN 'ADVANCE' WHEN t."type" = 'OTHER' THEN 'OTHER' END)::text AS "nature",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  (CASE WHEN t."type" = 'RENT_COLLECTED' THEN t."amount" * 1 WHEN t."type" IN ('MANAGEMENT_FEE', 'MANAGEMENT_FEE_VAT') THEN t."amount" * (-1) WHEN t."type" IN ('EXPENSE_DEDUCTED', 'ADVANCE') THEN t."amount" * (-1) WHEN left(t."label", 19) = 'Retenue à la source' THEN t."amount" * (-1) WHEN left(t."label", 26) = 'Dépôt de garantie conservé' THEN t."amount" * 1 END) AS "signed_amount"
FROM public."owner_statement_items" t
LEFT JOIN public."owner_statements" j1 ON j1."id" = t."statement_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."owner_statements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."owner_contact_id"::text AS "owner_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j1."first_name")::text), ''), nullif(btrim((j1."last_name")::text), '')), '')::text AS "owner_name",
  t."period"::text AS "period",
  t."computation_version" AS "computation_version",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."total_revenue" AS "total_revenue",
  t."total_expenses" AS "total_expenses",
  t."net_amount" AS "net_amount",
  t."total_rent_due" AS "total_rent_due",
  t."total_arrears" AS "total_arrears",
  t."total_management_fees" AS "management_fees",
  t."total_management_fees_vat" AS "management_fees_vat",
  t."sent_at" AS "sent_at",
  t."paid_at" AS "paid_at"
FROM public."owner_statements" t
LEFT JOIN public."crm_contacts" j1 ON j1."id" = t."owner_contact_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."partnership_distributions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."partnership_id"::text AS "partnership_id",
  j1."label"::text AS "partnership_label",
  t."partnership_share_id"::text AS "share_id",
  j2."partner_name"::text AS "partner_name",
  t."rental_installment_id"::text AS "installment_id",
  j6."internal_reference"::text AS "property_reference",
  j4."status"::text AS "installment_status",
  t."period_year" AS "period_year",
  t."period_month" AS "period_month",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount"
FROM public."partnership_distributions" t
LEFT JOIN public."partnerships" j1 ON j1."id" = t."partnership_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."partnership_shares" j2 JOIN public."partnerships" j3 ON j3."id" = j2."partnership_id") ON j2."id" = t."partnership_share_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_installments" j4 ON j4."id" = t."rental_installment_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j5 ON j5."id" = j4."lease_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j6 ON j6."id" = j5."property_id" AND (j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j6."tenant_id" IS NULL AND j6."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j6."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."partnership_shares" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."partnership_id"::text AS "partnership_id",
  j1."label"::text AS "partnership_label",
  t."partner_name"::text AS "partner_name",
  t."partner_account_id"::text AS "account_id",
  t."share_percent" AS "share_percent",
  CASE WHEN j2."currency" = 'FCFA' THEN 'XOF' ELSE left(j2."currency", 12) END AS "currency",
  j2."balance" AS "account_balance",
  coalesce((SELECT sum(c1."credit") FROM public."third_party_movements" c1 LEFT JOIN public."third_party_accounts" c1_j1 ON c1_j1."id" = c1."account_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."account_id" = j2."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j1."kind" <> 'OWNER'), 0) AS "paid_out"
FROM public."partnership_shares" t
LEFT JOIN public."partnerships" j1 ON j1."id" = t."partnership_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."third_party_accounts" j2 ON j2."id" = t."partner_account_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."partnerships" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."label"::text AS "label",
  t."is_active" AS "is_active",
  coalesce((SELECT sum(c1."share_percent") FROM public."partnership_shares" c1 LEFT JOIN public."partnerships" c1_j1 ON c1_j1."id" = c1."partnership_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."partnership_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "total_share_percent",
  (100 - coalesce((SELECT sum(c2."share_percent") FROM public."partnership_shares" c2 LEFT JOIN public."partnerships" c2_j1 ON c2_j1."id" = c2."partnership_id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."partnership_id" = t."id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0)) AS "company_share_percent"
FROM public."partnerships" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."patrimony_cash_plan_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_tax_due_month" AS "property_tax_due_month",
  t."property_tax_due_day" AS "property_tax_due_day",
  j2."full_name"::text AS "updated_by_name",
  t."updated_at" AS "updated_at"
FROM public."patrimony_cash_plan_settings" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."updated_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."patrimony_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."title"::text AS "title",
  t."type"::text AS "document_type",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."asset_id"::text AS "asset_id",
  t."expires_at"::date AS "expires_at",
  t."created_at" AS "created_at"
FROM public."patrimony_documents" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."property_id" IS NOT NULL);

CREATE VIEW "assistant_read"."patrimony_scenarios" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."horizon_years" AS "horizon_years",
  t."base_scenario"::text AS "base_scenario",
  j2."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at",
  t."updated_at" AS "updated_at"
FROM public."patrimony_scenarios" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."platform_invoice_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_id"::text AS "invoice_id",
  j1."invoice_number"::text AS "invoice_number",
  t."kind"::text AS "kind",
  j1."status"::text AS "invoice_status",
  t."label"::text AS "line_label",
  t."quantity" AS "quantity",
  'XOF'::text AS "currency",
  t."unit_price" AS "unit_price",
  t."amount" AS "amount",
  t."period_start"::date AS "period_start_on",
  t."period_end"::date AS "period_end_on"
FROM public."invoice_lines" t
LEFT JOIN public."invoices" j1 ON j1."id" = t."invoice_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" = 'PLATFORM'
  AND j1."status" <> 'DRAFT';

CREATE VIEW "assistant_read"."platform_invoice_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_id"::text AS "invoice_id",
  t."method"::text AS "method",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."paid_at"::date AS "paid_on",
  t."reference"::text AS "reference"
FROM public."platform_invoice_payments" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."platform_invoices" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_number"::text AS "invoice_number",
  t."status"::text AS "status",
  t."billing_nature"::text AS "nature",
  t."issue_date"::date AS "issued_on",
  t."due_date"::date AS "due_on",
  t."period_start"::date AS "period_start_on",
  t."period_end"::date AS "period_end_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount_excl_tax" AS "amount_excl_tax",
  t."tax_amount" AS "tax_amount",
  t."tax_rate" AS "tax_rate",
  t."amount_total" AS "amount_total",
  t."paid_at" AS "paid_at",
  CASE WHEN t."payment_method"::text IN ('ONLINE', 'BANK_TRANSFER', 'MOBILE_MONEY', 'CHECK', 'CASH', 'NONE', 'COMPENSATION', 'REFUND_DUE') THEN t."payment_method"::text END AS "payment_method",
  t."payment_reference"::text AS "payment_reference",
  t."sent_at" AS "sent_at",
  t."canceled_at" AS "canceled_at",
  t."cancel_reason"::text AS "cancel_reason",
  t."credited_invoice_id"::text AS "credited_invoice_id",
  t."notes"::text AS "notes"
FROM public."invoices" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" = 'PLATFORM'
  AND t."status" <> 'DRAFT';

CREATE VIEW "assistant_read"."platform_invoices_due" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_number"::text AS "invoice_number",
  t."due_date"::date AS "due_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount_total" AS "amount_due"
FROM public."invoices" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" = 'PLATFORM'
  AND t."status" IN ('ISSUED', 'OVERDUE', 'FAILED');

CREATE VIEW "assistant_read"."progress_statements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."contract_id"::text AS "contract_id",
  j1."reference"::text AS "contract_reference",
  j1."contractor_id"::text AS "contractor_id",
  j2."full_name"::text AS "contractor_name",
  j1."site_id"::text AS "site_id",
  j3."name"::text AS "site_name",
  t."statement_date"::date AS "statement_date",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."description"::text AS "description",
  t."status"::text AS "status",
  j5."full_name"::text AS "created_by",
  j7."full_name"::text AS "validated_by",
  t."validated_at" AS "validated_at"
FROM public."progress_statements" t
LEFT JOIN public."contractor_contracts" j1 ON j1."id" = t."contract_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."contractors" j2 ON j2."id" = j1."contractor_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j3 ON j3."id" = j1."site_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."created_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."validated_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."properties" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."internal_reference"::text AS "reference",
  t."title"::text AS "title",
  t."description"::text AS "description",
  t."property_type"::text AS "property_type",
  t."ownership_type"::text AS "ownership_type",
  t."status"::text AS "status",
  t."availability"::text AS "availability",
  array_to_string(t."transaction_modes"::text[], ', ') AS "transaction_modes",
  t."furnishing_status"::text AS "furnishing_status",
  t."address"::text AS "address",
  t."location_zone"::text AS "zone",
  t."latitude" AS "latitude",
  t."longitude" AS "longitude",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."price" AS "price",
  t."fees" AS "fees",
  t."surface_area" AS "surface_area",
  t."surface_useful" AS "surface_useful",
  t."surface_terrain" AS "surface_land",
  t."rooms" AS "rooms",
  t."bedrooms" AS "bedrooms",
  t."bathrooms" AS "bathrooms",
  t."is_published" AS "is_published",
  t."published_at" AS "published_at",
  t."quality_score" AS "quality_score",
  j2."full_name"::text AS "owner_name",
  t."container_parent_id"::text AS "parent_property_id",
  j3."internal_reference"::text AS "parent_reference",
  t."partnership_id"::text AS "partnership_id",
  t."created_at" AS "created_at",
  t."updated_at" AS "updated_at"
FROM public."properties" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."owner_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j3 ON j3."id" = t."container_parent_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE ((t."ownership_type" = 'TENANT' AND t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) OR (t."ownership_type" = 'CLIENT' AND (t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR t."tenant_id" IS NULL) AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = t."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)) OR (t."ownership_type" = 'CLIENT' AND t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND NOT EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = t."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), ''))));

CREATE VIEW "assistant_read"."property_current_values" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."internal_reference"::text AS "reference",
  t."title"::text AS "title",
  t."ownership_type"::text AS "ownership_type",
  t."status"::text AS "status",
  left(coalesce(nullif(coalesce((SELECT c1."currency" FROM public."asset_valuations" c1 WHERE c1."property_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."property_id" IS NOT NULL ORDER BY c1."valuated_at" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1), t."currency"), 'FCFA'), 'XOF'), 12) AS "currency",
  (SELECT c2."estimated_value" FROM public."asset_valuations" c2 WHERE c2."property_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."property_id" IS NOT NULL ORDER BY c2."valuated_at" DESC, c2."created_at" DESC, c2."id" DESC LIMIT 1) AS "current_value",
  (CASE WHEN t."ownership_type" = 'TENANT' AND t."status" NOT IN ('SOLD', 'ARCHIVED') AND (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND t."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."assets" c3 WHERE c3."property_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" <> 'ACTIVE')) THEN 'YES' WHEN t."status" IS NOT NULL THEN 'NO' END)::text AS "in_portfolio",
  (SELECT c4."valuated_at" FROM public."asset_valuations" c4 WHERE c4."property_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c4."property_id" IS NOT NULL ORDER BY c4."valuated_at" DESC, c4."created_at" DESC, c4."id" DESC LIMIT 1)::date AS "valued_on",
  (SELECT c5."method" FROM public."asset_valuations" c5 WHERE c5."property_id" = t."id" AND c5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c5."property_id" IS NOT NULL ORDER BY c5."valuated_at" DESC, c5."created_at" DESC, c5."id" DESC LIMIT 1)::text AS "method"
FROM public."properties" t
WHERE ((t."ownership_type" = 'TENANT' AND t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) OR (t."ownership_type" = 'CLIENT' AND (t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR t."tenant_id" IS NULL) AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = t."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)) OR (t."ownership_type" = 'CLIENT' AND t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND NOT EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = t."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), ''))));

CREATE VIEW "assistant_read"."property_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."document_type"::text AS "document_type",
  t."file_name"::text AS "file_name",
  t."file_size" AS "file_size",
  t."expiration_date"::date AS "expiration_date",
  t."grace_period_ends_at"::date AS "grace_period_ends_at",
  t."warning_sent_at" AS "warning_sent_at",
  t."is_required" AS "is_required",
  t."created_at" AS "created_at"
FROM public."property_documents" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_expenses" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  j1."ownership_type"::text AS "property_ownership",
  t."category"::text AS "category",
  t."label"::text AS "label",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."paid_at"::date AS "paid_at",
  t."is_capitalized" AS "is_capitalized",
  t."payment_method"::text AS "payment_method",
  t."agency_is_buyer" AS "agency_is_buyer",
  t."supplier_name"::text AS "supplier_name",
  t."recurrence"::text AS "recurrence",
  t."recurrence_end_date"::date AS "recurrence_end_date",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."property_expenses" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_holdings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."entity_id"::text AS "entity_id",
  j1."name"::text AS "entity_name",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  j2."title"::text AS "property_title",
  t."asset_id"::text AS "asset_id",
  j3."name"::text AS "asset_name",
  t."share_percent" AS "share_percent",
  t."effective_from"::date AS "effective_from",
  t."notes"::text AS "notes"
FROM public."property_holdings" t
LEFT JOIN public."holding_entities" j1 ON j1."id" = t."entity_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."assets" j3 ON j3."id" = t."asset_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."property_loans" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  j1."ownership_type"::text AS "property_ownership",
  t."asset_id"::text AS "asset_id",
  t."lender"::text AS "lender",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."capital_amount" AS "capital_amount",
  t."remaining_capital" AS "remaining_capital",
  t."interest_rate" AS "interest_rate",
  t."monthly_payment" AS "monthly_payment",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."status"::text AS "status",
  t."created_at" AS "created_at"
FROM public."property_loans" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('PATRIMOINE_PERSONAL_VIEW' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR t."property_id" IS NOT NULL);

CREATE VIEW "assistant_read"."property_mandates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j3."full_name"::text AS "owner_name",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."is_active" AS "is_active",
  t."revoked_at" AS "revoked_at",
  j5."full_name"::text AS "revoked_by_name",
  t."signed_at" AS "signed_at",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."property_mandates" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."owner_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."revoked_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_media" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."media_type"::text AS "media_type",
  t."file_name"::text AS "file_name",
  t."is_primary" AS "is_primary",
  t."display_order" AS "display_order",
  t."created_at" AS "created_at"
FROM public."property_media" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_ownership_shares" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."owner_client_id"::text AS "owner_client_id",
  coalesce(nullif(btrim(j3."full_name"), ''), CASE WHEN j4."contact_type" = 'COMPANY' THEN nullif(btrim(j4."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j4."first_name"), ''), nullif(btrim(j4."last_name"), '')), '') END)::text AS "owner_name",
  t."share_percent" AS "share_percent"
FROM public."property_ownership_shares" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j2 ON j2."id" = t."owner_client_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j3 ON j3."id" = j2."user_id"
LEFT JOIN public."crm_contacts" j4 ON j4."id" = (j2."details" ->> 'crmContactId') AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_quality_scores" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  t."score" AS "score",
  t."calculated_at" AS "calculated_at"
FROM public."property_quality_scores" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND ((j1."ownership_type" = 'TENANT' AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) OR (j1."ownership_type" = 'CLIENT' AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR j1."tenant_id" IS NULL) AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)) OR (j1."ownership_type" = 'CLIENT' AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND NOT EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), ''))))
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_status_history" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."previous_status"::text AS "previous_status",
  t."new_status"::text AS "new_status",
  j3."full_name"::text AS "changed_by_name",
  t."notes"::text AS "notes",
  t."created_at" AS "changed_at"
FROM public."property_status_history" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."changed_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_tax_profiles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."country"::text AS "country",
  t."built_status"::text AS "built_status",
  t."occupancy"::text AS "occupancy",
  'XOF'::text AS "currency",
  t."declared_rental_value" AS "declared_rental_value",
  t."exempt_until_year" AS "exempt_until_year",
  t."exemption_reason"::text AS "exemption_reason",
  t."notes"::text AS "notes",
  t."updated_at" AS "updated_at"
FROM public."property_tax_profiles" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_visit_collaborators" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."visit_id"::text AS "visit_id",
  j1."scheduled_at" AS "scheduled_at",
  t."user_id"::text AS "user_id",
  j3."full_name"::text AS "member_name"
FROM public."property_visit_collaborators" t
LEFT JOIN public."property_visits" j1 ON j1."id" = t."visit_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_visits" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j2."first_name")::text), ''), nullif(btrim((j2."last_name")::text), '')), '')::text AS "contact_name",
  j2."legal_name"::text AS "contact_company",
  t."deal_id"::text AS "deal_id",
  t."visit_type"::text AS "visit_type",
  t."goal"::text AS "goal",
  t."status"::text AS "status",
  t."scheduled_at" AS "scheduled_at",
  t."duration" AS "duration_minutes",
  t."location"::text AS "location",
  t."assigned_to_user_id"::text AS "assigned_to_user_id",
  j4."full_name"::text AS "assigned_to_name",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."property_visits" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."crm_contacts" j2 ON j2."id" = t."contact_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."assigned_to_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."property_yield_assumptions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."years" AS "years",
  (t."value_growth_rate" * 100) AS "value_growth_rate",
  (t."rent_growth_rate" * 100) AS "rent_growth_rate",
  (t."expense_growth_rate" * 100) AS "expense_growth_rate",
  (t."vacancy_rate" * 100) AS "vacancy_rate",
  t."updated_at" AS "updated_at"
FROM public."property_yield_assumptions" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."purchase_order_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."order_id"::text AS "order_id",
  j1."reference"::text AS "order_reference",
  j1."status"::text AS "order_status",
  j1."order_date"::date AS "order_date",
  j1."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  j3."name"::text AS "supplier_name",
  t."cost_category_id"::text AS "cost_category_id",
  j4."label"::text AS "cost_category_label",
  t."label"::text AS "label",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."quantity" AS "quantity",
  t."unit_price" AS "unit_price"
FROM public."purchase_order_lines" t
LEFT JOIN public."purchase_orders" j1 ON j1."id" = t."order_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = j1."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."suppliers" j3 ON j3."id" = j1."supplier_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j4 ON j4."id" = t."cost_category_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."purchase_orders" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."reference"::text AS "reference",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."supplier_id"::text AS "supplier_id",
  j2."name"::text AS "supplier_name",
  t."order_date"::date AS "order_date",
  t."status"::text AS "status",
  j4."full_name"::text AS "created_by",
  j6."full_name"::text AS "issued_by",
  t."issued_at" AS "issued_at",
  t."cancelled_at" AS "cancelled_at",
  t."cancellation_reason"::text AS "cancellation_reason",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  coalesce((SELECT sum(c1."amount") FROM public."purchase_order_lines" c1 LEFT JOIN public."purchase_orders" c1_j1 ON c1_j1."id" = c1."order_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."order_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "total_amount",
  coalesce((SELECT sum(c2."amount") FROM public."supplier_invoices" c2 WHERE c2."purchase_order_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'VALIDATED'), 0) AS "invoiced_amount",
  greatest(0, (coalesce((SELECT sum(c3."amount") FROM public."purchase_order_lines" c3 LEFT JOIN public."purchase_orders" c3_j1 ON c3_j1."id" = c3."order_id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c3."order_id" = t."id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) - coalesce((SELECT sum(c4."amount") FROM public."supplier_invoices" c4 WHERE c4."purchase_order_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c4."status" = 'VALIDATED'), 0))) AS "remaining_amount"
FROM public."purchase_orders" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."suppliers" j2 ON j2."id" = t."supplier_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."issued_by_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_allocations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."payment_id"::text AS "payment_id",
  j1."status"::text AS "payment_status",
  t."installment_id"::text AS "installment_id",
  j3."lease_number"::text AS "lease_number",
  j2."period_year" AS "period_year",
  j2."period_month" AS "period_month",
  (CASE WHEN j2."status" = 'CANCELED' THEN 'CANCELED' WHEN (j2."amount_rent" + j2."amount_service" + j2."amount_other_fees" + j2."penalty_amount") > 0 AND j2."amount_paid" >= (j2."amount_rent" + j2."amount_service" + j2."amount_other_fees" + j2."penalty_amount") THEN 'PAID' WHEN j2."amount_paid" > 0 THEN 'PARTIAL' WHEN j2."due_date"::date < (now() AT TIME ZONE 'UTC')::date THEN 'OVERDUE' WHEN j2."status" = 'DRAFT' THEN 'DRAFT' WHEN j2."status" IS NOT NULL THEN 'DUE' END)::text AS "installment_status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."created_at" AS "created_at"
FROM public."rental_payment_allocations" t
LEFT JOIN public."rental_payments" j1 ON j1."id" = t."payment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_installments" j2 ON j2."id" = t."installment_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j3 ON j3."id" = j2."lease_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_co_renters" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  t."renter_client_id"::text AS "renter_client_id",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."created_at" AS "created_at"
FROM public."rental_lease_co_renters" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = t."renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_deposit_movements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."deposit_id"::text AS "deposit_id",
  j1."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number",
  j3."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j5."full_name"), ''), CASE WHEN j6."contact_type" = 'COMPANY' THEN nullif(btrim(j6."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j6."first_name"), ''), nullif(btrim(j6."last_name"), '')), '') END)::text AS "renter_name",
  t."type"::text AS "movement_type",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  (CASE WHEN t."type" IN ('COLLECT', 'ADJUSTMENT') THEN t."amount" * 1 WHEN t."type" IN ('REFUND', 'FORFEIT') THEN t."amount" * (-1) WHEN t."type" IN ('HOLD', 'RELEASE') THEN t."amount" * 0 END) AS "signed_amount",
  t."payment_id"::text AS "payment_id",
  t."installment_id"::text AS "installment_id",
  t."created_at" AS "created_at"
FROM public."rental_deposit_movements" t
LEFT JOIN public."rental_security_deposits" j1 ON j1."id" = t."deposit_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = j1."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j3 ON j3."id" = j2."property_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j4 ON j4."id" = j2."primary_renter_client_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j5 ON j5."id" = j4."user_id"
LEFT JOIN public."crm_contacts" j6 ON j6."id" = (j4."details" ->> 'crmContactId') AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_deposits" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."target_amount" AS "target_amount",
  t."collected_amount" AS "collected_amount",
  t."held_amount" AS "held_amount",
  t."refunded_amount" AS "refunded_amount",
  t."forfeited_amount" AS "forfeited_amount",
  ((t."collected_amount" - t."refunded_amount") - t."forfeited_amount") AS "current_balance",
  t."created_at" AS "created_at"
FROM public."rental_security_deposits" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "document_type",
  t."status"::text AS "status",
  t."document_number"::text AS "document_number",
  t."title"::text AS "title",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  t."installment_id"::text AS "installment_id",
  t."payment_id"::text AS "payment_id",
  t."issued_at" AS "issued_at",
  t."revision" AS "revision",
  t."created_at" AS "created_at"
FROM public."rental_documents" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_inspections" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."type"::text AS "inspection_type",
  t."status"::text AS "status",
  t."inspection_date"::date AS "inspection_date",
  t."keys_count" AS "keys_count",
  t."tenant_present" AS "tenant_present",
  t."general_comment"::text AS "general_comment",
  t."finalized_at" AS "finalized_at",
  j7."full_name"::text AS "finalized_by_name"
FROM public."lease_inspections" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."finalized_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_installment_items" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."installment_id"::text AS "installment_id",
  j2."lease_number"::text AS "lease_number",
  j1."period_year" AS "period_year",
  j1."period_month" AS "period_month",
  (CASE WHEN j1."status" = 'CANCELED' THEN 'CANCELED' WHEN (j1."amount_rent" + j1."amount_service" + j1."amount_other_fees" + j1."penalty_amount") > 0 AND j1."amount_paid" >= (j1."amount_rent" + j1."amount_service" + j1."amount_other_fees" + j1."penalty_amount") THEN 'PAID' WHEN j1."amount_paid" > 0 THEN 'PARTIAL' WHEN j1."due_date"::date < (now() AT TIME ZONE 'UTC')::date THEN 'OVERDUE' WHEN j1."status" = 'DRAFT' THEN 'DRAFT' WHEN j1."status" IS NOT NULL THEN 'DUE' END)::text AS "installment_status",
  t."charge_type"::text AS "charge_type",
  t."label"::text AS "label",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount"
FROM public."rental_installment_items" t
LEFT JOIN public."rental_installments" j1 ON j1."id" = t."installment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = j1."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_installments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."period_year" AS "period_year",
  t."period_month" AS "period_month",
  t."due_date"::date AS "due_on",
  (CASE WHEN t."status" = 'CANCELED' THEN 'CANCELED' WHEN (t."amount_rent" + t."amount_service" + t."amount_other_fees" + t."penalty_amount") > 0 AND t."amount_paid" >= (t."amount_rent" + t."amount_service" + t."amount_other_fees" + t."penalty_amount") THEN 'PAID' WHEN t."amount_paid" > 0 THEN 'PARTIAL' WHEN t."due_date"::date < (now() AT TIME ZONE 'UTC')::date THEN 'OVERDUE' WHEN t."status" = 'DRAFT' THEN 'DRAFT' WHEN t."status" IS NOT NULL THEN 'DUE' END)::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  (t."amount_rent" + t."amount_service" + t."amount_other_fees" + t."penalty_amount") AS "gross_amount",
  t."amount_paid" AS "allocated_amount",
  greatest(0, ((t."amount_rent" + t."amount_service" + t."amount_other_fees" + t."penalty_amount") - t."amount_paid")) AS "outstanding_amount"
FROM public."rental_installments" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" <> 'CANCELED';

CREATE VIEW "assistant_read"."rental_lease_events" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."type"::text AS "event_type",
  t."effective_date"::date AS "effective_date",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."previous_rent" AS "previous_rent",
  t."new_rent" AS "new_rent",
  t."previous_charges" AS "previous_charges",
  t."new_charges" AS "new_charges",
  t."revision_rate" AS "revision_rate",
  t."previous_end_date"::date AS "previous_end_date",
  t."new_end_date"::date AS "new_end_date",
  t."notice_date"::date AS "notice_date",
  t."initiated_by"::text AS "initiated_by",
  t."move_out_date"::date AS "move_out_date",
  t."summary"::text AS "summary",
  j7."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."lease_events" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."created_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_leases" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_number"::text AS "lease_number",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."primary_renter_client_id"::text AS "renter_client_id",
  coalesce(nullif(btrim(j3."full_name"), ''), CASE WHEN j4."contact_type" = 'COMPANY' THEN nullif(btrim(j4."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j4."first_name"), ''), nullif(btrim(j4."last_name"), '')), '') END)::text AS "renter_name",
  t."owner_client_id"::text AS "owner_client_id",
  coalesce(nullif(btrim(j6."full_name"), ''), CASE WHEN j7."contact_type" = 'COMPANY' THEN nullif(btrim(j7."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j7."first_name"), ''), nullif(btrim(j7."last_name"), '')), '') END)::text AS "owner_name",
  t."status"::text AS "status",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."move_in_date"::date AS "move_in_date",
  t."move_out_date"::date AS "move_out_date",
  t."billing_frequency"::text AS "billing_frequency",
  t."due_day_of_month" AS "due_day_of_month",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."rent_amount" AS "rent_amount",
  (CASE WHEN t."billing_frequency" = 'MONTHLY' THEN t."rent_amount" * 1 WHEN t."billing_frequency" = 'QUARTERLY' THEN t."rent_amount" * 1 / 3 WHEN t."billing_frequency" = 'SEMIANNUAL' THEN t."rent_amount" * 1 / 6 WHEN t."billing_frequency" = 'ANNUAL' THEN t."rent_amount" * 1 / 12 END) AS "monthly_rent_amount",
  t."service_charge_amount" AS "service_charge_amount",
  (CASE WHEN t."billing_frequency" = 'MONTHLY' THEN t."service_charge_amount" * 1 WHEN t."billing_frequency" = 'QUARTERLY' THEN t."service_charge_amount" * 1 / 3 WHEN t."billing_frequency" = 'SEMIANNUAL' THEN t."service_charge_amount" * 1 / 6 WHEN t."billing_frequency" = 'ANNUAL' THEN t."service_charge_amount" * 1 / 12 END) AS "monthly_service_charge_amount",
  t."security_deposit_amount" AS "security_deposit_amount",
  t."penalty_grace_days" AS "penalty_grace_days",
  t."penalty_mode"::text AS "penalty_mode",
  t."penalty_rate" AS "penalty_rate",
  t."penalty_fixed_amount" AS "penalty_fixed_amount",
  t."penalty_cap_amount" AS "penalty_cap_amount",
  t."signed_at" AS "signed_at",
  t."created_at" AS "created_at"
FROM public."rental_leases" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j2 ON j2."id" = t."primary_renter_client_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j3 ON j3."id" = j2."user_id"
LEFT JOIN public."crm_contacts" j4 ON j4."id" = (j2."details" ->> 'crmContactId') AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."tenant_clients" j5 ON j5."id" = t."owner_client_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j6 ON j6."id" = j5."user_id"
LEFT JOIN public."crm_contacts" j7 ON j7."id" = (j5."details" ->> 'crmContactId') AND j7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_management_terms" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."management_fee_mode"::text AS "fee_mode",
  t."management_fee_rate" AS "fee_rate",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."management_fee_fixed_amount" AS "fee_fixed_amount",
  t."management_fee_base"::text AS "fee_base",
  j7."full_name"::text AS "agent_name",
  t."updated_at" AS "updated_at"
FROM public."lease_management_terms" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."agent_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_online_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."payment_id"::text AS "payment_id",
  j1."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number",
  j3."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j5."full_name"), ''), CASE WHEN j6."contact_type" = 'COMPANY' THEN nullif(btrim(j6."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j6."first_name"), ''), nullif(btrim(j6."last_name"), '')), '') END)::text AS "renter_name",
  t."mode"::text AS "mode",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."received_amount" AS "received_amount",
  t."provider_fees" AS "provider_fees",
  t."review_kind"::text AS "review_kind",
  t."resolution"::text AS "resolution",
  t."resolved_at" AS "resolved_at",
  t."created_at" AS "created_at",
  t."completed_at" AS "completed_at"
FROM public."online_payment_checkouts" t
LEFT JOIN public."rental_payments" j1 ON j1."id" = t."payment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = j1."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j3 ON j3."id" = j2."property_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j4 ON j4."id" = j2."primary_renter_client_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j5 ON j5."id" = j4."user_id"
LEFT JOIN public."crm_contacts" j6 ON j6."id" = (j4."details" ->> 'crmContactId') AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_payment_declarations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."installment_id"::text AS "installment_id",
  t."declared_by"::text AS "declarer_client_id",
  coalesce(nullif(btrim(j7."full_name"), ''), CASE WHEN j8."contact_type" = 'COMPANY' THEN nullif(btrim(j8."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j8."first_name"), ''), nullif(btrim(j8."last_name"), '')), '') END)::text AS "declarer_name",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."accepted_amount" AS "accepted_amount",
  t."payment_date"::date AS "payment_date",
  t."payment_method"::text AS "method",
  t."mobile_operator"::text AS "mobile_operator",
  t."status"::text AS "status",
  t."reject_reason"::text AS "reject_reason",
  j10."full_name"::text AS "reviewed_by_name",
  t."reviewed_at" AS "reviewed_at",
  t."created_at" AS "created_at"
FROM public."rental_payment_declarations" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."tenant_clients" j6 ON j6."id" = t."declared_by" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j7 ON j7."id" = j6."user_id"
LEFT JOIN public."crm_contacts" j8 ON j8."id" = (j6."details" ->> 'crmContactId') AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j9 JOIN public."users" j10 ON j10."id" = j9."user_id") ON j9."user_id" = t."reviewed_by"::text AND j9."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  t."renter_client_id"::text AS "renter_client_id",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."method"::text AS "method",
  t."mm_operator"::text AS "mobile_operator",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."initiated_at" AS "initiated_at",
  t."succeeded_at" AS "succeeded_at",
  t."failed_at" AS "failed_at",
  t."canceled_at" AS "canceled_at"
FROM public."rental_payments" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = t."renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_penalties" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."installment_id"::text AS "installment_id",
  j1."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number",
  j3."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j5."full_name"), ''), CASE WHEN j6."contact_type" = 'COMPANY' THEN nullif(btrim(j6."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j6."first_name"), ''), nullif(btrim(j6."last_name"), '')), '') END)::text AS "renter_name",
  j1."period_year" AS "period_year",
  j1."period_month" AS "period_month",
  (CASE WHEN j1."status" = 'CANCELED' THEN 'CANCELED' WHEN (j1."amount_rent" + j1."amount_service" + j1."amount_other_fees" + j1."penalty_amount") > 0 AND j1."amount_paid" >= (j1."amount_rent" + j1."amount_service" + j1."amount_other_fees" + j1."penalty_amount") THEN 'PAID' WHEN j1."amount_paid" > 0 THEN 'PARTIAL' WHEN j1."due_date"::date < (now() AT TIME ZONE 'UTC')::date THEN 'OVERDUE' WHEN j1."status" = 'DRAFT' THEN 'DRAFT' WHEN j1."status" IS NOT NULL THEN 'DUE' END)::text AS "installment_status",
  t."calculated_at" AS "calculated_at",
  t."days_late" AS "days_late",
  t."mode"::text AS "mode",
  t."rate" AS "rate",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."fixed_amount" AS "fixed_amount",
  t."amount" AS "amount",
  t."calculated_amount" AS "calculated_amount",
  t."is_manual_override" AS "is_manual_override"
FROM public."rental_penalties" t
LEFT JOIN public."rental_installments" j1 ON j1."id" = t."installment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = j1."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j3 ON j3."id" = j2."property_id" AND (j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j3."tenant_id" IS NULL AND j3."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j3."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j4 ON j4."id" = j2."primary_renter_client_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j5 ON j5."id" = j4."user_id"
LEFT JOIN public."crm_contacts" j6 ON j6."id" = (j4."details" ->> 'crmContactId') AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_penalty_rules" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."is_active" AS "is_active",
  t."grace_days" AS "grace_days",
  t."mode"::text AS "mode",
  t."rate" AS "rate",
  'XOF'::text AS "currency",
  t."fixed_amount" AS "fixed_amount",
  t."cap_amount" AS "cap_amount",
  t."min_balance_to_apply" AS "min_balance_to_apply",
  t."created_at" AS "created_at"
FROM public."rental_penalty_rules" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_receipts" WITH (security_barrier = true) AS
SELECT
  t."succeeded_at"::date AS "received_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."method"::text AS "method"
FROM public."rental_payments" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" = 'SUCCESS'
  AND t."succeeded_at" IS NOT NULL;

CREATE VIEW "assistant_read"."rental_refunds" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."payment_id"::text AS "payment_id",
  j2."lease_number"::text AS "lease_number",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."created_at" AS "created_at"
FROM public."rental_refunds" t
LEFT JOIN public."rental_payments" j1 ON j1."id" = t."payment_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = j1."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_reminders" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."installment_id"::text AS "installment_id",
  t."lease_id"::text AS "lease_id",
  j1."lease_number"::text AS "lease_number",
  j2."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "renter_name",
  j6."period_year" AS "period_year",
  j6."period_month" AS "period_month",
  t."level" AS "level",
  t."channel"::text AS "channel",
  t."status"::text AS "status",
  j8."full_name"::text AS "sent_by_name",
  t."sent_at" AS "sent_at"
FROM public."rental_payment_reminders" t
LEFT JOIN public."rental_leases" j1 ON j1."id" = t."lease_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j1."primary_renter_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_installments" j6 ON j6."id" = t."installment_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j7 JOIN public."users" j8 ON j8."id" = j7."user_id") ON j7."user_id" = t."sent_by"::text AND j7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."rental_withholdings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."owner_client_id"::text AS "owner_client_id",
  t."lease_id"::text AS "lease_id",
  t."property_id"::text AS "property_id",
  t."collected_at" AS "collected_at",
  t."tax_status"::text AS "tax_status",
  'XOF'::text AS "currency",
  t."base_amount" AS "base_amount",
  t."rate" AS "rate",
  t."amount" AS "amount"
FROM public."rent_withholdings" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."retention_guarantees" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."source_type"::text AS "source_type",
  t."source_id"::text AS "source_id",
  t."third_party_account_id"::text AS "third_party_account_id",
  j1."label"::text AS "third_party_name",
  t."site_id"::text AS "site_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."base_amount" AS "base_amount",
  t."rate_percent" AS "rate_percent",
  t."amount" AS "amount",
  t."planned_release_date"::date AS "planned_release_date",
  t."status"::text AS "status",
  t."released_at" AS "released_at",
  j3."full_name"::text AS "released_by",
  j5."full_name"::text AS "created_by",
  t."created_at" AS "created_at"
FROM public."retention_guarantees" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."third_party_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."released_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."created_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."salary_notes" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."employee_id"::text AS "employee_id",
  j1."full_name"::text AS "employee_name",
  t."period_year" AS "period_year",
  t."period_month" AS "period_month",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."status"::text AS "status",
  t."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  j3."label"::text AS "cost_category",
  t."validated_at" AS "validated_at"
FROM public."salary_notes" t
LEFT JOIN public."employees" j1 ON j1."id" = t."employee_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = t."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j3 ON j3."id" = t."cost_category_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."salary_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."employee_id"::text AS "employee_id",
  j1."full_name"::text AS "employee_name",
  t."payment_date"::date AS "paid_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."status"::text AS "status",
  t."treasury_account_id"::text AS "treasury_account_id",
  j2."label"::text AS "treasury_account",
  t."validated_at" AS "validated_at"
FROM public."salary_payments" t
LEFT JOIN public."employees" j1 ON j1."id" = t."employee_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."treasury_accounts" j2 ON j2."id" = t."treasury_account_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_agreements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."offer_id"::text AS "offer_id",
  t."mandate_id"::text AS "mandate_id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  coalesce(nullif(btrim(j4."full_name"), ''), CASE WHEN j5."contact_type" = 'COMPANY' THEN nullif(btrim(j5."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j5."first_name"), ''), nullif(btrim(j5."last_name"), '')), '') END)::text AS "seller_name",
  nullif(concat_ws(' ', nullif(btrim((j7."first_name")::text), ''), nullif(btrim((j7."last_name")::text), '')), '')::text AS "buyer_name",
  j7."legal_name"::text AS "buyer_company",
  t."status"::text AS "status",
  'XOF'::text AS "currency",
  t."price" AS "price",
  t."deposit_amount" AS "deposit_amount",
  t."deposit_holder"::text AS "deposit_holder",
  t."notary_name"::text AS "notary_name",
  t."signed_at"::date AS "signed_at",
  t."expected_deed_date"::date AS "expected_deed_date",
  t."deed_date"::date AS "deed_date",
  t."cancelled_at" AS "cancelled_at",
  t."cancel_reason"::text AS "cancel_reason",
  t."created_at" AS "created_at"
FROM public."sale_agreements" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."sale_mandates" j2 ON j2."id" = t."mandate_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."tenant_clients" j3 ON j3."id" = j2."seller_client_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j4 ON j4."id" = j3."user_id"
LEFT JOIN public."crm_contacts" j5 ON j5."id" = (j3."details" ->> 'crmContactId') AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."sale_offers" j6 ON j6."id" = t."offer_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j7 ON j7."id" = j6."buyer_contact_id" AND j7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_commission_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."commission_id"::text AS "commission_id",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."paid_at" AS "paid_at",
  t."payment_method"::text AS "payment_method",
  t."reference"::text AS "reference",
  t."status"::text AS "status",
  t."voided_at" AS "voided_at",
  t."void_reason"::text AS "void_reason",
  j2."full_name"::text AS "created_by_name"
FROM public."sale_commission_payments" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_commissions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."agreement_id"::text AS "agreement_id",
  t."mandate_id"::text AS "mandate_id",
  j2."internal_reference"::text AS "property_reference",
  t."payer"::text AS "payer",
  t."status"::text AS "status",
  'XOF'::text AS "currency",
  t."base_amount" AS "base_amount",
  t."amount_excl_tax" AS "amount_excl_tax",
  t."vat_rate" AS "vat_rate",
  t."vat_amount" AS "vat_amount",
  t."amount_incl_tax" AS "amount_incl_tax",
  coalesce((SELECT sum(c1."amount") FROM public."sale_commission_payments" c1 WHERE c1."commission_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'POSTED'), 0) AS "paid_amount",
  (t."amount_incl_tax" - coalesce((SELECT sum(c2."amount") FROM public."sale_commission_payments" c2 WHERE c2."commission_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'POSTED'), 0)) AS "remaining_amount",
  t."agent_user_id"::text AS "agent_user_id",
  j4."full_name"::text AS "agent_name",
  t."agent_share_percent" AS "agent_share_percent",
  t."issued_at"::date AS "issued_at"
FROM public."sale_commissions" t
LEFT JOIN public."sale_agreements" j1 ON j1."id" = t."agreement_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."agent_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_conditions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."agreement_id"::text AS "agreement_id",
  j2."internal_reference"::text AS "property_reference",
  t."label"::text AS "label",
  t."due_date"::date AS "due_date",
  t."status"::text AS "status",
  t."resolved_at" AS "resolved_at"
FROM public."sale_agreement_conditions" t
LEFT JOIN public."sale_agreements" j1 ON j1."id" = t."agreement_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_mandates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."seller_client_id"::text AS "seller_client_id",
  coalesce(nullif(btrim(j3."full_name"), ''), CASE WHEN j4."contact_type" = 'COMPANY' THEN nullif(btrim(j4."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j4."first_name"), ''), nullif(btrim(j4."last_name"), '')), '') END)::text AS "seller_name",
  t."mandate_type"::text AS "mandate_type",
  (CASE WHEN t."status" = 'ACTIVE' AND t."end_date" < (now() AT TIME ZONE 'UTC') THEN 'EXPIRED' WHEN t."status" = 'ACTIVE' THEN 'ACTIVE' WHEN t."status" = 'REVOKED' THEN 'REVOKED' WHEN t."status" = 'COMPLETED' THEN 'COMPLETED' END)::text AS "status",
  'XOF'::text AS "currency",
  t."asking_price" AS "asking_price",
  t."minimum_price" AS "minimum_price",
  t."commission_mode"::text AS "commission_mode",
  t."commission_rate" AS "commission_rate",
  t."commission_fixed_amount" AS "commission_fixed_amount",
  t."commission_payer"::text AS "commission_payer",
  t."agent_user_id"::text AS "agent_user_id",
  j6."full_name"::text AS "agent_name",
  t."agent_share_percent" AS "agent_share_percent",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."signed_at" AS "signed_at",
  t."revoked_at" AS "revoked_at",
  t."revoke_reason"::text AS "revoke_reason",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at",
  (SELECT count(1)::int FROM public."sale_offers" c1 WHERE c1."mandate_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')) AS "offers_count",
  coalesce((SELECT c2."counter_amount" FROM public."sale_offers" c2 WHERE c2."mandate_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'ACCEPTED' ORDER BY c2."created_at" DESC, c2."id" DESC LIMIT 1), (SELECT c3."amount" FROM public."sale_offers" c3 WHERE c3."mandate_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" = 'ACCEPTED' ORDER BY c3."created_at" DESC, c3."id" DESC LIMIT 1), (SELECT c4."amount" FROM public."sale_offers" c4 WHERE c4."mandate_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') ORDER BY c4."created_at" DESC, c4."id" DESC LIMIT 1)) AS "last_offer_amount"
FROM public."sale_mandates" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."tenant_clients" j2 ON j2."id" = t."seller_client_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."users" j3 ON j3."id" = j2."user_id"
LEFT JOIN public."crm_contacts" j4 ON j4."id" = (j2."details" ->> 'crmContactId') AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."agent_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_milestones" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."agreement_id"::text AS "agreement_id",
  j2."internal_reference"::text AS "property_reference",
  t."label"::text AS "label",
  t."due_date"::date AS "due_date",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."paid_at"::date AS "paid_at",
  j1."status"::text AS "agreement_status",
  t."sort_order" AS "sort_order"
FROM public."sale_payment_milestones" t
LEFT JOIN public."sale_agreements" j1 ON j1."id" = t."agreement_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."sale_offers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."mandate_id"::text AS "mandate_id",
  j2."internal_reference"::text AS "property_reference",
  t."buyer_contact_id"::text AS "buyer_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j3."first_name")::text), ''), nullif(btrim((j3."last_name")::text), '')), '')::text AS "buyer_name",
  j3."legal_name"::text AS "buyer_company",
  t."deal_id"::text AS "deal_id",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."counter_amount" AS "counter_amount",
  t."financing"::text AS "financing",
  (CASE WHEN t."status" IN ('SUBMITTED', 'COUNTERED') AND t."valid_until" < (now() AT TIME ZONE 'UTC') THEN 'EXPIRED' WHEN t."status" = 'SUBMITTED' THEN 'SUBMITTED' WHEN t."status" = 'COUNTERED' THEN 'COUNTERED' WHEN t."status" = 'ACCEPTED' THEN 'ACCEPTED' WHEN t."status" = 'REJECTED' THEN 'REJECTED' WHEN t."status" = 'WITHDRAWN' THEN 'WITHDRAWN' END)::text AS "status",
  t."conditions"::text AS "conditions",
  t."valid_until"::date AS "valid_until",
  t."decided_at" AS "decided_at",
  j5."full_name"::text AS "decided_by_name",
  t."decision_reason"::text AS "decision_reason",
  t."created_at" AS "created_at"
FROM public."sale_offers" t
LEFT JOIN public."sale_mandates" j1 ON j1."id" = t."mandate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = j1."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."crm_contacts" j3 ON j3."id" = t."buyer_contact_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."decided_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."signature_requests_leases" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."title"::text AS "title",
  t."kind"::text AS "kind",
  t."status"::text AS "status",
  t."target_id"::text AS "target_id",
  t."language"::text AS "language",
  t."sequential" AS "sequential",
  t."created_at" AS "created_at",
  t."expires_at" AS "expires_at",
  t."completed_at" AS "completed_at",
  t."canceled_at" AS "canceled_at",
  t."last_reminder_at" AS "last_reminder_at",
  j2."full_name"::text AS "created_by_name"
FROM public."signature_requests" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" IN ('LEASE_CONTRACT', 'LEASE_INSPECTION');

CREATE VIEW "assistant_read"."signature_requests_mandates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."title"::text AS "title",
  t."kind"::text AS "kind",
  t."status"::text AS "status",
  t."target_id"::text AS "target_id",
  t."language"::text AS "language",
  t."sequential" AS "sequential",
  t."created_at" AS "created_at",
  t."expires_at" AS "expires_at",
  t."completed_at" AS "completed_at",
  t."canceled_at" AS "canceled_at",
  t."last_reminder_at" AS "last_reminder_at",
  j2."full_name"::text AS "created_by_name"
FROM public."signature_requests" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" IN ('MANAGEMENT_MANDATE');

CREATE VIEW "assistant_read"."signature_requests_sales" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."title"::text AS "title",
  t."kind"::text AS "kind",
  t."status"::text AS "status",
  t."target_id"::text AS "target_id",
  t."language"::text AS "language",
  t."sequential" AS "sequential",
  t."created_at" AS "created_at",
  t."expires_at" AS "expires_at",
  t."completed_at" AS "completed_at",
  t."canceled_at" AS "canceled_at",
  t."last_reminder_at" AS "last_reminder_at",
  j2."full_name"::text AS "created_by_name"
FROM public."signature_requests" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."created_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" IN ('SALE_MANDATE', 'SALE_AGREEMENT');

CREATE VIEW "assistant_read"."signature_signers_leases" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."request_id"::text AS "request_id",
  j1."title"::text AS "document_title",
  j1."status"::text AS "request_status",
  t."full_name"::text AS "full_name",
  t."role"::text AS "role",
  t."position" AS "position",
  t."contact_id"::text AS "contact_id",
  t."channel"::text AS "channel",
  t."status"::text AS "status",
  t."opened_at" AS "opened_at",
  t."signed_at" AS "signed_at"
FROM public."signature_signers" t
LEFT JOIN public."signature_requests" j1 ON j1."id" = t."request_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" IN ('LEASE_CONTRACT', 'LEASE_INSPECTION');

CREATE VIEW "assistant_read"."signature_signers_mandates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."request_id"::text AS "request_id",
  j1."title"::text AS "document_title",
  j1."status"::text AS "request_status",
  t."full_name"::text AS "full_name",
  t."role"::text AS "role",
  t."position" AS "position",
  t."contact_id"::text AS "contact_id",
  t."channel"::text AS "channel",
  t."status"::text AS "status",
  t."opened_at" AS "opened_at",
  t."signed_at" AS "signed_at"
FROM public."signature_signers" t
LEFT JOIN public."signature_requests" j1 ON j1."id" = t."request_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" IN ('MANAGEMENT_MANDATE');

CREATE VIEW "assistant_read"."signature_signers_sales" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."request_id"::text AS "request_id",
  j1."title"::text AS "document_title",
  j1."status"::text AS "request_status",
  t."full_name"::text AS "full_name",
  t."role"::text AS "role",
  t."position" AS "position",
  t."contact_id"::text AS "contact_id",
  t."channel"::text AS "channel",
  t."status"::text AS "status",
  t."opened_at" AS "opened_at",
  t."signed_at" AS "signed_at"
FROM public."signature_signers" t
LEFT JOIN public."signature_requests" j1 ON j1."id" = t."request_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" IN ('SALE_MANDATE', 'SALE_AGREEMENT');

CREATE VIEW "assistant_read"."signature_usage" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."month"::text AS "month",
  t."used" AS "used"
FROM public."signature_usages" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_budget_alerts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."budget_id"::text AS "budget_id",
  t."threshold_percent" AS "threshold_percent",
  CASE WHEN j2."currency" = 'FCFA' THEN 'XOF' ELSE left(j2."currency", 12) END AS "currency",
  t."engaged_amount" AS "engaged_amount",
  t."budget_amount" AS "budget_amount",
  t."raised_at" AS "raised_at",
  t."acknowledged_at" AS "acknowledged_at",
  j4."full_name"::text AS "acknowledged_by"
FROM public."site_budget_alerts" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."site_budgets" j2 ON j2."id" = t."budget_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."acknowledged_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_budget_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."budget_id"::text AS "budget_id",
  j1."label"::text AS "budget_label",
  j1."status"::text AS "budget_status",
  j1."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  t."cost_category_id"::text AS "cost_category_id",
  j3."label"::text AS "cost_category_label",
  t."label"::text AS "label",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount_forecast" AS "amount_forecast",
  t."quantity" AS "quantity",
  t."unit_price" AS "unit_price"
FROM public."site_budget_lines" t
LEFT JOIN public."site_budgets" j1 ON j1."id" = t."budget_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = j1."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j3 ON j3."id" = t."cost_category_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_budgets" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."label"::text AS "label",
  t."status"::text AS "status",
  t."validated_at" AS "validated_at",
  j3."full_name"::text AS "validated_by",
  t."created_at" AS "created_at",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  coalesce((SELECT sum(c1."amount_forecast") FROM public."site_budget_lines" c1 LEFT JOIN public."site_budgets" c1_j1 ON c1_j1."id" = c1."budget_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."budget_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "initial_total"
FROM public."site_budgets" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."validated_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_lots" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."name"::text AS "name",
  t."surface_area" AS "surface_area",
  t."manual_share_percent" AS "manual_share_percent",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  t."created_at" AS "created_at"
FROM public."site_lots" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_progress_entries" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."entry_date"::date AS "entry_date",
  t."percent" AS "percent",
  t."note"::text AS "note",
  j3."full_name"::text AS "recorded_by",
  t."created_at" AS "created_at"
FROM public."site_progress_entries" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."site_progress_log" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."entry_date"::date AS "entry_date",
  t."percent" AS "percent",
  t."note"::text AS "note",
  j3."full_name"::text AS "recorded_by",
  t."created_at" AS "created_at"
FROM public."site_progress_entries" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_alert_amounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."status"::text AS "status",
  t."raised_at" AS "raised_at",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."threshold" AS "threshold"
FROM public."stock_alerts" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_alert_thresholds" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  'XOF'::text AS "currency",
  t."issue_alert_amount" AS "issue_alert_amount",
  t."count_variance_alert_amount" AS "count_variance_alert_amount",
  t."count_variance_alert_percent" AS "count_variance_alert_percent",
  t."cash_material_alert_amount" AS "cash_material_alert_amount",
  t."controls_updated_at" AS "controls_updated_at",
  j2."full_name"::text AS "controls_updated_by"
FROM public."stock_settings" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."controls_updated_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_alerts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."severity"::text AS "severity",
  t."status"::text AS "status",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."subject_type"::text AS "subject_type",
  t."subject_id"::text AS "subject_id",
  t."raised_at" AS "raised_at",
  t."acknowledged_at" AS "acknowledged_at",
  j4."full_name"::text AS "acknowledged_by",
  t."acknowledge_note"::text AS "acknowledge_note"
FROM public."stock_alerts" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = t."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."acknowledged_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_attachments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."target_type"::text AS "target_type",
  t."movement_id"::text AS "movement_id",
  t."slip_id"::text AS "slip_id",
  t."count_line_id"::text AS "count_line_id",
  t."purpose"::text AS "purpose",
  t."caption"::text AS "caption",
  t."file_name"::text AS "file_name",
  j2."full_name"::text AS "uploaded_by",
  t."created_at" AS "created_at",
  t."removed_at" AS "removed_at",
  j4."full_name"::text AS "removed_by",
  t."removal_reason"::text AS "removal_reason"
FROM public."stock_attachments" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."uploaded_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."removed_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_balance_values" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."item_id"::text AS "item_id",
  j2."reference"::text AS "item_reference",
  j2."label"::text AS "item_label",
  j2."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."quantity" AS "quantity",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."value" AS "value",
  t."updated_at" AS "updated_at"
FROM public."stock_balances" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j2 ON j2."id" = t."item_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('STOCK_COUNT_VALIDATE' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND j1."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."stock_counts" c1 WHERE c1."location_id" = j1."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'DRAFT')));

CREATE VIEW "assistant_read"."stock_balances" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."item_id"::text AS "item_id",
  j2."reference"::text AS "item_reference",
  j2."label"::text AS "item_label",
  j2."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."quantity" AS "quantity",
  t."updated_at" AS "updated_at"
FROM public."stock_balances" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j2 ON j2."id" = t."item_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('STOCK_COUNT_VALIDATE' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND j1."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."stock_counts" c1 WHERE c1."location_id" = j1."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'DRAFT')));

CREATE VIEW "assistant_read"."stock_count_line_costs" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."count_id"::text AS "count_id",
  j1."counted_at"::date AS "counted_on",
  j1."status"::text AS "count_status",
  j1."kind"::text AS "count_kind",
  j1."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."item_id"::text AS "item_id",
  j3."reference"::text AS "item_reference",
  j3."label"::text AS "item_label",
  j3."unit"::text AS "unit",
  'XOF'::text AS "currency",
  t."unit_cost_at_validation" AS "unit_cost_at_validation"
FROM public."stock_count_lines" t
LEFT JOIN public."stock_counts" j1 ON j1."id" = t."count_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = j1."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j3 ON j3."id" = t."item_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" = 'VALIDATED';

CREATE VIEW "assistant_read"."stock_count_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."count_id"::text AS "count_id",
  j1."counted_at"::date AS "counted_on",
  j1."status"::text AS "count_status",
  j1."kind"::text AS "count_kind",
  j1."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."item_id"::text AS "item_id",
  j3."reference"::text AS "item_reference",
  j3."label"::text AS "item_label",
  j3."unit"::text AS "unit",
  t."counted_quantity" AS "counted_quantity",
  j5."full_name"::text AS "counted_by",
  t."counted_at_server" AS "counted_at",
  t."counted_blind" AS "counted_blind",
  t."reason_code"::text AS "reason_code",
  t."reason"::text AS "reason",
  j7."full_name"::text AS "justified_by",
  t."justified_at" AS "justified_at",
  t."set_aside_at" AS "set_aside_at",
  j9."full_name"::text AS "set_aside_by",
  t."set_aside_reason"::text AS "set_aside_reason"
FROM public."stock_count_lines" t
LEFT JOIN public."stock_counts" j1 ON j1."id" = t."count_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = j1."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j3 ON j3."id" = t."item_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."counted_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."justified_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j8 JOIN public."users" j9 ON j9."id" = j8."user_id") ON j8."user_id" = t."set_aside_by_user_id"::text AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_count_values" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."status"::text AS "status",
  t."counted_at"::date AS "counted_on",
  'XOF'::text AS "currency",
  t."counted_value" AS "counted_value",
  t."variance_value_gross" AS "variance_value_gross",
  t."variance_value_net" AS "variance_value_net",
  t."set_aside_variance_value" AS "set_aside_variance_value"
FROM public."stock_counts" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" IN ('COUNTED', 'VALIDATED');

CREATE VIEW "assistant_read"."stock_count_variances" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."count_id"::text AS "count_id",
  j1."counted_at"::date AS "counted_on",
  j1."status"::text AS "count_status",
  j1."kind"::text AS "count_kind",
  j1."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."item_id"::text AS "item_id",
  j3."reference"::text AS "item_reference",
  j3."label"::text AS "item_label",
  j3."unit"::text AS "unit",
  t."expected_quantity" AS "expected_quantity",
  t."counted_quantity" AS "counted_quantity",
  (t."counted_quantity" - t."expected_quantity") AS "variance_quantity",
  t."reason_code"::text AS "reason_code",
  t."set_aside_at" AS "set_aside_at",
  t."movements_since_capture" AS "movements_since_capture"
FROM public."stock_count_lines" t
LEFT JOIN public."stock_counts" j1 ON j1."id" = t."count_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = j1."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j3 ON j3."id" = t."item_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" IN ('COUNTED', 'VALIDATED');

CREATE VIEW "assistant_read"."stock_counts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."kind"::text AS "kind",
  t."status"::text AS "status",
  t."source"::text AS "source",
  t."counted_at"::date AS "counted_on",
  j3."full_name"::text AS "created_by",
  t."closed_at" AS "closed_at",
  j5."full_name"::text AS "closed_by",
  t."validated_at" AS "validated_at",
  j7."full_name"::text AS "validated_by",
  t."cancelled_at" AS "cancelled_at",
  j9."full_name"::text AS "cancelled_by",
  t."cancel_reason"::text AS "cancel_reason",
  t."self_validated" AS "self_validated",
  t."self_validation_reason"::text AS "self_validation_reason"
FROM public."stock_counts" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."closed_by_user_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."validated_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j8 JOIN public."users" j9 ON j9."id" = j8."user_id") ON j8."user_id" = t."cancelled_by_user_id"::text AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_field_capture_quantities" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."received_at" AS "received_at",
  t."outcome"::text AS "outcome",
  t."item_id"::text AS "item_id",
  j1."reference"::text AS "item_reference",
  j1."label"::text AS "item_label",
  j1."unit"::text AS "unit",
  t."proposed_total" AS "proposed_total",
  t."confirmed_quantity" AS "indicated_quantity",
  t."line_quantity_after" AS "line_quantity_after",
  CASE WHEN t."merge_mode"::text IN ('ADD', 'REPLACE') THEN t."merge_mode"::text END AS "merge_mode"
FROM public."stock_field_captures" t
LEFT JOIN public."stock_items" j1 ON j1."id" = t."item_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_field_captures" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."received_at" AS "received_at",
  t."outcome"::text AS "outcome",
  t."via"::text AS "via",
  j2."full_name"::text AS "chef_name",
  t."site_id"::text AS "site_id",
  j3."name"::text AS "site_name",
  t."location_id"::text AS "location_id",
  j4."label"::text AS "location_label",
  t."item_id"::text AS "item_id",
  j5."reference"::text AS "item_reference",
  j5."label"::text AS "item_label",
  j5."unit"::text AS "unit",
  t."count_id"::text AS "count_id",
  t."count_line_id"::text AS "count_line_id",
  t."item_imposed" AS "item_imposed",
  t."confirmed_at" AS "confirmed_at",
  t."failure_reason"::text AS "failure_reason",
  t."photo_removed_at" AS "photo_removed_at",
  j7."full_name"::text AS "photo_removed_by",
  t."photo_removal_reason"::text AS "photo_removal_reason"
FROM public."stock_field_captures" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j3 ON j3."id" = t."site_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j4 ON j4."id" = t."location_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j5 ON j5."id" = t."item_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j6 JOIN public."users" j7 ON j7."id" = j6."user_id") ON j6."user_id" = t."photo_removed_by_user_id"::text AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_items" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."reference"::text AS "reference",
  t."label"::text AS "label",
  t."unit"::text AS "unit",
  t."category"::text AS "category",
  t."default_cost_category_id"::text AS "default_cost_category_id",
  j1."label"::text AS "default_cost_category_label",
  t."is_active" AS "is_active",
  t."created_at" AS "created_at"
FROM public."stock_items" t
LEFT JOIN public."cost_categories" j1 ON j1."id" = t."default_cost_category_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_location_last_counts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."label"::text AS "label",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."is_active" AS "is_active",
  (SELECT c1."id" FROM public."stock_counts" c1 WHERE c1."location_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'VALIDATED' AND c1."validated_at" IS NOT NULL ORDER BY c1."validated_at" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::text AS "last_count_id",
  (SELECT c2."counted_at" FROM public."stock_counts" c2 WHERE c2."location_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'VALIDATED' AND c2."validated_at" IS NOT NULL ORDER BY c2."validated_at" DESC, c2."created_at" DESC, c2."id" DESC LIMIT 1)::date AS "last_counted_on",
  'XOF'::text AS "currency",
  (SELECT c3."counted_value" FROM public."stock_counts" c3 WHERE c3."location_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" = 'VALIDATED' AND c3."validated_at" IS NOT NULL ORDER BY c3."validated_at" DESC, c3."created_at" DESC, c3."id" DESC LIMIT 1) AS "last_counted_value",
  (SELECT c4."variance_value_gross" FROM public."stock_counts" c4 WHERE c4."location_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c4."status" = 'VALIDATED' AND c4."validated_at" IS NOT NULL ORDER BY c4."validated_at" DESC, c4."created_at" DESC, c4."id" DESC LIMIT 1) AS "last_variance_value_gross",
  (SELECT c5."variance_value_net" FROM public."stock_counts" c5 WHERE c5."location_id" = t."id" AND c5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c5."status" = 'VALIDATED' AND c5."validated_at" IS NOT NULL ORDER BY c5."validated_at" DESC, c5."created_at" DESC, c5."id" DESC LIMIT 1) AS "last_variance_value_net"
FROM public."stock_locations" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_locations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."label"::text AS "label",
  t."site_id"::text AS "site_id",
  j1."name"::text AS "site_name",
  t."is_active" AS "is_active",
  (SELECT c1."id" FROM public."stock_counts" c1 WHERE c1."location_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'VALIDATED' AND c1."validated_at" IS NOT NULL ORDER BY c1."validated_at" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::text AS "last_count_id",
  (SELECT c2."counted_at" FROM public."stock_counts" c2 WHERE c2."location_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" = 'VALIDATED' AND c2."validated_at" IS NOT NULL ORDER BY c2."validated_at" DESC, c2."created_at" DESC, c2."id" DESC LIMIT 1)::date AS "last_counted_on"
FROM public."stock_locations" t
LEFT JOIN public."construction_sites" j1 ON j1."id" = t."site_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_movement_balances" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "movement_type",
  t."movement_date"::date AS "movement_date",
  t."item_id"::text AS "item_id",
  j2."reference"::text AS "item_reference",
  j2."label"::text AS "item_label",
  j2."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."unit_cost" AS "unit_cost",
  t."quantity_after" AS "quantity_after",
  t."value_after" AS "value_after",
  t."created_at" AS "created_at"
FROM public."stock_movements" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j2 ON j2."id" = t."item_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('STOCK_COUNT_VALIDATE' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND j1."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."stock_counts" c1 WHERE c1."location_id" = j1."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'DRAFT')));

CREATE VIEW "assistant_read"."stock_movement_levels" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "movement_type",
  t."movement_date"::date AS "movement_date",
  t."item_id"::text AS "item_id",
  j2."reference"::text AS "item_reference",
  j2."label"::text AS "item_label",
  j2."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."quantity_after" AS "quantity_after",
  t."created_at" AS "created_at"
FROM public."stock_movements" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_items" j2 ON j2."id" = t."item_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND ('STOCK_COUNT_VALIDATE' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')) OR (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND j1."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."stock_counts" c1 WHERE c1."location_id" = j1."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" = 'DRAFT')));

CREATE VIEW "assistant_read"."stock_movement_values" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "movement_type",
  t."movement_date"::date AS "movement_date",
  t."item_id"::text AS "item_id",
  j1."reference"::text AS "item_reference",
  j1."label"::text AS "item_label",
  j1."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."quantity" AS "quantity",
  (CASE WHEN t."is_decrease" = true THEN t."quantity" * (-1) WHEN t."is_decrease" = false THEN t."quantity" * 1 END) AS "signed_quantity",
  t."is_decrease" AS "is_decrease",
  t."site_id"::text AS "site_id",
  j3."name"::text AS "site_name",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."total_value" AS "total_value",
  (CASE WHEN t."is_decrease" = true THEN t."total_value" * (-1) WHEN t."is_decrease" = false THEN t."total_value" * 1 END) AS "signed_value",
  t."supplier_credit_value" AS "supplier_credit_value",
  t."valuation_source"::text AS "valuation_source",
  t."taker_id"::text AS "taker_id",
  j4."full_name"::text AS "taker_name",
  t."requested_by"::text AS "requested_by",
  j6."full_name"::text AS "created_by"
FROM public."stock_movements" t
LEFT JOIN public."stock_items" j1 ON j1."id" = t."item_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = t."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j3 ON j3."id" = t."site_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_takers" j4 ON j4."id" = t."taker_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."created_by_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_movements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."type"::text AS "movement_type",
  t."movement_date"::date AS "movement_date",
  t."item_id"::text AS "item_id",
  j1."reference"::text AS "item_reference",
  j1."label"::text AS "item_label",
  j1."unit"::text AS "unit",
  t."location_id"::text AS "location_id",
  j2."label"::text AS "location_label",
  t."quantity" AS "quantity",
  (CASE WHEN t."is_decrease" = true THEN t."quantity" * (-1) WHEN t."is_decrease" = false THEN t."quantity" * 1 END) AS "signed_quantity",
  t."is_decrease" AS "is_decrease",
  t."site_id"::text AS "site_id",
  j3."name"::text AS "site_name",
  t."cost_category_id"::text AS "cost_category_id",
  j4."label"::text AS "cost_category_label",
  t."reason_code"::text AS "reason_code",
  t."reason"::text AS "reason",
  t."supplier_invoice_id"::text AS "supplier_invoice_id",
  t."transfer_group_id"::text AS "transfer_group_id",
  t."stock_count_id"::text AS "stock_count_id",
  t."slip_id"::text AS "slip_id",
  t."created_at" AS "created_at"
FROM public."stock_movements" t
LEFT JOIN public."stock_items" j1 ON j1."id" = t."item_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."stock_locations" j2 ON j2."id" = t."location_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j3 ON j3."id" = t."site_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."cost_categories" j4 ON j4."id" = t."cost_category_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."valuation_method"::text AS "valuation_method",
  t."decided_at" AS "decided_at",
  t."decision_note"::text AS "decision_note",
  t."backdating_limit_days" AS "backdating_limit_days",
  t."require_taker" AS "require_taker"
FROM public."stock_settings" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_slip_people" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."year" AS "slip_year",
  t."number" AS "slip_number",
  t."document_date"::date AS "document_date",
  t."taker_id"::text AS "taker_id",
  j1."full_name"::text AS "taker_name",
  t."requested_by"::text AS "requested_by",
  j3."full_name"::text AS "created_by"
FROM public."stock_slips" t
LEFT JOIN public."stock_takers" j1 ON j1."id" = t."taker_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_slips" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."year" AS "slip_year",
  t."number" AS "slip_number",
  t."document_date"::date AS "document_date",
  t."location_id"::text AS "location_id",
  j1."label"::text AS "location_label",
  t."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  t."supplier_invoice_id"::text AS "supplier_invoice_id",
  t."stock_count_id"::text AS "stock_count_id",
  t."created_at" AS "created_at"
FROM public."stock_slips" t
LEFT JOIN public."stock_locations" j1 ON j1."id" = t."location_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = t."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_taker_phones" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."full_name"::text AS "full_name",
  t."phone"::text AS "phone"
FROM public."stock_takers" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_takers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."full_name"::text AS "full_name",
  t."team_or_company"::text AS "team_or_company",
  t."employee_id"::text AS "employee_id",
  j1."full_name"::text AS "employee_name",
  t."contractor_id"::text AS "contractor_id",
  j2."full_name"::text AS "contractor_name",
  t."is_active" AS "is_active",
  t."created_at" AS "created_at"
FROM public."stock_takers" t
LEFT JOIN public."employees" j1 ON j1."id" = t."employee_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."contractors" j2 ON j2."id" = t."contractor_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."stock_whatsapp_usage" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."month"::text AS "month",
  t."used" AS "used",
  t."quota_reached_at" AS "quota_reached_at"
FROM public."stock_whatsapp_usages" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."subscription_checkouts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_id"::text AS "invoice_id",
  t."status"::text AS "status",
  t."mode"::text AS "mode",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."created_at" AS "created_at",
  t."completed_at" AS "completed_at"
FROM public."platform_payment_checkouts" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."subscription_items" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."subscription_id"::text AS "subscription_id",
  j1."name"::text AS "item_name",
  j1."code"::text AS "item_code",
  t."quantity" AS "quantity",
  'XOF'::text AS "currency",
  t."unit_monthly_price" AS "unit_monthly_price",
  t."unit_setup_price" AS "unit_setup_price",
  t."discount_percent" AS "discount_percent",
  t."status"::text AS "status",
  t."starts_at" AS "starts_at",
  t."ends_at" AS "ends_at"
FROM public."subscription_items" t
LEFT JOIN public."catalog_items" j1 ON j1."id" = t."catalog_item_id"
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."subscription_requests" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."catalog_code"::text AS "catalog_code",
  t."quantity" AS "quantity",
  t."message"::text AS "message",
  t."status"::text AS "status",
  t."requested_by_user_id"::text AS "requested_by_user_id",
  j2."full_name"::text AS "requested_by_name",
  t."created_at" AS "created_at",
  t."handled_at" AS "handled_at",
  t."handled_note"::text AS "handled_note"
FROM public."subscription_extension_requests" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."requested_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."subscriptions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."status"::text AS "status",
  t."billingCycle"::text AS "billing_cycle",
  t."start_at" AS "started_at",
  t."current_period_start" AS "period_start_at",
  t."current_period_end" AS "period_end_at",
  t."trial_ends_at" AS "trial_ends_at",
  t."past_due_at" AS "past_due_at",
  t."grace_days" AS "grace_days",
  t."quota_policy"::text AS "quota_policy",
  t."combo_discount_percent" AS "combo_discount_percent",
  t."next_billing_at" AS "next_billing_at",
  t."cancel_at" AS "cancel_at",
  t."canceled_at" AS "canceled_at",
  t."manual_read_only_at" AS "read_only_since",
  t."manual_read_only_reason"::text AS "read_only_reason"
FROM public."subscriptions" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."supplier_invoice_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_id"::text AS "invoice_id",
  j1."reference"::text AS "invoice_reference",
  j2."name"::text AS "supplier_name",
  j1."status"::text AS "invoice_status",
  j1."invoice_date"::date AS "invoice_date",
  t."label"::text AS "label",
  t."quantity" AS "quantity",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."unit_price" AS "unit_price",
  t."amount" AS "amount"
FROM public."supplier_invoice_lines" t
LEFT JOIN public."supplier_invoices" j1 ON j1."id" = t."invoice_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."suppliers" j2 ON j2."id" = j1."supplier_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."supplier_invoices" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."reference"::text AS "reference",
  t."supplier_id"::text AS "supplier_id",
  j1."name"::text AS "supplier_name",
  t."site_id"::text AS "site_id",
  j2."name"::text AS "site_name",
  t."purchase_order_id"::text AS "purchase_order_id",
  t."invoice_date"::date AS "invoice_date",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  coalesce((SELECT sum(c1."amount") FROM public."supplier_payment_allocations" c1 LEFT JOIN public."supplier_payments" c1_j1 ON c1_j1."id" = c1."payment_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."journal_entries" c1_j2 ON c1_j2."id" = c1_j1."journal_entry_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."invoice_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j1."validated_at" IS NOT NULL AND (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND c1_j2."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."journal_entries" c2 WHERE c2."voided_by_entry_id" = c1_j2."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')))), 0) AS "paid_amount",
  greatest(0, (t."amount" - coalesce((SELECT sum(c3."amount") FROM public."supplier_payment_allocations" c3 LEFT JOIN public."supplier_payments" c3_j1 ON c3_j1."id" = c3."payment_id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."journal_entries" c3_j2 ON c3_j2."id" = c3_j1."journal_entry_id" AND c3_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c3."invoice_id" = t."id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3_j1."validated_at" IS NOT NULL AND (nullif(current_setting('immotopia.assistant_tenant', true), '') IS NOT NULL AND c3_j2."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."journal_entries" c4 WHERE c4."voided_by_entry_id" = c3_j2."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')))), 0))) AS "outstanding_before_retention",
  t."status"::text AS "status",
  t."validated_at" AS "validated_at",
  j4."full_name"::text AS "created_by_name"
FROM public."supplier_invoices" t
LEFT JOIN public."suppliers" j1 ON j1."id" = t."supplier_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."construction_sites" j2 ON j2."id" = t."site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_user_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."supplier_payment_allocations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."payment_id"::text AS "payment_id",
  t."invoice_id"::text AS "invoice_id",
  j1."reference"::text AS "invoice_reference",
  j2."name"::text AS "supplier_name",
  j3."payment_date"::date AS "paid_on",
  j3."validated_at" AS "payment_validated_at",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount"
FROM public."supplier_payment_allocations" t
LEFT JOIN public."supplier_invoices" j1 ON j1."id" = t."invoice_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."suppliers" j2 ON j2."id" = j1."supplier_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."supplier_payments" j3 ON j3."id" = t."payment_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."supplier_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."supplier_id"::text AS "supplier_id",
  j1."name"::text AS "supplier_name",
  t."payment_date"::date AS "paid_on",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  coalesce((SELECT sum(c1."amount") FROM public."supplier_payment_allocations" c1 LEFT JOIN public."supplier_payments" c1_j1 ON c1_j1."id" = c1."payment_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."payment_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) AS "allocated_amount",
  nullif(split_part(t."method", '@', 1), '')::text AS "method",
  t."validated_at" AS "validated_at",
  j3."full_name"::text AS "created_by_name"
FROM public."supplier_payments" t
LEFT JOIN public."suppliers" j1 ON j1."id" = t."supplier_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."suppliers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."kind"::text AS "kind",
  t."contact_name"::text AS "contact_name",
  t."contact_phone"::text AS "contact_phone",
  t."contact_email"::text AS "contact_email",
  t."third_party_account_id"::text AS "account_id",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  j1."balance" AS "balance",
  greatest(0, j1."balance") AS "agency_owes",
  greatest(0, (0 - j1."balance")) AS "advance_paid",
  t."is_active" AS "is_active"
FROM public."suppliers" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."third_party_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."syndic_agenda_items" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."meeting_id"::text AS "meeting_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."scheduled_at" AS "meeting_date",
  t."order_index" AS "order_index",
  t."title"::text AS "title"
FROM public."gm_agenda_items" t
LEFT JOIN (public."general_meetings" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."meeting_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_attendances" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."meeting_id"::text AS "meeting_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."scheduled_at" AS "meeting_date",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  j6."legal_name"::text AS "owner_company",
  j4."general_shares" AS "general_shares",
  t."status"::text AS "status",
  t."mode"::text AS "mode",
  t."attendee_contact_id"::text AS "attendee_contact_id",
  t."represented_by_contact_id"::text AS "representative_contact_id",
  t."recorded_by"::text AS "recorded_by"
FROM public."gm_attendances" t
LEFT JOIN (public."general_meetings" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."meeting_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j4."owner_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_budget_allocations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."budget_id"::text AS "budget_id",
  j1."label"::text AS "budget_label",
  j1."status"::text AS "budget_status",
  j1."fiscal_year" AS "fiscal_year",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  j6."legal_name"::text AS "owner_company",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."total_allocated" AS "total_allocated"
FROM public."budget_allocations" t
LEFT JOIN (public."syndicate_budgets" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."budget_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j4."owner_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_budget_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."budget_id"::text AS "budget_id",
  j1."label"::text AS "budget_label",
  j1."status"::text AS "budget_status",
  j1."fiscal_year" AS "fiscal_year",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."category"::text AS "category",
  t."description"::text AS "description",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount_forecast" AS "amount_forecast",
  t."amount_actual" AS "amount_actual",
  (t."amount_actual" + coalesce((SELECT sum(c1."amount") FROM public."incident_cost_imputations" c1 LEFT JOIN (public."syndicate_incidents" c1_j1 JOIN public."syndicates" c1_j2 ON c1_j2."id" = c1_j1."syndicate_id") ON c1_j1."id" = c1."incident_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c1_j3 ON c1_j3."id" = c1_j1."syndicate_id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."budget_line_id" = t."id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."journal_entry_id" IS NULL AND c1_j3."status" <> 'IN_LIQUIDATION'), 0)) AS "actual_total_amount",
  t."distribution_key"::text AS "distribution_key",
  t."fund_id"::text AS "fund_id",
  j4."name"::text AS "fund_name"
FROM public."budget_line_items" t
LEFT JOIN (public."syndicate_budgets" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."budget_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_funds" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."fund_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_budgets" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."fiscal_year" AS "fiscal_year",
  t."label"::text AS "label",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."total_amount" AS "total_amount",
  coalesce((SELECT sum(c1."amount_forecast") FROM public."budget_line_items" c1 LEFT JOIN (public."syndicate_budgets" c1_j1 JOIN public."syndicates" c1_j2 ON c1_j2."id" = c1_j1."syndicate_id") ON c1_j1."id" = c1."budget_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c1_j3 ON c1_j3."id" = c1_j1."syndicate_id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."budget_id" = t."id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j3."status" <> 'IN_LIQUIDATION'), 0) AS "forecast_amount",
  coalesce((SELECT sum(c2."amount_actual") FROM public."budget_line_items" c2 LEFT JOIN (public."syndicate_budgets" c2_j1 JOIN public."syndicates" c2_j2 ON c2_j2."id" = c2_j1."syndicate_id") ON c2_j1."id" = c2."budget_id" AND c2_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c2_j3 ON c2_j3."id" = c2_j1."syndicate_id" AND c2_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."budget_id" = t."id" AND c2_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2_j3."status" <> 'IN_LIQUIDATION'), 0) AS "invoiced_actual_amount",
  t."approved_at"::date AS "approved_at",
  t."approved_by_resolution_id"::text AS "resolution_id",
  j2."title"::text AS "resolution_title",
  t."created_at" AS "created_at"
FROM public."syndicate_budgets" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."gm_resolutions" j2 JOIN public."general_meetings" j3 ON j3."id" = j2."meeting_id" JOIN public."syndicates" j4 ON j4."id" = j3."syndicate_id") ON j2."id" = t."approved_by_resolution_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_allocations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."payment_id"::text AS "payment_id",
  t."charge_call_id"::text AS "charge_call_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  j1."period"::text AS "period",
  j6."paid_at" AS "paid_at",
  t."source"::text AS "source",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."created_at" AS "created_at"
FROM public."charge_payment_allocations" t
LEFT JOIN (public."charge_calls" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."charge_call_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = j1."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."charge_payments" j6 JOIN public."syndicate_lots" j7 ON j7."id" = j6."lot_id" JOIN public."syndicates" j8 ON j8."id" = j7."syndicate_id") ON j6."id" = t."payment_id" AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_call_batches" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."label"::text AS "label",
  t."period"::text AS "period",
  t."period_start"::date AS "period_start",
  t."period_end"::date AS "period_end",
  t."due_date"::date AS "due_date",
  t."batch_type"::text AS "batch_type",
  t."status"::text AS "status",
  t."allocation_method"::text AS "allocation_method",
  t."budget_id"::text AS "budget_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  (coalesce((SELECT sum(c1."amount") FROM public."charge_calls" c1 LEFT JOIN public."syndicates" c1_j1 ON c1_j1."id" = c1."syndicate_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."batch_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j1."status" <> 'IN_LIQUIDATION'), 0) + (t."total_amount" * (1 - least(1, (SELECT count(1)::int FROM public."charge_calls" c2 LEFT JOIN public."syndicates" c2_j1 ON c2_j1."id" = c2."syndicate_id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."batch_id" = t."id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2_j1."status" <> 'IN_LIQUIDATION'))))) AS "total_amount",
  (SELECT count(1)::int FROM public."charge_calls" c3 LEFT JOIN public."syndicates" c3_j1 ON c3_j1."id" = c3."syndicate_id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c3."batch_id" = t."id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3_j1."status" <> 'IN_LIQUIDATION') AS "call_count",
  t."created_at" AS "created_at"
FROM public."charge_call_batches" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_calls" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  t."batch_id"::text AS "batch_id",
  j5."label"::text AS "batch_label",
  t."fund_id"::text AS "fund_id",
  j7."name"::text AS "fund_name",
  t."period"::text AS "period",
  t."period_start"::date AS "period_start",
  t."period_end"::date AS "period_end",
  t."due_date"::date AS "due_date",
  (CASE WHEN t."status" = 'PAID' THEN 'PAID' WHEN t."due_date" < (now() AT TIME ZONE 'UTC') THEN 'OVERDUE' WHEN t."status" = 'PENDING' THEN 'PENDING' WHEN t."status" = 'PARTIAL' THEN 'PARTIAL' WHEN t."status" = 'OVERDUE' THEN 'OVERDUE' END)::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  coalesce((SELECT sum(c1."amount") FROM public."charge_payment_allocations" c1 LEFT JOIN (public."charge_calls" c1_j1 JOIN public."syndicates" c1_j2 ON c1_j2."id" = c1_j1."syndicate_id") ON c1_j1."id" = c1."charge_call_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c1_j3 ON c1_j3."id" = c1_j1."syndicate_id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."charge_call_id" = t."id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j3."status" <> 'IN_LIQUIDATION'), 0) AS "paid_amount",
  greatest(0, (t."amount" - coalesce((SELECT sum(c2."amount") FROM public."charge_payment_allocations" c2 LEFT JOIN (public."charge_calls" c2_j1 JOIN public."syndicates" c2_j2 ON c2_j2."id" = c2_j1."syndicate_id") ON c2_j1."id" = c2."charge_call_id" AND c2_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c2_j3 ON c2_j3."id" = c2_j1."syndicate_id" AND c2_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."charge_call_id" = t."id" AND c2_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2_j3."status" <> 'IN_LIQUIDATION'), 0))) AS "outstanding_amount",
  t."notice_sent_at" AS "notice_sent_at",
  t."created_at" AS "created_at"
FROM public."charge_calls" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = j2."owner_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."charge_call_batches" j5 JOIN public."syndicates" j6 ON j6."id" = j5."syndicate_id") ON j5."id" = t."batch_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_funds" j7 JOIN public."syndicates" j8 ON j8."id" = j7."syndicate_id") ON j7."id" = t."fund_id" AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j1."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  t."charge_call_id"::text AS "charge_call_id",
  t."paid_at" AS "paid_at",
  t."method"::text AS "method",
  t."reference"::text AS "reference",
  t."origin"::text AS "origin",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."unallocated_amount" AS "unallocated_amount",
  j6."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."charge_payments" t
LEFT JOIN (public."syndicate_lots" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."lot_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = j1."owner_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."created_by_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_schedule_runs" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."schedule_id"::text AS "schedule_id",
  j1."label"::text AS "schedule_label",
  j1."syndicate_id"::text AS "syndicate_id",
  j2."name"::text AS "syndicate_name",
  t."period_start"::date AS "period_start",
  t."period_end"::date AS "period_end",
  t."period_label"::text AS "period_label",
  t."status"::text AS "status",
  t."batch_id"::text AS "batch_id",
  t."calls_created" AS "calls_created",
  t."calls_covered" AS "calls_covered",
  t."notifications_sent" AS "notifications_sent",
  t."notifications_skipped" AS "notifications_skipped",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at",
  t."finished_at" AS "finished_at"
FROM public."syndic_charge_schedule_runs" t
LEFT JOIN public."syndic_charge_schedules" j1 ON j1."id" = t."schedule_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j2."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_charge_schedules" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."label"::text AS "label",
  t."frequency"::text AS "frequency",
  t."issue_day" AS "issue_day",
  t."due_offset_days" AS "due_offset_days",
  t."amount_source"::text AS "amount_source",
  t."budget_id"::text AS "budget_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."fixed_amount" AS "fixed_amount",
  t."allocation_method"::text AS "allocation_method",
  t."include_annex_lots" AS "include_annex_lots",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."active" AS "is_active",
  t."next_run_at" AS "next_run_at",
  t."last_run_at" AS "last_run_at",
  j3."full_name"::text AS "created_by_name"
FROM public."syndic_charge_schedules" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."created_by_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_chart_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."account_number"::text AS "account_number",
  t."account_name"::text AS "account_name",
  t."account_class" AS "account_class",
  t."account_type"::text AS "account_type",
  t."is_auxiliary" AS "is_auxiliary",
  t."is_active" AS "is_active"
FROM public."chart_of_accounts" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."scope" = 'SYNDICATE'
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_common_assets" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."name"::text AS "name",
  t."category"::text AS "category",
  t."last_maintenance_date"::date AS "last_maintenance_date",
  t."next_maintenance_date"::date AS "next_maintenance_date",
  t."notes"::text AS "notes"
FROM public."common_area_assets" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_contract_links" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."maintenance_contract_id"::text AS "contract_id",
  j2."nature"::text AS "contract_nature",
  j4."name"::text AS "provider_name",
  t."scope"::text AS "scope",
  t."budget_line_item_id"::text AS "budget_line_id",
  t."created_at" AS "created_at"
FROM public."syndicate_contract_links" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."maintenance_contracts" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."maintenance_contract_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j4 ON j4."id" = j2."provider_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_contracts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."provider_id"::text AS "provider_id",
  j2."name"::text AS "provider_name",
  t."nature"::text AS "nature",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."annual_amount" AS "annual_amount",
  t."renewal_alert_days" AS "renewal_alert_days"
FROM public."maintenance_contracts" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j2 ON j2."id" = t."provider_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."title"::text AS "title",
  t."type"::text AS "document_type",
  t."expires_at"::date AS "expires_at",
  t."visible_to_co_owners" AS "visible_to_co_owners",
  t."created_at" AS "created_at"
FROM public."syndicate_documents" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_fund_movements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."fund_id"::text AS "fund_id",
  j1."name"::text AS "fund_name",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."direction"::text AS "direction",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  (CASE WHEN t."direction" = 'CREDIT' THEN t."amount" * 1 WHEN t."direction" = 'DEBIT' THEN t."amount" * (-1) END) AS "signed_amount",
  t."balance_after" AS "balance_after",
  t."label"::text AS "label",
  t."source_type"::text AS "source_type",
  j5."full_name"::text AS "created_by_name",
  t."created_at" AS "created_at"
FROM public."syndicate_fund_movements" t
LEFT JOIN (public."syndicate_funds" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."fund_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."created_by_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_funds" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."name"::text AS "name",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."balance" AS "balance",
  t."updated_at" AS "updated_at",
  t."created_at" AS "created_at"
FROM public."syndicate_funds" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_incident_costs" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."incident_id"::text AS "incident_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."imputation_type"::text AS "imputation_type",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."budget_line_id"::text AS "budget_line_id",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  t."contract_id"::text AS "contract_id",
  t."notes"::text AS "notes",
  t."created_at" AS "created_at"
FROM public."incident_cost_imputations" t
LEFT JOIN (public."syndicate_incidents" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."incident_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_incidents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  t."asset_id"::text AS "asset_id",
  j4."name"::text AS "asset_name",
  t."reported_by_contact_id"::text AS "reporter_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "reporter_name",
  t."incident_type"::text AS "incident_type",
  t."urgency"::text AS "urgency",
  t."status"::text AS "status",
  t."description"::text AS "description",
  t."provider_id"::text AS "provider_id",
  j7."name"::text AS "provider_name",
  t."reported_at" AS "reported_at",
  t."resolved_at" AS "resolved_at"
FROM public."syndicate_incidents" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."common_area_assets" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."asset_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = t."reported_by_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j7 ON j7."id" = t."provider_id" AND j7."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_journal_entries" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."journal_id"::text AS "journal_id",
  j1."code"::text AS "journal_code",
  j1."syndicate_id"::text AS "syndicate_id",
  j2."name"::text AS "syndicate_name",
  t."entry_date"::date AS "entry_date",
  t."reference"::text AS "reference",
  t."description"::text AS "description",
  t."source_type"::text AS "source_type",
  t."is_locked" AS "is_locked",
  t."voided_by_entry_id"::text AS "void_linked_entry_id",
  'XOF'::text AS "currency",
  coalesce((SELECT sum(c1."debit") FROM public."journal_entry_lines" c1 LEFT JOIN public."journal_entries" c1_j1 ON c1_j1."id" = c1."entry_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."accounting_journals" c1_j2 ON c1_j2."id" = c1_j1."journal_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c1_j3 ON c1_j3."id" = c1_j2."syndicate_id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."entry_id" = t."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j2."scope" = 'SYNDICATE' AND c1_j3."status" <> 'IN_LIQUIDATION'), 0) AS "total_debit"
FROM public."journal_entries" t
LEFT JOIN public."accounting_journals" j1 ON j1."id" = t."journal_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."scope" = 'SYNDICATE'
  AND j2."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_journal_entry_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."entry_id"::text AS "entry_id",
  j1."entry_date"::date AS "entry_date",
  j1."reference"::text AS "reference",
  j1."source_type"::text AS "source_type",
  j2."code"::text AS "journal_code",
  j2."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."account_id"::text AS "account_id",
  j4."account_number"::text AS "account_number",
  j4."account_name"::text AS "account_name",
  t."label"::text AS "label",
  'XOF'::text AS "currency",
  t."debit" AS "debit",
  t."credit" AS "credit",
  t."is_lettered" AS "is_lettered",
  t."letter_ref"::text AS "letter_ref",
  t."lot_id"::text AS "lot_id",
  j5."lot_number"::text AS "lot_number"
FROM public."journal_entry_lines" t
LEFT JOIN public."journal_entries" j1 ON j1."id" = t."entry_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."accounting_journals" j2 ON j2."id" = j1."journal_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."chart_of_accounts" j4 ON j4."id" = t."account_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j5 JOIN public."syndicates" j6 ON j6."id" = j5."syndicate_id") ON j5."id" = t."lot_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j2."scope" = 'SYNDICATE'
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_journals" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."code"::text AS "code",
  t."label"::text AS "label",
  t."journal_type"::text AS "journal_type",
  t."fiscal_year" AS "fiscal_year"
FROM public."accounting_journals" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."scope" = 'SYNDICATE'
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_lot_occupancies" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lot_id"::text AS "lot_id",
  j1."lot_number"::text AS "lot_number",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."tenant_id"::text AS "renter_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "renter_name",
  j4."legal_name"::text AS "renter_company",
  t."lease_id"::text AS "lease_id",
  t."start_date"::date AS "start_date",
  t."end_date"::date AS "end_date",
  t."is_active" AS "is_active",
  t."notes"::text AS "notes"
FROM public."lot_tenant_assignments" t
LEFT JOIN (public."syndicate_lots" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."lot_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."tenant_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_maintenance_links" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  t."maintenance_request_id"::text AS "ticket_id",
  j4."title"::text AS "ticket_title",
  t."is_common_area" AS "is_common_area",
  t."cost_imputation"::text AS "cost_imputation",
  t."imputation_detail"::text AS "imputation_detail",
  t."created_at" AS "created_at"
FROM public."syndicate_maintenance_links" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."maintenance_tickets" j4 ON j4."id" = t."maintenance_request_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION'
  AND ('MAINTENANCE_ADMIN' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ',')));

CREATE VIEW "assistant_read"."syndic_mandating_agencies" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."legal_name"::text AS "legal_name",
  t."address"::text AS "address",
  t."phone"::text AS "phone",
  t."email"::text AS "email",
  t."rccm"::text AS "rccm",
  t."tax_id"::text AS "tax_number",
  t."created_at" AS "created_at"
FROM public."syndic_mandating_agencies" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."syndic_meetings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."meeting_type"::text AS "meeting_type",
  t."status"::text AS "status",
  t."scheduled_at" AS "scheduled_at",
  t."start_time" AS "start_time",
  t."end_time" AS "end_time",
  t."location"::text AS "location",
  t."quorum" AS "quorum",
  t."created_at" AS "created_at"
FROM public."general_meetings" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_online_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  t."origin"::text AS "origin",
  t."contact_id"::text AS "contact_id",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."received_amount" AS "received_amount",
  t."provider_fees" AS "provider_fees",
  t."mm_operator"::text AS "mobile_operator",
  t."review_kind"::text AS "review_kind",
  t."resolution"::text AS "resolution",
  t."resolution_note"::text AS "resolution_note",
  j6."full_name"::text AS "resolved_by_name",
  t."resolved_at" AS "resolved_at",
  t."charge_payment_id"::text AS "payment_id",
  t."created_at" AS "created_at",
  t."completed_at" AS "completed_at"
FROM public."syndic_online_checkouts" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = j2."owner_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j5 JOIN public."users" j6 ON j6."id" = j5."user_id") ON j5."user_id" = t."resolved_by_user_id"::text AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_owner_account_entries" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."account_id"::text AS "account_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  t."transaction_date"::date AS "transaction_date",
  t."type"::text AS "transaction_type",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."debit" AS "debit",
  t."credit" AS "credit",
  t."label"::text AS "label",
  t."reference"::text AS "reference"
FROM public."owner_account_transactions" t
LEFT JOIN (public."owner_accounts" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."account_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = j1."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j1."contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_owner_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."balance" AS "balance",
  t."last_updated_at" AS "updated_at",
  t."created_at" AS "created_at"
FROM public."owner_accounts" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_owner_profiles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lot_id"::text AS "lot_id",
  j1."lot_number"::text AS "lot_number",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  t."ownership_percentage" AS "ownership_percentage",
  t."owned_since"::date AS "owned_since",
  t."owned_until"::date AS "owned_until",
  t."is_active" AS "is_active",
  t."portal_access_enabled" AS "portal_access"
FROM public."lot_owner_profiles" t
LEFT JOIN (public."syndicate_lots" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."lot_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_payment_declaration_lines" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."declaration_id"::text AS "declaration_id",
  j1."status"::text AS "declaration_status",
  j1."syndicate_id"::text AS "syndicate_id",
  j2."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j3."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j5."first_name")::text), ''), nullif(btrim((j5."last_name")::text), '')), '')::text AS "owner_name",
  j5."legal_name"::text AS "owner_company",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."accepted_amount" AS "accepted_amount",
  t."charge_payment_id"::text AS "payment_id"
FROM public."syndic_payment_declaration_lines" t
LEFT JOIN public."syndic_payment_declarations" j1 ON j1."id" = t."declaration_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j3 JOIN public."syndicates" j4 ON j4."id" = j3."syndicate_id") ON j3."id" = t."lot_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j5 ON j5."id" = j3."owner_contact_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j2."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_payment_declarations" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."declared_by_contact_id"::text AS "declarer_contact_id",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."accepted_amount" AS "accepted_amount",
  t."paid_at" AS "paid_at",
  t."accepted_paid_at" AS "accepted_paid_at",
  t."transaction_reference"::text AS "transaction_reference",
  t."comment"::text AS "comment",
  t."status"::text AS "status",
  t."reject_reason"::text AS "reject_reason",
  t."review_note"::text AS "review_note",
  j3."full_name"::text AS "reviewed_by_name",
  t."reviewed_at" AS "reviewed_at",
  t."canceled_at" AS "canceled_at",
  t."created_at" AS "created_at"
FROM public."syndic_payment_declarations" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j2 JOIN public."users" j3 ON j3."id" = j2."user_id") ON j2."user_id" = t."reviewed_by_user_id"::text AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_payment_methods" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."type"::text AS "method_type",
  t."provider"::text AS "provider",
  t."label"::text AS "label",
  t."is_default" AS "is_default"
FROM public."payment_methods" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."is_active" = true
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_payment_plan_instalments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."schedule_id"::text AS "plan_id",
  j4."syndicate_id"::text AS "syndicate_id",
  j6."name"::text AS "syndicate_name",
  j1."lot_id"::text AS "lot_id",
  j7."lot_number"::text AS "lot_number",
  t."due_date"::date AS "due_date",
  CASE WHEN j4."currency" = 'FCFA' THEN 'XOF' ELSE left(j4."currency", 12) END AS "currency",
  t."amount" AS "amount"
FROM public."payment_schedule_instalments" t
LEFT JOIN (public."payment_schedules" j1 JOIN public."charge_calls" j2 ON j2."id" = j1."charge_call_id" JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j1."id" = t."schedule_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."charge_calls" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = j1."charge_call_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j6 ON j6."id" = j4."syndicate_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j7 JOIN public."syndicates" j8 ON j8."id" = j7."syndicate_id") ON j7."id" = j1."lot_id" AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j6."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_payment_plans" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."charge_call_id"::text AS "charge_call_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  j6."legal_name"::text AS "owner_company",
  j1."period"::text AS "period",
  t."agreed_at"::date AS "agreed_at",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."total_amount" AS "total_amount"
FROM public."payment_schedules" t
LEFT JOIN (public."charge_calls" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."charge_call_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j4."owner_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_penalties" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."charge_call_id"::text AS "charge_call_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  j6."legal_name"::text AS "owner_company",
  j1."period"::text AS "period",
  t."days_late" AS "days_late",
  t."penalty_rate" AS "penalty_rate",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."penalty_amount" AS "amount",
  t."applied_at" AS "applied_at",
  t."waived" AS "is_waived",
  t."waived_at" AS "waived_at",
  t."waived_reason"::text AS "waived_reason"
FROM public."late_payment_penalties" t
LEFT JOIN (public."charge_calls" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."charge_call_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j4."owner_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_provider_invoices" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."provider_id"::text AS "provider_id",
  j2."name"::text AS "provider_name",
  t."contract_id"::text AS "contract_id",
  t."incident_id"::text AS "incident_id",
  t."budget_line_item_id"::text AS "budget_line_id",
  t."fund_id"::text AS "fund_id",
  t."number"::text AS "number",
  t."label"::text AS "label",
  t."invoice_date"::date AS "invoice_date",
  t."due_date"::date AS "due_date",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount_ht" AS "amount_ht",
  t."vat_amount" AS "vat_amount",
  t."amount_ttc" AS "amount_ttc",
  t."amount_paid" AS "amount_paid",
  t."cancelled_at" AS "cancelled_at",
  t."cancel_reason"::text AS "cancel_reason",
  j4."full_name"::text AS "created_by_name"
FROM public."syndic_provider_invoices" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j2 ON j2."id" = t."provider_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j3 JOIN public."users" j4 ON j4."id" = j3."user_id") ON j3."user_id" = t."created_by_id"::text AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_provider_open_invoices" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."provider_id"::text AS "provider_id",
  j2."name"::text AS "provider_name",
  t."contract_id"::text AS "contract_id",
  t."incident_id"::text AS "incident_id",
  t."budget_line_item_id"::text AS "budget_line_id",
  t."fund_id"::text AS "fund_id",
  t."number"::text AS "number",
  t."label"::text AS "label",
  t."invoice_date"::date AS "invoice_date",
  t."due_date"::date AS "due_date",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount_ht" AS "amount_ht",
  t."vat_amount" AS "vat_amount",
  t."amount_ttc" AS "amount_ttc",
  t."amount_paid" AS "amount_paid",
  greatest(0, (t."amount_ttc" - t."amount_paid")) AS "outstanding_amount"
FROM public."syndic_provider_invoices" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j2 ON j2."id" = t."provider_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" <> 'CANCELLED'
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_provider_payments" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."invoice_id"::text AS "invoice_id",
  j1."number"::text AS "invoice_number",
  j3."name"::text AS "provider_name",
  j1."syndicate_id"::text AS "syndicate_id",
  j2."name"::text AS "syndicate_name",
  t."fund_id"::text AS "fund_id",
  t."paid_at" AS "paid_at",
  t."method"::text AS "method",
  t."reference"::text AS "reference",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."cancelled_at" AS "cancelled_at",
  t."cancel_reason"::text AS "cancel_reason",
  j5."full_name"::text AS "created_by_name"
FROM public."syndic_provider_payments" t
LEFT JOIN public."syndic_provider_invoices" j1 ON j1."id" = t."invoice_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."service_providers" j3 ON j3."id" = j1."provider_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j4 JOIN public."users" j5 ON j5."id" = j4."user_id") ON j4."user_id" = t."created_by_id"::text AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j2."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_providers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."specialty"::text AS "specialty",
  t."email"::text AS "email",
  t."phone"::text AS "phone",
  t."created_at" AS "created_at",
  'XOF'::text AS "currency",
  coalesce((SELECT sum(c1."amount_ttc") FROM public."syndic_provider_invoices" c1 LEFT JOIN public."syndicates" c1_j1 ON c1_j1."id" = c1."syndicate_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."provider_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1."status" <> 'CANCELLED' AND c1_j1."status" <> 'IN_LIQUIDATION'), 0) AS "invoiced_amount",
  coalesce((SELECT sum(c2."amount_paid") FROM public."syndic_provider_invoices" c2 LEFT JOIN public."syndicates" c2_j1 ON c2_j1."id" = c2."syndicate_id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."provider_id" = t."id" AND c2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c2."status" <> 'CANCELLED' AND c2_j1."status" <> 'IN_LIQUIDATION'), 0) AS "paid_amount",
  (coalesce((SELECT sum(c3."amount_ttc") FROM public."syndic_provider_invoices" c3 LEFT JOIN public."syndicates" c3_j1 ON c3_j1."id" = c3."syndicate_id" AND c3_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c3."provider_id" = t."id" AND c3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c3."status" <> 'CANCELLED' AND c3_j1."status" <> 'IN_LIQUIDATION'), 0) - coalesce((SELECT sum(c4."amount_paid") FROM public."syndic_provider_invoices" c4 LEFT JOIN public."syndicates" c4_j1 ON c4_j1."id" = c4."syndicate_id" AND c4_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c4."provider_id" = t."id" AND c4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c4."status" <> 'CANCELLED' AND c4_j1."status" <> 'IN_LIQUIDATION'), 0)) AS "outstanding_amount"
FROM public."service_providers" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."syndic_proxies" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."meeting_id"::text AS "meeting_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."scheduled_at" AS "meeting_date",
  t."grantor_contact_id"::text AS "grantor_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "grantor_name",
  j4."legal_name"::text AS "grantor_company",
  t."representative_contact_id"::text AS "representative_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j5."first_name")::text), ''), nullif(btrim((j5."last_name")::text), '')), '')::text AS "representative_name",
  j5."legal_name"::text AS "representative_company",
  t."created_at" AS "created_at"
FROM public."gm_proxies" t
LEFT JOIN (public."general_meetings" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."meeting_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."grantor_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j5 ON j5."id" = t."representative_contact_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_receipts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j2."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "owner_name",
  j4."legal_name"::text AS "owner_company",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j5."first_name")::text), ''), nullif(btrim((j5."last_name")::text), '')), '')::text AS "recipient_name",
  t."kind"::text AS "kind",
  t."number"::text AS "number",
  t."charge_payment_id"::text AS "payment_id",
  t."charge_call_id"::text AS "charge_call_id",
  t."period_label"::text AS "period_label",
  t."period_start"::date AS "period_start",
  t."period_end"::date AS "period_end",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."amount" AS "amount",
  t."issued_at" AS "issued_at",
  t."emailed_at" AS "emailed_at"
FROM public."syndic_charge_receipts" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j2 JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j2."id" = t."lot_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = j2."owner_contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j5 ON j5."id" = t."contact_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_reminder_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."level" AS "level",
  t."delay_days" AS "delay_days",
  t."template_subject"::text AS "subject",
  t."template_body"::text AS "message",
  t."auto_send" AS "auto_send",
  t."penalty_rate_monthly" AS "penalty_rate_monthly"
FROM public."reminder_configs" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_reminders" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."charge_call_id"::text AS "charge_call_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j4."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j6."first_name")::text), ''), nullif(btrim((j6."last_name")::text), '')), '')::text AS "owner_name",
  j6."legal_name"::text AS "owner_company",
  j1."period"::text AS "period",
  t."reminder_level" AS "level",
  t."channel"::text AS "channel",
  t."status"::text AS "status",
  t."response_action"::text AS "response_action",
  t."sent_at" AS "sent_at"
FROM public."payment_reminders" t
LEFT JOIN (public."charge_calls" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."charge_call_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = t."lot_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j6 ON j6."id" = j4."owner_contact_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_resolutions" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."meeting_id"::text AS "meeting_id",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  j1."scheduled_at" AS "meeting_date",
  t."title"::text AS "title",
  t."description"::text AS "description",
  t."majority_rule"::text AS "majority_rule",
  t."vote_status"::text AS "vote_status",
  t."result"::text AS "result",
  t."votes_for" AS "votes_for",
  t."votes_against" AS "votes_against",
  t."votes_abstain" AS "votes_abstain",
  t."shares_for" AS "shares_for",
  t."vote_opened_at" AS "vote_opened_at",
  t."vote_closed_at" AS "vote_closed_at"
FROM public."gm_resolutions" t
LEFT JOIN (public."general_meetings" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."meeting_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_tenant_profiles" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."lot_id"::text AS "lot_id",
  j1."lot_number"::text AS "lot_number",
  j1."syndicate_id"::text AS "syndicate_id",
  j3."name"::text AS "syndicate_name",
  t."contact_id"::text AS "contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "renter_name",
  j4."legal_name"::text AS "renter_company",
  t."lease_id"::text AS "lease_id",
  t."tenant_since"::date AS "tenant_since",
  t."tenant_until"::date AS "tenant_until",
  t."is_current" AS "is_current",
  t."charges_billed_to_tenant" AS "charges_billed_to_tenant"
FROM public."lot_tenant_profiles" t
LEFT JOIN (public."syndicate_lots" j1 JOIN public."syndicates" j2 ON j2."id" = j1."syndicate_id") ON j1."id" = t."lot_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j3 ON j3."id" = j1."syndicate_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."contact_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j3."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndic_votes" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."resolution_id"::text AS "resolution_id",
  j1."title"::text AS "resolution_title",
  j1."meeting_id"::text AS "meeting_id",
  j4."syndicate_id"::text AS "syndicate_id",
  j6."name"::text AS "syndicate_name",
  t."lot_id"::text AS "lot_id",
  j7."lot_number"::text AS "lot_number",
  nullif(concat_ws(' ', nullif(btrim((j9."first_name")::text), ''), nullif(btrim((j9."last_name")::text), '')), '')::text AS "owner_name",
  j9."legal_name"::text AS "owner_company",
  j7."general_shares" AS "general_shares",
  t."vote"::text AS "vote",
  t."source"::text AS "source",
  t."cast_by_contact_id"::text AS "cast_by_contact_id",
  j11."full_name"::text AS "cast_by_member_name",
  t."updated_at" AS "updated_at"
FROM public."gm_votes" t
LEFT JOIN (public."gm_resolutions" j1 JOIN public."general_meetings" j2 ON j2."id" = j1."meeting_id" JOIN public."syndicates" j3 ON j3."id" = j2."syndicate_id") ON j1."id" = t."resolution_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."general_meetings" j4 JOIN public."syndicates" j5 ON j5."id" = j4."syndicate_id") ON j4."id" = j1."meeting_id" AND j5."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."syndicates" j6 ON j6."id" = j4."syndicate_id" AND j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."syndicate_lots" j7 JOIN public."syndicates" j8 ON j8."id" = j7."syndicate_id") ON j7."id" = t."lot_id" AND j8."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j9 ON j9."id" = j7."owner_contact_id" AND j9."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN (public."memberships" j10 JOIN public."users" j11 ON j11."id" = j10."user_id") ON j10."user_id" = t."cast_by_user_id"::text AND j10."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j6."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j6."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndicate_lots" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."syndicate_id"::text AS "syndicate_id",
  j1."name"::text AS "syndicate_name",
  t."lot_number"::text AS "lot_number",
  t."lot_type"::text AS "lot_type",
  t."general_shares" AS "general_shares",
  t."special_shares" AS "special_shares",
  t."property_id"::text AS "property_id",
  j2."internal_reference"::text AS "property_reference",
  t."owner_contact_id"::text AS "owner_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j3."first_name")::text), ''), nullif(btrim((j3."last_name")::text), '')), '')::text AS "owner_name",
  j3."legal_name"::text AS "owner_company",
  t."coowner_id"::text AS "coowner_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j4."first_name")::text), ''), nullif(btrim((j4."last_name")::text), '')), '')::text AS "coowner_name",
  t."owner_since"::date AS "owner_since",
  'XOF'::text AS "currency",
  coalesce((SELECT sum(c1."unallocated_amount") FROM public."charge_payments" c1 LEFT JOIN (public."syndicate_lots" c1_j1 JOIN public."syndicates" c1_j2 ON c1_j2."id" = c1_j1."syndicate_id") ON c1_j1."id" = c1."lot_id" AND c1_j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') LEFT JOIN public."syndicates" c1_j3 ON c1_j3."id" = c1_j1."syndicate_id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."lot_id" = t."id" AND c1_j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j3."status" <> 'IN_LIQUIDATION'), 0) AS "advance_amount"
FROM public."syndicate_lots" t
LEFT JOIN public."syndicates" j1 ON j1."id" = t."syndicate_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."properties" j2 ON j2."id" = t."property_id" AND (j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j2."tenant_id" IS NULL AND j2."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j2."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."crm_contacts" j3 ON j3."id" = t."owner_contact_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j4 ON j4."id" = t."coowner_id" AND j4."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."syndicates" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."registration_no"::text AS "registration_no",
  t."address"::text AS "address",
  t."cadastral_reference"::text AS "cadastral_reference",
  t."status"::text AS "status",
  t."fiscal_year" AS "fiscal_year",
  t."total_lots" AS "total_lots",
  t."total_buildings" AS "total_buildings",
  t."total_general_shares" AS "total_general_shares",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  t."mandating_agency_id"::text AS "mandating_agency_id",
  j2."name"::text AS "mandating_agency_name",
  t."syndic_manager_id"::text AS "manager_contact_id",
  nullif(concat_ws(' ', nullif(btrim((j3."first_name")::text), ''), nullif(btrim((j3."last_name")::text), '')), '')::text AS "manager_name",
  t."created_at" AS "created_at"
FROM public."syndicates" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."syndic_mandating_agencies" j2 ON j2."tenant_id" = t."tenant_id" AND j2."id" = t."mandating_agency_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."crm_contacts" j3 ON j3."id" = t."syndic_manager_id" AND j3."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."status" <> 'IN_LIQUIDATION';

CREATE VIEW "assistant_read"."tags" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."name"::text AS "name",
  t."color"::text AS "color",
  t."created_at" AS "created_at"
FROM public."crm_tags" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."tax_remittances" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."period_label"::text AS "period_label",
  t."paid_at"::date AS "paid_on",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."treasury_account_id"::text AS "treasury_account_id",
  t."reference"::text AS "reference",
  t."status"::text AS "status",
  t."void_reason"::text AS "void_reason"
FROM public."tax_remittances" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."third_party_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."kind"::text AS "kind",
  t."label"::text AS "label",
  t."tenant_client_id"::text AS "client_id",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."balance" AS "balance",
  (SELECT c1."movement_date" FROM public."third_party_movements" c1 LEFT JOIN public."third_party_accounts" c1_j1 ON c1_j1."id" = c1."account_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."account_id" = t."id" AND c1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND c1_j1."kind" <> 'OWNER' ORDER BY c1."movement_date" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1)::date AS "last_movement_on",
  t."is_active" AS "is_active"
FROM public."third_party_accounts" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND t."kind" <> 'OWNER';

CREATE VIEW "assistant_read"."third_party_movements" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."account_id"::text AS "account_id",
  j1."label"::text AS "account_label",
  j1."kind"::text AS "kind",
  t."movement_date"::date AS "moved_on",
  t."type"::text AS "type",
  t."label"::text AS "label",
  CASE WHEN j1."currency" = 'FCFA' THEN 'XOF' ELSE left(j1."currency", 12) END AS "currency",
  t."debit" AS "debit",
  t."credit" AS "credit",
  t."balance_after" AS "balance_after",
  t."lease_id"::text AS "lease_id",
  j2."lease_number"::text AS "lease_number"
FROM public."third_party_movements" t
LEFT JOIN public."third_party_accounts" j1 ON j1."id" = t."account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
LEFT JOIN public."rental_leases" j2 ON j2."id" = t."lease_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
  AND j1."kind" <> 'OWNER';

CREATE VIEW "assistant_read"."treasury_accounts" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."label"::text AS "label",
  t."kind"::text AS "kind",
  t."account_number"::text AS "account_number",
  t."mm_operator"::text AS "mm_operator",
  t."bank_name"::text AS "bank_name",
  t."bank_account_ref"::text AS "bank_account_ref",
  'XOF'::text AS "currency",
  (coalesce((SELECT sum(c1."debit") FROM public."journal_entry_lines" c1 LEFT JOIN public."journal_entries" c1_j1 ON c1_j1."id" = c1."entry_id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c1."account_id" = j1."id" AND c1_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0) - coalesce((SELECT sum(c2."credit") FROM public."journal_entry_lines" c2 LEFT JOIN public."journal_entries" c2_j1 ON c2_j1."id" = c2."entry_id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') WHERE c2."account_id" = j1."id" AND c2_j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')), 0)) AS "balance",
  t."is_default" AS "is_default",
  t."is_active" AS "is_active"
FROM public."treasury_accounts" t
LEFT JOIN public."chart_of_accounts" j1 ON j1."id" = t."chart_of_account_id" AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."treasury_transfers" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."year" AS "year",
  t."sequence" AS "sequence",
  t."from_treasury_account_id"::text AS "from_account_id",
  t."to_treasury_account_id"::text AS "to_account_id",
  t."transferred_at"::date AS "transferred_on",
  'XOF'::text AS "currency",
  t."amount" AS "amount",
  t."reference"::text AS "reference",
  t."notes"::text AS "notes",
  t."status"::text AS "status",
  t."void_reason"::text AS "void_reason"
FROM public."treasury_transfers" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."voided_documents" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."document_type"::text AS "document_type",
  t."document_id"::text AS "document_id",
  t."reason"::text AS "reason",
  t."voided_at" AS "voided_at",
  j2."full_name"::text AS "voided_by_name"
FROM public."void_documents" t
LEFT JOIN (public."memberships" j1 JOIN public."users" j2 ON j2."id" = j1."user_id") ON j1."user_id" = t."voided_by_user_id"::text AND j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."whatsapp_notification_settings" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."notification_key"::text AS "notification_key",
  t."enabled" AS "enabled",
  t."body_override"::text AS "message",
  t."updated_at" AS "updated_at"
FROM public."whatsapp_notification_configs" t
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

CREATE VIEW "assistant_read"."work_programs" WITH (security_barrier = true) AS
SELECT
  t."id"::text AS "id",
  t."property_id"::text AS "property_id",
  j1."internal_reference"::text AS "property_reference",
  j1."title"::text AS "property_title",
  t."title"::text AS "title",
  t."description"::text AS "description",
  t."status"::text AS "status",
  CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END AS "currency",
  t."estimated_cost" AS "estimated_cost",
  t."actual_cost" AS "actual_cost",
  t."planned_date"::date AS "planned_date",
  t."completed_date"::date AS "completed_date",
  t."is_capitalized" AS "is_capitalized",
  t."construction_site_id"::text AS "construction_site_id",
  j2."name"::text AS "construction_site_name",
  t."created_at" AS "created_at"
FROM public."work_programs" t
LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND (j1."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') OR (j1."tenant_id" IS NULL AND j1."ownership_type" = 'CLIENT' AND EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = j1."id" AND m."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '') AND m."is_active" = true)))
LEFT JOIN public."construction_sites" j2 ON j2."id" = t."construction_site_id" AND j2."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '')
WHERE t."tenant_id" = nullif(current_setting('immotopia.assistant_tenant', true), '');

REVOKE ALL ON ALL TABLES IN SCHEMA "assistant_read" FROM PUBLIC;

-- Le rôle est créé par scripts/provision-assistant-reader.sql ; absent, rien n'est accordé.
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'immotopia_assistant_reader') THEN
    GRANT USAGE ON SCHEMA "assistant_read" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."accounting_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."accounting_journals" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."activities" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agency_finance_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agency_members" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agency_modules" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agency_profile" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agency_roles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."agent_commission_rates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."asset_current_values" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."asset_valuations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."assets" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."audit_events" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."billing_runs" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."budget_amendment_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."budget_amendments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."cash_sessions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."cash_vouchers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."cashier_sessions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."clients" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."construction_sites" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."construction_sites_progress_board" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contact_roles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contact_tags" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contact_target_zones" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contacts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contractor_contracts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contractor_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."contractors" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."cost_allocations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."cost_categories" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."deal_properties" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."deals" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."document_templates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."email_notification_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."employees" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."external_access_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."external_access_entities" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."external_access_grants" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."external_access_properties" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."form_field_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."form_field_unlocks" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."holding_entities" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."insurance_claim_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."insurance_claim_history" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."insurance_claims" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."insurance_policies" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."journal_entries" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."journal_entry_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."land_lease_accruals" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."land_lease_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."land_leases" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."land_regularization_steps" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."land_regularizations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_attachments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_log_entries" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_status_history" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_ticket_comments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_tickets" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."maintenance_vendors" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."management_fees" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."member_roles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."newsletter_campaigns" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."newsletter_lists" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."newsletter_recipients" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."newsletter_subscribers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."newsletter_templates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_account_movements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_management_terms" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_payouts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_portal_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_statement_items" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."owner_statements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."partnership_distributions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."partnership_shares" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."partnerships" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."patrimony_cash_plan_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."patrimony_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."patrimony_scenarios" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."platform_invoice_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."platform_invoice_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."platform_invoices" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."platform_invoices_due" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."progress_statements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."properties" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_current_values" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_expenses" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_holdings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_loans" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_mandates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_media" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_ownership_shares" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_quality_scores" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_status_history" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_tax_profiles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_visit_collaborators" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_visits" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."property_yield_assumptions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."purchase_order_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."purchase_orders" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_allocations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_co_renters" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_deposit_movements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_deposits" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_inspections" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_installment_items" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_installments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_lease_events" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_leases" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_management_terms" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_online_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_payment_declarations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_penalties" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_penalty_rules" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_receipts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_refunds" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_reminders" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."rental_withholdings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."retention_guarantees" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."salary_notes" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."salary_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_agreements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_commission_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_commissions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_conditions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_mandates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_milestones" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."sale_offers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_requests_leases" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_requests_mandates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_requests_sales" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_signers_leases" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_signers_mandates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_signers_sales" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."signature_usage" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_budget_alerts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_budget_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_budgets" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_lots" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_progress_entries" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."site_progress_log" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_alert_amounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_alert_thresholds" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_alerts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_attachments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_balance_values" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_balances" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_count_line_costs" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_count_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_count_values" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_count_variances" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_counts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_field_capture_quantities" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_field_captures" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_items" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_location_last_counts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_locations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_movement_balances" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_movement_levels" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_movement_values" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_movements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_slip_people" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_slips" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_taker_phones" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_takers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."stock_whatsapp_usage" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."subscription_checkouts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."subscription_items" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."subscription_requests" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."subscriptions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."supplier_invoice_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."supplier_invoices" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."supplier_payment_allocations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."supplier_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."suppliers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_agenda_items" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_attendances" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_budget_allocations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_budget_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_budgets" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_allocations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_call_batches" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_calls" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_schedule_runs" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_charge_schedules" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_chart_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_common_assets" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_contract_links" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_contracts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_fund_movements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_funds" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_incident_costs" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_incidents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_journal_entries" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_journal_entry_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_journals" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_lot_occupancies" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_maintenance_links" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_mandating_agencies" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_meetings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_online_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_owner_account_entries" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_owner_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_owner_profiles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_payment_declaration_lines" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_payment_declarations" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_payment_methods" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_payment_plan_instalments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_payment_plans" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_penalties" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_provider_invoices" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_provider_open_invoices" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_provider_payments" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_providers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_proxies" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_receipts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_reminder_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_reminders" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_resolutions" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_tenant_profiles" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndic_votes" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndicate_lots" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."syndicates" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."tags" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."tax_remittances" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."third_party_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."third_party_movements" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."treasury_accounts" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."treasury_transfers" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."voided_documents" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."whatsapp_notification_settings" TO "immotopia_assistant_reader";
    GRANT SELECT ON "assistant_read"."work_programs" TO "immotopia_assistant_reader";
  END IF;
END
$$;
