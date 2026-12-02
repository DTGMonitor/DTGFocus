"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyRound, Lock, LockOpen, Plus, Search, Eye, EyeOff, Copy, Pencil, Trash2,
  ExternalLink, RefreshCw, ShieldCheck, AlertTriangle, X, Wand2, Users, User, MapPin,
} from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { supabase } from '@/lib/supabaseClient';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  createVaultParams, unlockVault, sealSecret, openSecret, generatePassword,
  type VaultParams, type VaultSecret,
} from '@/utils/vaultCrypto';
import {
  decommissionedSiteIds, filterEntries, groupBySite,
  type VaultSite, type Scope, type ViewFilter,
} from '@/utils/vaultView';
import { VAULT_PLATFORMS, platformLabel } from '@/config/vaultPlatforms';

/**
 * Admin password vault, in two keyrings:
 *   shared    one passphrase every admin knows; entries visible to all admins
 *   personal  one per admin, own passphrase; entries visible to that admin only
 * Entries are encrypted in the browser (utils/vaultCrypto.ts) with their keyring's
 * key, and the tables are scoped by RLS
 * (.kiro/specs/password-vault/migrations/002_sites_platforms_personal.sql).
 */

const IDLE_LOCK_MS = 15 * 60 * 1000;

type KeyScope = 'shared' | 'personal';

interface Keyring extends VaultParams {
  id: string;
  owner_id: string | null;
}

// Unlocked keys outlive this component on purpose: Radar.jsx unmounts a tab when
// another is picked, and re-typing passphrases on every switch would push people
// to short ones. Memory only: a reload, sign-out or 15 idle minutes forgets them.
const sessionKeys = new Map<string, { key: CryptoKey; salt: string; userId: string }>();
let lastActive = Date.now();

function cachedKey(ring: Keyring | null, userId: string): CryptoKey | null {
  if (!ring) return null;
  if (Date.now() - lastActive > IDLE_LOCK_MS) { sessionKeys.clear(); return null; }
  const s = sessionKeys.get(ring.id);
  return s && s.salt === ring.salt && s.userId === userId ? s.key : null;
}

interface EntryRow {
  id: string;
  owner_id: string | null;
  site_id: number | null;
  platform: string;
  title: string;
  iv: string;
  ciphertext: string;
  updated_at: string;
}

interface Entry extends EntryRow {
  secret: VaultSecret | null; // null = its keyring's key could not open it
  username?: string;
  url?: string;
  notes?: string;
}

interface Draft {
  id: string | null;
  title: string;
  site_id: number | null;
  platform: string;
  scope: KeyScope;
  secret: VaultSecret;
}

const EMPTY_SECRET: VaultSecret = { username: '', password: '', url: '', notes: '' };

const field = 'bg-[var(--dtg-bg-primary)] border-[var(--dtg-border-medium)] text-[var(--dtg-text-primary)]';
const selectCls = `h-9 w-full rounded-md border px-3 text-sm ${field}`;
const labelCls = 'block text-xs font-medium text-[var(--dtg-text-secondary)] mb-1';
const card = 'bg-[var(--dtg-bg-card)] border border-[var(--dtg-border-medium)] rounded-lg';
const iconBtn = 'text-[var(--dtg-gray-700)] hover:text-[var(--dtg-text-primary)]';
const primaryBtn = 'bg-[var(--dtg-primary-teal)] text-white hover:opacity-90';
const outlineBtn = 'border-[var(--dtg-border-medium)] text-[var(--dtg-text-primary)]';

const scopeOf = (e: { owner_id: string | null }): KeyScope => (e.owner_id ? 'personal' : 'shared');

function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function safeHref(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
  try {
    const parsed = new URL(withScheme);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error('Could not copy to the clipboard');
  }
}

function PassInput(props: { value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; mono?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative flex-1">
      <Input type={shown ? 'text' : 'password'} value={props.value} onChange={(e) => props.onChange(e.target.value)}
        autoComplete={props.autoComplete} autoFocus={props.autoFocus} className={`${field} pr-10 ${props.mono ? 'font-mono' : ''}`} />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide' : 'Show'}
        className={`absolute right-3 top-1/2 -translate-y-1/2 ${iconBtn}`}>
        {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

const SCOPE_TEXT: Record<KeyScope, { name: string; blurb: string; Icon: typeof Users }> = {
  shared: { name: 'Shared vault', blurb: 'Seen by every admin', Icon: Users },
  personal: { name: 'My personal vault', blurb: 'Seen by you only', Icon: User },
};

export default function PasswordVault() {
  const [phase, setPhase] = useState<'loading' | 'error' | 'ready'>('loading');
  const [error, setError] = useState('');
  const [userId, setUserId] = useState('');
  const [rings, setRings] = useState<Record<KeyScope, Keyring | null>>({ shared: null, personal: null });
  const [keys, setKeys] = useState<Record<KeyScope, CryptoKey | null>>({ shared: null, personal: null });
  const [sites, setSites] = useState<Map<number, VaultSite>>(new Map());
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);

  const [filter, setFilter] = useState<ViewFilter>({
    search: '', siteId: 'all', platform: 'all', scope: 'all', showDecommissioned: false,
  });
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  const [keyDialog, setKeyDialog] = useState<{ scope: KeyScope; mode: 'setup' | 'unlock' } | null>(null);
  const [rotating, setRotating] = useState<KeyScope | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);

  /* ----------------------------------------------------------------- load -- */

  const loadAll = useCallback(async () => {
    setPhase('loading');
    const { data: auth } = await supabase.auth.getUser();
    const uid = auth.user?.id ?? '';
    const [ringRes, entryRes, clientRes, radarRes] = await Promise.all([
      supabase.from('vault_keyrings').select('id, owner_id, salt, iterations, verifier_iv, verifier_ct'),
      supabase.from('vault_entries').select('id, owner_id, site_id, platform, title, iv, ciphertext, updated_at'),
      supabase.from('clients').select('id, site_name').order('site_name'),
      supabase.from('radars').select('site_id, decommissioned_at'),
    ]);
    const err = ringRes.error || entryRes.error || clientRes.error || radarRes.error;
    if (err) {
      setError(
        err.code === '42P01' || /does not exist|schema cache/i.test(err.message)
          ? 'The vault tables are not up to date. Run .kiro/specs/password-vault/migrations/002_sites_platforms_personal.sql in the Supabase SQL editor.'
          : err.message,
      );
      setPhase('error');
      return;
    }
    const ringList = (ringRes.data ?? []) as Keyring[];
    const nextRings = {
      shared: ringList.find((r) => r.owner_id == null) ?? null,
      personal: ringList.find((r) => r.owner_id === uid) ?? null,
    };
    const decom = decommissionedSiteIds(radarRes.data ?? [], todayLocal());
    setSites(new Map((clientRes.data ?? []).map((c: { id: number; site_name: string }) =>
      [c.id, { id: c.id, site_name: c.site_name, decommissioned: decom.has(c.id) }])));
    setUserId(uid);
    setRings(nextRings);
    setKeys({ shared: cachedKey(nextRings.shared, uid), personal: cachedKey(nextRings.personal, uid) });
    setRows((entryRes.data ?? []) as EntryRow[]);
    setPhase('ready');
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const reloadEntries = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('vault_entries').select('id, owner_id, site_id, platform, title, iv, ciphertext, updated_at');
    if (err) { toast.error(err.message); return; }
    setRows((data ?? []) as EntryRow[]);
  }, []);

  // Decrypt whatever the unlocked keys can open. Rows of a locked keyring are left out.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const opened = await Promise.all(rows.map(async (row): Promise<Entry | null> => {
        const k = keys[scopeOf(row)];
        if (!k) return null;
        try {
          const secret = await openSecret(k, row);
          return { ...row, secret, username: secret.username, url: secret.url, notes: secret.notes };
        } catch {
          return { ...row, secret: null };
        }
      }));
      if (!cancelled) setEntries(opened.filter((e): e is Entry => e !== null));
    })();
    return () => { cancelled = true; };
  }, [rows, keys]);

  /* ---------------------------------------------------------- lock / idle -- */

  const lock = useCallback((scope?: KeyScope, message?: string) => {
    setKeys((prev) => {
      const next = { ...prev };
      (scope ? [scope] : (['shared', 'personal'] as KeyScope[])).forEach((s) => {
        const id = rings[s]?.id;
        if (id) sessionKeys.delete(id);
        next[s] = null;
      });
      return next;
    });
    setRevealed(new Set());
    setEditing(null);
    if (message) toast(message, { icon: '🔒' });
  }, [rings]);

  const anyUnlocked = !!(keys.shared || keys.personal);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!anyUnlocked) return;
    const arm = () => {
      lastActive = Date.now();
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => lock(undefined, 'Vault locked after 15 minutes idle'), IDLE_LOCK_MS);
    };
    arm();
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, arm));
      if (timer.current) clearTimeout(timer.current);
    };
  }, [anyUnlocked, lock]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { sessionKeys.clear(); setKeys({ shared: null, personal: null }); }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  /**
   * Before a write: check nobody changed this keyring's passphrase since it was
   * unlocked here. Writing with a stale key stores an entry nobody can open.
   */
  const stillCurrent = async (scope: KeyScope): Promise<boolean> => {
    const ring = rings[scope];
    if (!ring) return false;
    const { data, error: err } = await supabase.from('vault_keyrings').select('salt').eq('id', ring.id).maybeSingle();
    if (err) { toast.error(err.message); return false; }
    if (!data || data.salt !== ring.salt) {
      lock(scope, `The ${SCOPE_TEXT[scope].name.toLowerCase()} passphrase was changed elsewhere. Unlock it with the new one.`);
      await loadAll();
      return false;
    }
    return true;
  };

  /* --------------------------------------------------- setup / unlock key -- */

  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');

  const closeKeyDialog = () => { setKeyDialog(null); setPass1(''); setPass2(''); };

  const handleKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyDialog) return;
    const { scope, mode } = keyDialog;
    setBusy(true);
    try {
      if (mode === 'setup') {
        if (pass1.length < 12) { toast.error('Use at least 12 characters'); return; }
        if (pass1 !== pass2) { toast.error('The passphrases do not match'); return; }
        const { params, key } = await createVaultParams(pass1);
        const { data, error: err } = await supabase.from('vault_keyrings')
          .insert({ owner_id: scope === 'personal' ? userId : null, ...params })
          .select('id, owner_id, salt, iterations, verifier_iv, verifier_ct').single();
        if (err) {
          if (err.code === '23505') {
            toast.error('This vault was already created elsewhere. Unlock it with that passphrase.');
            closeKeyDialog(); await loadAll(); return;
          }
          throw err;
        }
        const ring = data as Keyring;
        sessionKeys.set(ring.id, { key, salt: ring.salt, userId });
        lastActive = Date.now();
        setRings((r) => ({ ...r, [scope]: ring }));
        setKeys((k) => ({ ...k, [scope]: key }));
        toast.success(`${SCOPE_TEXT[scope].name} created`);
      } else {
        const ring = rings[scope];
        if (!ring) return;
        const key = await unlockVault(pass1, ring);
        if (!key) { toast.error('Wrong passphrase'); return; }
        sessionKeys.set(ring.id, { key, salt: ring.salt, userId });
        lastActive = Date.now();
        setKeys((k) => ({ ...k, [scope]: key }));
      }
      closeKeyDialog();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /* ----------------------------------------------------------- add / edit -- */

  const defaultScope: KeyScope = filter.scope === 'personal' ? 'personal' : keys.shared ? 'shared' : 'personal';

  const openNew = () => setEditing({
    id: null,
    title: '',
    site_id: typeof filter.siteId === 'number' ? filter.siteId : null,
    platform: filter.platform !== 'all' ? filter.platform : 'windows',
    scope: defaultScope,
    secret: { ...EMPTY_SECRET },
  });

  const openEdit = (en: Entry) => {
    if (!en.secret) return;
    setEditing({ id: en.id, title: en.title, site_id: en.site_id, platform: en.platform, scope: scopeOf(en), secret: { ...en.secret } });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) { toast.error('Give the entry a name'); return; }
    const key = keys[editing.scope];
    if (!key) {
      toast.error(rings[editing.scope]
        ? `Unlock your ${SCOPE_TEXT[editing.scope].name.toLowerCase()} first`
        : `Create your ${SCOPE_TEXT[editing.scope].name.toLowerCase()} first`);
      return;
    }
    setBusy(true);
    try {
      if (!(await stillCurrent(editing.scope))) return;
      const sealed = await sealSecret(key, editing.secret);
      const row = {
        title,
        site_id: editing.site_id,
        platform: editing.platform,
        owner_id: editing.scope === 'personal' ? userId : null,
        ...sealed,
      };
      const { error: err } = editing.id
        ? await supabase.from('vault_entries').update(row).eq('id', editing.id)
        : await supabase.from('vault_entries').insert(row);
      if (err) throw err;
      toast.success(editing.id ? 'Entry updated' : 'Entry added');
      setEditing(null);
      await reloadEntries();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    const { data, error: err } = await supabase.from('vault_entries').delete().eq('id', deleting.id).select('id');
    setBusy(false);
    if (err || !data?.length) { toast.error(err?.message || 'Delete failed: you may not have permission'); return; }
    toast.success('Entry deleted');
    setDeleting(null);
    await reloadEntries();
  };

  /* ---------------------------------------------------- change passphrase -- */

  const [rotCurrent, setRotCurrent] = useState('');
  const [rotNew1, setRotNew1] = useState('');
  const [rotNew2, setRotNew2] = useState('');
  const closeRotate = () => { setRotating(null); setRotCurrent(''); setRotNew1(''); setRotNew2(''); };

  const handleRotate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotating) return;
    const scope = rotating;
    const ring = rings[scope];
    if (!ring) return;
    if (rotNew1.length < 12) { toast.error('Use at least 12 characters'); return; }
    if (rotNew1 !== rotNew2) { toast.error('The new passphrases do not match'); return; }
    setBusy(true);
    try {
      if (!(await stillCurrent(scope))) return;
      const oldKey = await unlockVault(rotCurrent, ring);
      if (!oldKey) { toast.error('The current passphrase is wrong'); return; }

      let q = supabase.from('vault_entries').select('id, iv, ciphertext');
      q = scope === 'shared' ? q.is('owner_id', null) : q.eq('owner_id', userId);
      const { data, error: err } = await q;
      if (err) throw err;

      const { params, key: newKey } = await createVaultParams(rotNew1);
      let resealed;
      try {
        resealed = await Promise.all((data as { id: string; iv: string; ciphertext: string }[]).map(async (row) =>
          ({ id: row.id, ...(await sealSecret(newKey, await openSecret(oldKey, row))) })));
      } catch {
        toast.error('An entry could not be decrypted with the current passphrase; nothing was changed.');
        return;
      }

      const { error: rpcErr } = await supabase.rpc('vault_rotate', {
        p_keyring: ring.id, p_salt: params.salt, p_iterations: params.iterations,
        p_verifier_iv: params.verifier_iv, p_verifier_ct: params.verifier_ct, p_entries: resealed,
      });
      if (rpcErr) throw rpcErr;

      const nextRing = { ...ring, ...params };
      sessionKeys.set(ring.id, { key: newKey, salt: params.salt, userId });
      setRings((r) => ({ ...r, [scope]: nextRing }));
      setKeys((k) => ({ ...k, [scope]: newKey }));
      closeRotate();
      toast.success(scope === 'shared'
        ? 'Passphrase changed. Share the new one with the other admins.'
        : 'Personal passphrase changed.');
      await reloadEntries();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /* ----------------------------------------------------------------- view -- */

  const siteList = useMemo(() => [...sites.values()].sort((a, b) => a.site_name.localeCompare(b.site_name)), [sites]);
  const visible = useMemo(() => filterEntries(entries, sites, filter), [entries, sites, filter]);
  const groups = useMemo(() => groupBySite(visible, sites), [visible, sites]);

  const lockedCounts = useMemo(() => ({
    shared: keys.shared ? 0 : rows.filter((r) => !r.owner_id).length,
    personal: keys.personal ? 0 : rows.filter((r) => r.owner_id).length,
  }), [rows, keys]);

  const hiddenDecom = useMemo(() => filter.showDecommissioned ? 0
    : entries.filter((e) => e.site_id != null && sites.get(e.site_id)?.decommissioned && filter.siteId !== e.site_id).length,
  [entries, sites, filter]);

  const setF = (patch: Partial<ViewFilter>) => setFilter((f) => ({ ...f, ...patch }));

  const toggleReveal = (id: string) => setRevealed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const keyringCard = (scope: KeyScope) => {
    const ring = rings[scope];
    const unlocked = !!keys[scope];
    const { name, blurb, Icon } = SCOPE_TEXT[scope];
    const count = rows.filter((r) => scopeOf(r) === scope).length;
    return (
      <div className={`${card} p-4 flex items-center justify-between gap-3`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${unlocked ? 'bg-[var(--dtg-primary-teal)]/20' : 'bg-[var(--dtg-bg-primary)]'}`}>
            <Icon className={`w-5 h-5 ${unlocked ? 'text-[var(--dtg-primary-teal)]' : 'text-[var(--dtg-gray-700)]'}`} />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-[var(--dtg-text-primary)] flex items-center gap-2">
              {name}
              {ring && (unlocked
                ? <LockOpen className="w-4 h-4 text-[var(--dtg-primary-teal)]" />
                : <Lock className="w-4 h-4 text-[var(--dtg-gray-700)]" />)}
            </p>
            <p className="text-xs text-[var(--dtg-gray-600)]">
              {blurb} · {ring ? `${count} ${count === 1 ? 'entry' : 'entries'}` : 'not set up yet'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!ring && <Button onClick={() => setKeyDialog({ scope, mode: 'setup' })} className={primaryBtn}><ShieldCheck className="w-4 h-4 mr-2" />Create</Button>}
          {ring && !unlocked && <Button onClick={() => setKeyDialog({ scope, mode: 'unlock' })} className={primaryBtn}><LockOpen className="w-4 h-4 mr-2" />Unlock</Button>}
          {ring && unlocked && (
            <>
              <Button variant="outline" title="Change passphrase" onClick={() => setRotating(scope)} className={outlineBtn}><RefreshCw className="w-4 h-4" /></Button>
              <Button variant="outline" onClick={() => lock(scope)} className={outlineBtn}><Lock className="w-4 h-4 mr-2" />Lock</Button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-4 p-6">
      <Toaster position="top-right" />

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dtg-text-primary)] flex items-center gap-2">
            <KeyRound className="w-6 h-6 text-[var(--dtg-primary-teal)]" /> Password Vault
          </h1>
          <p className="text-sm text-[var(--dtg-gray-600)]">
            Encrypted in your browser before it is saved. Shared entries are for every admin; personal ones only for you.
          </p>
        </div>
        {phase === 'ready' && anyUnlocked && (
          <Button onClick={openNew} className={primaryBtn}><Plus className="w-4 h-4 mr-2" /> Add entry</Button>
        )}
      </div>

      {phase === 'loading' && <div className={`${card} p-8 text-center text-[var(--dtg-gray-600)]`}>Loading vault…</div>}

      {phase === 'error' && (
        <div className={`${card} p-6 flex items-start gap-3 text-[var(--dtg-text-primary)]`}>
          <AlertTriangle className="w-5 h-5 text-orange-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">The vault could not be opened</p>
            <p className="text-sm text-[var(--dtg-gray-600)] mt-1">{error}</p>
            <Button variant="outline" onClick={loadAll} className={`mt-3 ${outlineBtn}`}>Try again</Button>
          </div>
        </div>
      )}

      {phase === 'ready' && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {keyringCard('shared')}
            {keyringCard('personal')}
          </div>

          {anyUnlocked ? (
            <>
              <div className={`${card} p-4 space-y-3`}>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_200px_200px] gap-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--dtg-gray-700)]" />
                    <Input value={filter.search} onChange={(e) => setF({ search: e.target.value })}
                      placeholder="Search name, site, username, URL, notes…" className={`pl-10 ${field}`} />
                  </div>
                  <select value={String(filter.siteId)} className={selectCls}
                    onChange={(e) => setF({ siteId: e.target.value === 'all' || e.target.value === 'none' ? e.target.value : Number(e.target.value) })}>
                    <option value="all">All sites</option>
                    <option value="none">General (no site)</option>
                    {siteList.filter((s) => filter.showDecommissioned || !s.decommissioned || filter.siteId === s.id).map((s) => (
                      <option key={s.id} value={s.id}>{s.site_name}{s.decommissioned ? ' (decommissioned)' : ''}</option>
                    ))}
                  </select>
                  <select value={filter.platform} onChange={(e) => setF({ platform: e.target.value })} className={selectCls}>
                    <option value="all">All platforms</option>
                    {VAULT_PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--dtg-text-secondary)]">
                  <div className="inline-flex rounded-md border border-[var(--dtg-border-medium)] overflow-hidden">
                    {(['all', 'shared', 'personal'] as Scope[]).map((s) => (
                      <button key={s} type="button" onClick={() => setF({ scope: s })}
                        className={`px-3 py-1.5 text-xs ${filter.scope === s ? 'bg-[var(--dtg-primary-teal)] text-white' : 'text-[var(--dtg-text-primary)] hover:bg-[var(--dtg-bg-hover)]'}`}>
                        {s === 'all' ? 'All' : s === 'shared' ? 'Shared' : 'Personal'}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={filter.showDecommissioned} onChange={(e) => setF({ showDecommissioned: e.target.checked })} />
                    Show decommissioned sites{hiddenDecom ? ` (${hiddenDecom} hidden)` : ''}
                  </label>
                  {(lockedCounts.shared > 0 || lockedCounts.personal > 0) && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--dtg-gray-600)]">
                      <Lock className="w-3 h-3" />
                      {[lockedCounts.shared && `${lockedCounts.shared} shared`, lockedCounts.personal && `${lockedCounts.personal} personal`]
                        .filter(Boolean).join(' and ')} locked
                    </span>
                  )}
                </div>
              </div>

              {groups.length === 0 ? (
                <div className={`${card} p-8 text-center text-[var(--dtg-gray-600)]`}>
                  {entries.length === 0 ? 'No entries yet. Add the first one.' : 'Nothing matches these filters.'}
                </div>
              ) : groups.map((g) => (
                <div key={g.siteId ?? 'general'} className={`${card} overflow-hidden`}>
                  <div className="px-4 py-2.5 flex items-center gap-2 bg-[var(--dtg-bg-primary)] border-b border-[var(--dtg-border-medium)]">
                    <MapPin className="w-4 h-4 text-[var(--dtg-primary-teal)]" />
                    <span className="font-semibold text-[var(--dtg-text-primary)]">{g.name}</span>
                    {g.decommissioned && <span className="text-[10px] px-2 py-0.5 rounded-full border border-orange-500/40 text-orange-400">Decommissioned</span>}
                    <span className="text-xs text-[var(--dtg-gray-600)]">{g.entries.length}</span>
                  </div>
                  <table className="w-full text-sm table-fixed">
                    <colgroup>
                      <col className="w-[30%]" /><col className="w-[14%]" /><col className="w-[20%]" /><col className="w-[18%]" /><col className="w-[10%]" /><col className="w-[8%]" />
                    </colgroup>
                    <thead className="text-[var(--dtg-text-secondary)] text-xs uppercase">
                      <tr>
                        <th className="text-left px-4 py-2">Name</th>
                        <th className="text-left px-4 py-2">Platform</th>
                        <th className="text-left px-4 py-2">Username</th>
                        <th className="text-left px-4 py-2">Password</th>
                        <th className="text-left px-4 py-2">Updated</th>
                        <th className="px-4 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {g.entries.map((en) => {
                        const href = en.secret ? safeHref(en.secret.url) : null;
                        const shown = revealed.has(en.id);
                        return (
                          <tr key={en.id} className="border-t border-[var(--dtg-border-medium)] align-top text-[var(--dtg-text-primary)]">
                            <td className="px-4 py-3">
                              <div className="font-semibold flex items-center gap-2 flex-wrap">
                                {en.title}
                                {en.owner_id && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-normal px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
                                    <User className="w-3 h-3" /> Personal
                                  </span>
                                )}
                              </div>
                              {href && (
                                <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--dtg-primary-teal)] hover:underline inline-flex items-center gap-1 mt-1 break-all">
                                  {en.secret!.url} <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              )}
                              {en.secret?.notes && <p className="text-xs text-[var(--dtg-gray-600)] mt-1 whitespace-pre-wrap">{en.secret.notes}</p>}
                            </td>
                            <td className="px-4 py-3">
                              <span className="text-xs px-2 py-0.5 rounded-full border border-[var(--dtg-border-medium)] text-[var(--dtg-text-secondary)] whitespace-nowrap">{platformLabel(en.platform)}</span>
                            </td>
                            {en.secret ? (
                              <>
                                <td className="px-4 py-3">
                                  {en.secret.username && (
                                    <span className="inline-flex items-center gap-2 max-w-full">
                                      <span className="font-mono truncate" title={en.secret.username}>{en.secret.username}</span>
                                      <button onClick={() => copy(en.secret!.username, 'Username')} title="Copy username" className={iconBtn}><Copy className="w-4 h-4" /></button>
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  {en.secret.password ? (
                                    <span className="inline-flex items-center gap-2 max-w-full">
                                      <span className="font-mono truncate">{shown ? en.secret.password : '••••••••••'}</span>
                                      <button onClick={() => toggleReveal(en.id)} title={shown ? 'Hide' : 'Show'} className={iconBtn}>
                                        {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                      </button>
                                      <button onClick={() => copy(en.secret!.password, 'Password')} title="Copy password" className={iconBtn}><Copy className="w-4 h-4" /></button>
                                    </span>
                                  ) : <span className="text-xs text-[var(--dtg-gray-600)]">none</span>}
                                </td>
                              </>
                            ) : (
                              <td colSpan={2} className="px-4 py-3 text-orange-400 text-xs">
                                <span className="inline-flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> Cannot decrypt. Lock and unlock again.</span>
                              </td>
                            )}
                            <td className="px-4 py-3 text-xs text-[var(--dtg-gray-600)]">{new Date(en.updated_at).toLocaleDateString()}</td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button onClick={() => openEdit(en)} disabled={!en.secret} title="Edit" className="p-1 rounded hover:bg-[var(--dtg-bg-hover)] disabled:opacity-30"><Pencil className="w-4 h-4" /></button>
                              <button onClick={() => setDeleting(en)} title="Delete" className="p-1 rounded hover:bg-red-500/20 ml-1"><Trash2 className="w-4 h-4 text-red-400" /></button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </>
          ) : (
            <div className={`${card} p-8 text-center text-[var(--dtg-gray-600)]`}>
              Unlock the shared vault or your personal vault to see entries.
            </div>
          )}
        </>
      )}

      {/* Create / unlock a keyring */}
      <Dialog open={!!keyDialog} onOpenChange={closeKeyDialog}>
        <DialogContent className="text-[var(--dtg-text-primary)]">
          {keyDialog && (
            <form onSubmit={handleKeySubmit}>
              <DialogHeader>
                <div className="flex items-center justify-between">
                  <DialogTitle>{keyDialog.mode === 'setup' ? `Create ${SCOPE_TEXT[keyDialog.scope].name.toLowerCase()}` : `Unlock ${SCOPE_TEXT[keyDialog.scope].name.toLowerCase()}`}</DialogTitle>
                  <button type="button" onClick={closeKeyDialog} aria-label="Close"><X className="w-5 h-5" /></button>
                </div>
              </DialogHeader>
              {keyDialog.mode === 'setup' && (
                <p className="text-sm text-[var(--dtg-gray-600)] mb-3">
                  {keyDialog.scope === 'shared'
                    ? 'Choose the passphrase every admin will use to unlock shared entries.'
                    : 'Choose a passphrase only you know. Other admins, including anyone with database access, cannot read your personal entries.'}
                  {' '}It is never stored or sent anywhere; if it is lost, these entries cannot be recovered.
                </p>
              )}
              <div className="space-y-3">
                <div>
                  <label className={labelCls}>{keyDialog.mode === 'setup' ? 'Passphrase (12+ characters)' : 'Passphrase'}</label>
                  <PassInput value={pass1} onChange={setPass1} autoFocus autoComplete={keyDialog.mode === 'setup' ? 'new-password' : 'current-password'} />
                </div>
                {keyDialog.mode === 'setup' && (
                  <div>
                    <label className={labelCls}>Repeat passphrase</label>
                    <PassInput value={pass2} onChange={setPass2} autoComplete="new-password" />
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeKeyDialog} className={outlineBtn}>Cancel</Button>
                <Button type="submit" disabled={busy || !pass1} className={primaryBtn}>
                  {busy ? 'Working…' : keyDialog.mode === 'setup' ? 'Create' : 'Unlock'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Add / edit an entry */}
      <Dialog open={!!editing} onOpenChange={() => setEditing(null)}>
        <DialogContent className="text-[var(--dtg-text-primary)]">
          {editing && (
            <form onSubmit={handleSave} autoComplete="off">
              <DialogHeader>
                <div className="flex items-center justify-between">
                  <DialogTitle>{editing.id ? 'Edit entry' : 'New entry'}</DialogTitle>
                  <button type="button" onClick={() => setEditing(null)} aria-label="Close"><X className="w-5 h-5" /></button>
                </div>
              </DialogHeader>
              <div className="space-y-3">
                <div>
                  <label className={labelCls}>Visible to</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['shared', 'personal'] as KeyScope[]).map((s) => {
                      const { Icon, blurb } = SCOPE_TEXT[s];
                      const ready = !!keys[s];
                      return (
                        <button key={s} type="button" onClick={() => setEditing({ ...editing, scope: s })}
                          className={`rounded-md border px-3 py-2 text-left text-sm ${editing.scope === s ? 'border-[var(--dtg-primary-teal)] bg-[var(--dtg-primary-teal)]/10' : 'border-[var(--dtg-border-medium)]'}`}>
                          <span className="flex items-center gap-2 font-medium"><Icon className="w-4 h-4" />{s === 'shared' ? 'All admins' : 'Only me'}</span>
                          <span className="block text-xs text-[var(--dtg-gray-600)]">{ready ? blurb : rings[s] ? 'Locked: unlock it first' : 'Not set up yet'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Name *</label>
                  <Input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} className={field} autoFocus placeholder="e.g. Monitoring PC – Windows admin" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Site</label>
                    <select value={editing.site_id ?? ''} onChange={(e) => setEditing({ ...editing, site_id: e.target.value ? Number(e.target.value) : null })} className={selectCls}>
                      <option value="">General (not site-specific)</option>
                      {siteList.map((s) => <option key={s.id} value={s.id}>{s.site_name}{s.decommissioned ? ' (decommissioned)' : ''}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>Platform</label>
                    <select value={editing.platform} onChange={(e) => setEditing({ ...editing, platform: e.target.value })} className={selectCls}>
                      {VAULT_PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}{p.hint ? ` · ${p.hint}` : ''}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>Username</label>
                  <Input value={editing.secret.username} onChange={(e) => setEditing({ ...editing, secret: { ...editing.secret, username: e.target.value } })} className={field} autoComplete="off" />
                </div>
                <div>
                  <label className={labelCls}>Password</label>
                  <div className="flex gap-2">
                    <PassInput mono value={editing.secret.password} onChange={(v) => setEditing({ ...editing, secret: { ...editing.secret, password: v } })} autoComplete="new-password" />
                    <Button type="button" variant="outline" title="Generate a strong password" className={outlineBtn}
                      onClick={() => setEditing({ ...editing, secret: { ...editing.secret, password: generatePassword(20) } })}>
                      <Wand2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div>
                  <label className={labelCls}>URL</label>
                  <Input value={editing.secret.url} onChange={(e) => setEditing({ ...editing, secret: { ...editing.secret, url: e.target.value } })} className={field} placeholder="https://…" />
                </div>
                <div>
                  <label className={labelCls}>Notes (access route, remote ID, authenticator…)</label>
                  <textarea value={editing.secret.notes} onChange={(e) => setEditing({ ...editing, secret: { ...editing.secret, notes: e.target.value } })} rows={3}
                    className={`w-full rounded-md border px-3 py-2 text-sm ${field}`} />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditing(null)} className={outlineBtn}>Cancel</Button>
                <Button type="submit" disabled={busy} className={primaryBtn}>{busy ? 'Saving…' : 'Save'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleting} onOpenChange={() => setDeleting(null)}>
        <DialogContent className="text-[var(--dtg-text-primary)]">
          <DialogHeader><DialogTitle>Delete “{deleting?.title}”?</DialogTitle></DialogHeader>
          <p className="text-sm text-[var(--dtg-gray-600)]">
            {deleting?.owner_id ? 'This removes it from your personal vault.' : 'This removes it for every admin.'} It cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)} className={outlineBtn}>Cancel</Button>
            <Button onClick={handleDelete} disabled={busy} className="bg-red-600 text-white hover:bg-red-700">Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Change passphrase */}
      <Dialog open={!!rotating} onOpenChange={closeRotate}>
        <DialogContent className="text-[var(--dtg-text-primary)]">
          {rotating && (
            <form onSubmit={handleRotate}>
              <DialogHeader>
                <div className="flex items-center justify-between">
                  <DialogTitle>Change {SCOPE_TEXT[rotating].name.toLowerCase()} passphrase</DialogTitle>
                  <button type="button" onClick={closeRotate} aria-label="Close"><X className="w-5 h-5" /></button>
                </div>
              </DialogHeader>
              <p className="text-sm text-[var(--dtg-gray-600)] mb-3">
                {rotating === 'shared'
                  ? 'Re-encrypts every shared entry. Do this when an admin leaves the team; the others will need the new passphrase next time they unlock.'
                  : 'Re-encrypts your personal entries.'}
              </p>
              <div className="space-y-3">
                <div>
                  <label className={labelCls}>Current passphrase</label>
                  <PassInput value={rotCurrent} onChange={setRotCurrent} autoFocus autoComplete="current-password" />
                </div>
                <div>
                  <label className={labelCls}>New passphrase (12+ characters)</label>
                  <PassInput value={rotNew1} onChange={setRotNew1} autoComplete="new-password" />
                </div>
                <div>
                  <label className={labelCls}>Repeat new passphrase</label>
                  <PassInput value={rotNew2} onChange={setRotNew2} autoComplete="new-password" />
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeRotate} className={outlineBtn}>Cancel</Button>
                <Button type="submit" disabled={busy} className={primaryBtn}>{busy ? 'Re-encrypting…' : 'Change passphrase'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
