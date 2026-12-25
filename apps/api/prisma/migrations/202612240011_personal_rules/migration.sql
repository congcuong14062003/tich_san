INSERT INTO plan_entitlements(plan_code,feature,enabled,quota)
SELECT p.code,f.feature::"BillingFeature",true,
 CASE WHEN p.code='FREE' THEN CASE WHEN f.feature='SMART_COMMANDS_DAILY' THEN 5 ELSE 3 END ELSE NULL END
FROM subscription_plans p CROSS JOIN (VALUES ('BUDGETS'),('QUICK_TEMPLATES'),('SMART_COMMANDS_DAILY')) f(feature);
INSERT INTO plan_entitlements(plan_code,feature,enabled,quota)
SELECT code,'AUTO_RECURRING',code<>'FREE',NULL FROM subscription_plans;
ALTER TABLE budgets ADD CONSTRAINT budget_positive CHECK (limit_minor > 0),
 ADD CONSTRAINT budget_month CHECK (month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');
CREATE UNIQUE INDEX budgets_active_scope_key ON budgets(workspace_id,month,currency,coalesce(category_id,'00000000-0000-0000-0000-000000000000'::uuid)) WHERE NOT archived;
ALTER TABLE flow_categories ADD CONSTRAINT category_kind CHECK (kind IN ('INCOME','EXPENSE')),
 ADD CONSTRAINT category_income_kind CHECK (income_kind IN ('ACTIVE','PASSIVE','BUSINESS')),
 ADD CONSTRAINT category_jar CHECK (jar IN ('NEC','LTSS','EDUC','PLAY','FFA','GIVE'));
ALTER TABLE flow_preferences ADD CONSTRAINT financial_day CHECK (financial_day BETWEEN 1 AND 28);
ALTER TABLE routines ADD CONSTRAINT routine_amount CHECK(amount_minor>0 AND (final_amount_minor IS NULL OR final_amount_minor>0)),
 ADD CONSTRAINT routine_kind CHECK(kind IN ('INCOME','EXPENSE','TRANSFER')),
 ADD CONSTRAINT routine_frequency CHECK(frequency IN ('DAILY','WEEKLY','MONTHLY','YEARLY')),
 ADD CONSTRAINT routine_destination CHECK((kind='TRANSFER')=(destination_wallet_id IS NOT NULL)),
 ADD CONSTRAINT routine_runs_positive CHECK(remaining_runs IS NULL OR remaining_runs>=0);
ALTER TABLE quick_templates ADD CONSTRAINT template_amount CHECK(amount_minor>0),
 ADD CONSTRAINT template_kind CHECK(kind IN ('INCOME','EXPENSE')),
 ADD CONSTRAINT template_cost CHECK(business_cost_bps IS NULL OR (kind='INCOME' AND business_cost_bps BETWEEN 0 AND 10000));
ALTER TABLE wallets ADD CONSTRAINT wallet_credit_terms CHECK (
 (credit_limit_minor IS NULL OR (kind='CREDIT' AND credit_limit_minor>0 AND balance_minor>=-credit_limit_minor)) AND
 (statement_day IS NULL OR (kind='CREDIT' AND statement_day BETWEEN 1 AND 31)) AND
 (due_day IS NULL OR (kind='CREDIT' AND due_day BETWEEN 1 AND 31)) AND
 (credit_mode IS NULL OR (kind='CREDIT' AND credit_mode IN ('CARD','BNPL'))));
INSERT INTO flow_categories(id,workspace_id,name,kind,income_kind,essential,jar,archived)
SELECT gen_random_uuid(),workspace_id,category,kind::text,'ACTIVE',false,'NEC',false
FROM transactions WHERE kind IN ('INCOME','EXPENSE') AND category IS NOT NULL
GROUP BY workspace_id,category,kind;
UPDATE transactions t SET category_id=c.id FROM flow_categories c
WHERE t.workspace_id=c.workspace_id AND t.kind::text=c.kind AND t.category=c.name;
