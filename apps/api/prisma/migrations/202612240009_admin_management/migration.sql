ALTER TABLE users ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE users SET is_demo=true WHERE email LIKE 'demo.%@staging.tichsan.test';
UPDATE payments SET is_demo=true WHERE provider_link_id LIKE 'staging-demo-v1-%';
ALTER TABLE subscriptions ALTER COLUMN payment_id DROP NOT NULL;
ALTER TABLE subscriptions ADD COLUMN source varchar(16) NOT NULL DEFAULT 'PAYMENT',
  ADD COLUMN admin_request_key uuid, ADD COLUMN admin_request_hash char(64),
  ADD COLUMN grant_reason varchar(180), ADD COLUMN revoke_reason varchar(180);
CREATE UNIQUE INDEX subscriptions_admin_request_key_key ON subscriptions(admin_request_key);
ALTER TABLE subscriptions ADD CONSTRAINT subscription_source CHECK (
  (source='PAYMENT' AND payment_id IS NOT NULL AND admin_request_key IS NULL AND admin_request_hash IS NULL)
  OR (source='ADMIN' AND payment_id IS NULL AND admin_request_key IS NOT NULL AND admin_request_hash IS NOT NULL AND length(grant_reason)>=4)
);
CREATE INDEX users_is_demo_id_idx ON users(is_demo,id);
CREATE INDEX subscriptions_admin_page_idx ON subscriptions(id,user_id);
