import postgres from 'npm:postgres@3.4.7';
import { createAccountHandler } from './account-api.mjs';
import { createSupabaseGateway } from './supabase-gateway.mjs';
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, {prepare:false, max:2, idle_timeout:20, connect_timeout:15});
const db = {query: (query: string, params: unknown[]=[]) => sql.begin(async tx => {
  await tx.unsafe('set local search_path = realm_private, pg_catalog');
  return tx.unsafe(query, params as never[]);
})};
const origins = (Deno.env.get('REALM_ALLOWED_ORIGINS') || 'http://localhost:5183,http://127.0.0.1:5183').split(',').map(s => s.trim());
Deno.serve(createSupabaseGateway(createAccountHandler(db, {schema:'realm_private'}), origins));
