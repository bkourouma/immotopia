-- Généré par scripts/generate-assistant-views.ts : ne pas modifier à la main.
-- À lancer comme administrateur PostgreSQL (psql -v ON_ERROR_STOP=1) après les migrations ;
-- peut être rejoué, et doit l'être après la restauration d'une sauvegarde (elle ne garde pas les droits).
-- Puis configurer l'authentification du rôle (p. ex. \password dans psql).
-- Une vue de la liste encore absente de la base est signalée, sans échec : la
-- migration qui la crée accorde elle-même le droit de lecture.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'immotopia_assistant_reader') THEN
    CREATE ROLE immotopia_assistant_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 4;
  END IF;
END
$$;

ALTER ROLE immotopia_assistant_reader SET default_transaction_read_only = on;
ALTER ROLE immotopia_assistant_reader SET statement_timeout = '2s';
ALTER ROLE immotopia_assistant_reader SET search_path = pg_catalog;
-- Vues à totaux : le planificateur surestime leur coût et compile la requête, ce qui prend plus de 2 s à lui seul.
ALTER ROLE immotopia_assistant_reader SET jit = off;
-- Une requête explosive écrit ses tris sur le disque du serveur : ils sont plafonnés. Seul un superutilisateur
-- peut poser ce réglage ; rejoué par un autre rôle, le script garde celui déjà en place, ou prévient sans échouer.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
    WHERE r.rolname = 'immotopia_assistant_reader' AND s.setdatabase = 0
      AND 'temp_file_limit=256MB' = ANY (s.setconfig)
  ) THEN
    ALTER ROLE immotopia_assistant_reader SET temp_file_limit = '256MB';
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'temp_file_limit non posé sur immotopia_assistant_reader : rejouer ce script en superutilisateur.';
END
$$;

-- Aucune table temporaire pour ce rôle. PostgreSQL donne ce droit à PUBLIC : le retirer au rôle seul
-- ne change rien. Les autres rôles qui l'avaient par PUBLIC le reçoivent donc en leur nom d'abord ;
-- le propriétaire de la base et les superutilisateurs le gardent d'office. Seuls les rôles qui peuvent se
-- connecter à cette base sont concernés. Avant de supprimer l'un d'eux : voir RUNBOOK.md.
DO $$
DECLARE holder record;
BEGIN
  FOR holder IN
    SELECT r.rolname FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
    WHERE NOT r.rolsuper AND r.oid <> d.datdba AND r.rolname <> 'immotopia_assistant_reader'
      AND left(r.rolname, 3) <> 'pg_' AND has_database_privilege(r.oid, d.oid, 'CONNECT')
      AND has_database_privilege(r.oid, d.oid, 'TEMPORARY')
  LOOP
    EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO %I', current_database(), holder.rolname);
  END LOOP;
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, immotopia_assistant_reader', current_database());
  -- Lancé par un rôle qui n'administre pas la base, REVOKE n'est qu'un avertissement : on vérifie.
  IF has_database_privilege('immotopia_assistant_reader', current_database(), 'TEMPORARY') THEN
    RAISE EXCEPTION 'Droit TEMPORARY toujours ouvert à immotopia_assistant_reader.';
  END IF;
END
$$;

DO $$
DECLARE
  view_name text;
  allowed CONSTANT text[] := ARRAY[
    'accounting_accounts',
    'accounting_journals',
    'activities',
    'agency_finance_settings',
    'agency_members',
    'agency_modules',
    'agency_profile',
    'agency_roles',
    'agent_commission_rates',
    'asset_current_values',
    'asset_valuations',
    'assets',
    'audit_events',
    'billing_runs',
    'budget_amendment_lines',
    'budget_amendments',
    'cash_sessions',
    'cash_vouchers',
    'cashier_sessions',
    'clients',
    'construction_sites',
    'construction_sites_progress_board',
    'contact_roles',
    'contact_tags',
    'contact_target_zones',
    'contacts',
    'contractor_contracts',
    'contractor_payments',
    'contractors',
    'cost_allocations',
    'cost_categories',
    'deal_properties',
    'deals',
    'document_templates',
    'email_notification_settings',
    'employees',
    'external_access_documents',
    'external_access_entities',
    'external_access_grants',
    'external_access_properties',
    'form_field_settings',
    'form_field_unlocks',
    'holding_entities',
    'insurance_claim_documents',
    'insurance_claim_history',
    'insurance_claims',
    'insurance_policies',
    'journal_entries',
    'journal_entry_lines',
    'land_lease_accruals',
    'land_lease_payments',
    'land_leases',
    'land_regularization_steps',
    'land_regularizations',
    'maintenance_attachments',
    'maintenance_log_entries',
    'maintenance_status_history',
    'maintenance_ticket_comments',
    'maintenance_tickets',
    'maintenance_vendors',
    'management_fees',
    'member_roles',
    'newsletter_campaigns',
    'newsletter_lists',
    'newsletter_recipients',
    'newsletter_subscribers',
    'newsletter_templates',
    'owner_account_movements',
    'owner_accounts',
    'owner_management_terms',
    'owner_payouts',
    'owner_portal_settings',
    'owner_statement_items',
    'owner_statements',
    'partnership_distributions',
    'partnership_shares',
    'partnerships',
    'patrimony_cash_plan_settings',
    'patrimony_documents',
    'patrimony_scenarios',
    'platform_invoice_lines',
    'platform_invoice_payments',
    'platform_invoices',
    'platform_invoices_due',
    'progress_statements',
    'properties',
    'property_current_values',
    'property_documents',
    'property_expenses',
    'property_holdings',
    'property_loans',
    'property_mandates',
    'property_media',
    'property_ownership_shares',
    'property_quality_scores',
    'property_status_history',
    'property_tax_profiles',
    'property_visit_collaborators',
    'property_visits',
    'property_yield_assumptions',
    'purchase_order_lines',
    'purchase_orders',
    'rental_allocations',
    'rental_co_renters',
    'rental_deposit_movements',
    'rental_deposits',
    'rental_documents',
    'rental_inspections',
    'rental_installment_items',
    'rental_installments',
    'rental_lease_events',
    'rental_leases',
    'rental_management_terms',
    'rental_online_payments',
    'rental_payment_declarations',
    'rental_payments',
    'rental_penalties',
    'rental_penalty_rules',
    'rental_receipts',
    'rental_refunds',
    'rental_reminders',
    'rental_withholdings',
    'retention_guarantees',
    'salary_notes',
    'salary_payments',
    'sale_agreements',
    'sale_commission_payments',
    'sale_commissions',
    'sale_conditions',
    'sale_mandates',
    'sale_milestones',
    'sale_offers',
    'signature_requests_leases',
    'signature_requests_mandates',
    'signature_requests_sales',
    'signature_signers_leases',
    'signature_signers_mandates',
    'signature_signers_sales',
    'signature_usage',
    'site_budget_alerts',
    'site_budget_lines',
    'site_budgets',
    'site_lots',
    'site_progress_entries',
    'site_progress_log',
    'stock_alert_amounts',
    'stock_alert_thresholds',
    'stock_alerts',
    'stock_attachments',
    'stock_balance_values',
    'stock_balances',
    'stock_count_line_costs',
    'stock_count_lines',
    'stock_count_values',
    'stock_count_variances',
    'stock_counts',
    'stock_field_capture_quantities',
    'stock_field_captures',
    'stock_items',
    'stock_location_last_counts',
    'stock_locations',
    'stock_movement_balances',
    'stock_movement_levels',
    'stock_movement_values',
    'stock_movements',
    'stock_settings',
    'stock_slip_people',
    'stock_slips',
    'stock_taker_phones',
    'stock_takers',
    'stock_whatsapp_usage',
    'subscription_checkouts',
    'subscription_items',
    'subscription_requests',
    'subscriptions',
    'supplier_invoice_lines',
    'supplier_invoices',
    'supplier_payment_allocations',
    'supplier_payments',
    'suppliers',
    'syndic_agenda_items',
    'syndic_attendances',
    'syndic_budget_allocations',
    'syndic_budget_lines',
    'syndic_budgets',
    'syndic_charge_allocations',
    'syndic_charge_call_batches',
    'syndic_charge_calls',
    'syndic_charge_payments',
    'syndic_charge_schedule_runs',
    'syndic_charge_schedules',
    'syndic_chart_accounts',
    'syndic_common_assets',
    'syndic_contract_links',
    'syndic_contracts',
    'syndic_documents',
    'syndic_fund_movements',
    'syndic_funds',
    'syndic_incident_costs',
    'syndic_incidents',
    'syndic_journal_entries',
    'syndic_journal_entry_lines',
    'syndic_journals',
    'syndic_lot_occupancies',
    'syndic_maintenance_links',
    'syndic_mandating_agencies',
    'syndic_meetings',
    'syndic_online_payments',
    'syndic_owner_account_entries',
    'syndic_owner_accounts',
    'syndic_owner_profiles',
    'syndic_payment_declaration_lines',
    'syndic_payment_declarations',
    'syndic_payment_methods',
    'syndic_payment_plan_instalments',
    'syndic_payment_plans',
    'syndic_penalties',
    'syndic_provider_invoices',
    'syndic_provider_open_invoices',
    'syndic_provider_payments',
    'syndic_providers',
    'syndic_proxies',
    'syndic_receipts',
    'syndic_reminder_settings',
    'syndic_reminders',
    'syndic_resolutions',
    'syndic_tenant_profiles',
    'syndic_votes',
    'syndicate_lots',
    'syndicates',
    'tags',
    'tax_remittances',
    'third_party_accounts',
    'third_party_movements',
    'treasury_accounts',
    'treasury_transfers',
    'voided_documents',
    'whatsapp_notification_settings',
    'work_programs'
  ];
BEGIN
  IF to_regnamespace('assistant_read') IS NULL THEN
    RAISE EXCEPTION 'Schéma assistant_read absent : appliquer d''abord les migrations.';
  END IF;
  REVOKE ALL ON ALL TABLES IN SCHEMA assistant_read FROM immotopia_assistant_reader;
  GRANT USAGE ON SCHEMA assistant_read TO immotopia_assistant_reader;
  FOREACH view_name IN ARRAY allowed LOOP
    IF EXISTS (
      SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'assistant_read' AND c.relname = view_name AND c.relkind = 'v'
    ) THEN
      EXECUTE format('GRANT SELECT ON assistant_read.%I TO immotopia_assistant_reader', view_name);
    ELSE
      RAISE WARNING 'Vue assistant_read.% absente : droit non accordé.', view_name;
    END IF;
  END LOOP;
END
$$;
