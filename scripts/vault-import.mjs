#!/usr/bin/env node
/**
 * Bulk-load credentials into the admin password vault.
 *
 *   node scripts/vault-import.mjs <entries.json>                      shared entries
 *   node scripts/vault-import.mjs <entries.json> --owner <login email> personal entries
 *   add --keep to leave the input file on disk afterwards (it is deleted by default)
 *
 * <entries.json> is an array of
 *   { title, site: "<clients.site_name>" | null, platform, username, password, url, notes }
 * with platform one of config/vaultPlatforms.ts.
 *
 * The passphrase is asked for here, with hidden input, and never leaves this machine.
 * If the vault (shared, or the owner's personal one) has not been created yet, this
 * creates it with the passphrase you choose. Encryption is utils/vaultCrypto.ts, the
 * same code the vault page runs, so the page can open what this writes.
 *
 * Uses SUPABASE_SERVICE_ROLE_KEY from .env.local. Entries already in the vault with the
 * same title, site and owner are skipped, so a re-run does not duplicate anything.
 */
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createVaultParams, unlockVault, sealSecret } from '../utils/vaultCrypto.ts';

const PLATFORMS = ['windows', 'remote_access', 'monitoring_software', 'website', 'dtg_account', 'cctv', 'development', 'other'];

function fail(msg) { console.error(`\n✗ ${msg}`); process.exit(1); }

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

/** Read a line from the terminal without echoing it. */
function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return reject(new Error('Run this in an interactive terminal: it needs to ask for the passphrase.'));
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData);
          stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') { stdout.write('\n'); process.exit(130); } // Ctrl+C
        if (ch === '\u007f' || ch === '\b') { if (value) { value = value.slice(0, -1); stdout.write('\b \b'); } continue; }
        value += ch;
        stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

async function askYes(prompt) {
  const a = await new Promise((resolve) => {
    process.stdout.write(prompt);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.once('data', (d) => { process.stdin.pause(); resolve(String(d).trim().toLowerCase()); });
  });
  return a === '' || a === 'y' || a === 'yes';
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--owner');
  const ownerEmail = args.includes('--owner') ? args[args.indexOf('--owner') + 1] : null;
  const keep = args.includes('--keep');
  if (!file) fail('Usage: node scripts/vault-import.mjs <entries.json> [--owner <login email>] [--keep]');

  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(items) || !items.length) fail('The input file must be a non-empty JSON array.');

  const env = loadEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) fail('.env.local needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

  // Owner (personal import only): must be an existing admin.
  let ownerId = null;
  if (ownerEmail) {
    for (let page = 1; !ownerId; page++) {
      const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) fail(error.message);
      ownerId = data.users.find((u) => u.email?.toLowerCase() === ownerEmail.toLowerCase())?.id ?? null;
      if (data.users.length < 1000) break;
    }
    if (!ownerId) fail(`No user with the email ${ownerEmail}.`);
    const { data: us } = await db.from('user_sites').select('role').eq('user_id', ownerId).eq('role', 'admin').limit(1);
    if (!us?.length) fail(`${ownerEmail} is not an admin, so the vault page would not show them these entries.`);
  }
  const vaultName = ownerId ? `personal vault of ${ownerEmail}` : 'shared vault';

  // Validate everything before asking for a passphrase.
  const { data: clients, error: cErr } = await db.from('clients').select('id, site_name');
  if (cErr) fail(cErr.message);
  const siteId = new Map(clients.map((c) => [c.site_name.toLowerCase(), c.id]));
  const rows = items.map((it, i) => {
    const where = `entry ${i + 1} (${it.title ?? 'untitled'})`;
    if (!it.title?.trim()) fail(`${where}: title is required.`);
    if (!PLATFORMS.includes(it.platform)) fail(`${where}: platform must be one of ${PLATFORMS.join(', ')}.`);
    let sid = null;
    if (it.site) {
      sid = siteId.get(String(it.site).toLowerCase());
      if (sid == null) fail(`${where}: no site named "${it.site}" in clients.`);
    }
    return {
      title: it.title.trim(), site_id: sid, platform: it.platform,
      secret: { username: it.username ?? '', password: it.password ?? '', url: it.url ?? '', notes: it.notes ?? '' },
    };
  });

  // Keyring: unlock it, or create it.
  let ringQ = db.from('vault_keyrings').select('id, salt, iterations, verifier_iv, verifier_ct');
  ringQ = ownerId ? ringQ.eq('owner_id', ownerId) : ringQ.is('owner_id', null);
  const { data: ring, error: rErr } = await ringQ.maybeSingle();
  if (rErr) fail(rErr.message);

  let key;
  if (ring) {
    const pass = await askHidden(`Passphrase for the ${vaultName}: `);
    key = await unlockVault(pass, ring);
    if (!key) fail('Wrong passphrase. Nothing was written.');
  } else {
    console.log(`The ${vaultName} does not exist yet. Choose its passphrase (12+ characters).`);
    console.log(ownerId ? 'Only its owner should know it.' : 'Every admin will need it to unlock shared entries.');
    console.log('It is not stored anywhere: if it is lost, the entries cannot be recovered.');
    const p1 = await askHidden('New passphrase: ');
    if (p1.length < 12) fail('Use at least 12 characters. Nothing was written.');
    const p2 = await askHidden('Repeat it: ');
    if (p1 !== p2) fail('The passphrases do not match. Nothing was written.');
    const created = await createVaultParams(p1);
    const { error } = await db.from('vault_keyrings').insert({ owner_id: ownerId, created_by: ownerId, updated_by: ownerId, ...created.params });
    if (error) fail(error.message);
    key = created.key;
    console.log(`✓ Created the ${vaultName}.`);
  }

  // Skip what is already there.
  let exQ = db.from('vault_entries').select('title, site_id');
  exQ = ownerId ? exQ.eq('owner_id', ownerId) : exQ.is('owner_id', null);
  const { data: existing, error: eErr } = await exQ;
  if (eErr) fail(eErr.message);
  const have = new Set(existing.map((e) => `${e.site_id ?? ''}|${e.title.toLowerCase()}`));
  const fresh = rows.filter((r) => !have.has(`${r.site_id ?? ''}|${r.title.toLowerCase()}`));

  const toInsert = await Promise.all(fresh.map(async (r) => ({
    owner_id: ownerId, site_id: r.site_id, platform: r.platform, title: r.title,
    created_by: ownerId, updated_by: ownerId,
    ...(await sealSecret(key, r.secret)),
  })));
  if (toInsert.length) {
    const { error } = await db.from('vault_entries').insert(toInsert);
    if (error) fail(error.message);
  }

  const siteName = new Map(clients.map((c) => [c.id, c.site_name]));
  console.log(`\n✓ ${toInsert.length} added, ${rows.length - fresh.length} already there (${vaultName}):`);
  for (const r of rows) {
    const mark = fresh.includes(r) ? '+' : '=';
    console.log(`  ${mark} ${r.site_id ? siteName.get(r.site_id) : 'General'} / ${r.title}`);
  }

  if (!keep) {
    if (await askYes(`\nDelete ${file} now (it holds the passwords in plain text)? [Y/n] `)) {
      fs.rmSync(file);
      console.log('✓ Deleted.');
    } else {
      console.log(`Left ${file} on disk. Delete it when you are done.`);
    }
  }
}

main().catch((e) => fail(e.message));
