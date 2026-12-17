-- Local Supabase Auth + PostgREST only. Hosted Supabase supplies these objects.
\getenv authpw AUTH_PASSWORD
\getenv restpw REST_PASSWORD
create role anon nologin;
create role authenticated nologin;
create role authenticator login noinherit password :'restpw';
grant anon, authenticated to authenticator;
create role auth_admin login password :'authpw';
create schema auth authorization auth_admin;
alter role auth_admin set search_path = auth;
grant usage on schema auth to authenticated;
grant usage on schema public to authenticated, anon;
