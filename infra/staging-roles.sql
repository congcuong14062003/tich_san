\getenv migration_password STAGING_MIGRATOR_PASSWORD
\getenv runtime_password STAGING_RUNTIME_PASSWORD
CREATE ROLE tichsan_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'migration_password';
CREATE ROLE tichsan_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'runtime_password';
ALTER DATABASE tichsan_staging OWNER TO tichsan_migrator;
GRANT CONNECT ON DATABASE tichsan_staging TO tichsan_runtime;
