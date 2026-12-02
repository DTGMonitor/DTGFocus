/**
 * Filtering and grouping for the password vault list (components/admin/Radar/PasswordVault.tsx).
 * Pure, so the rules can be tested without the page.
 */

export interface VaultSite {
  id: number;
  site_name: string;
  decommissioned: boolean;
}

export interface RadarLife {
  site_id: number | null;
  decommissioned_at: string | null; // YYYY-MM-DD
}

/**
 * `clients` has no decommission flag; radars do. A site counts as decommissioned
 * when it has radars and every one of them is decommissioned on or before `today`.
 * A site with no radars yet is not.
 */
export function decommissionedSiteIds(radars: RadarLife[], today: string): Set<number> {
  const live = new Set<number>();
  const seen = new Set<number>();
  for (const r of radars) {
    if (r.site_id == null) continue;
    seen.add(r.site_id);
    if (!r.decommissioned_at || r.decommissioned_at > today) live.add(r.site_id);
  }
  return new Set([...seen].filter((id) => !live.has(id)));
}

export type Scope = 'all' | 'shared' | 'personal';

export interface ViewEntry {
  id: string;
  owner_id: string | null;
  site_id: number | null;
  platform: string;
  title: string;
  username?: string;
  url?: string;
  notes?: string;
}

export interface ViewFilter {
  search: string;
  siteId: 'all' | 'none' | number;
  platform: 'all' | string;
  scope: Scope;
  showDecommissioned: boolean;
}

export function filterEntries<T extends ViewEntry>(
  entries: T[],
  sites: Map<number, VaultSite>,
  f: ViewFilter,
): T[] {
  const q = f.search.trim().toLowerCase();
  return entries.filter((e) => {
    const site = e.site_id != null ? sites.get(e.site_id) : undefined;
    // Picking a decommissioned site in the site filter shows it regardless.
    if (!f.showDecommissioned && site?.decommissioned && f.siteId !== e.site_id) return false;
    if (f.siteId === 'none' && e.site_id != null) return false;
    if (typeof f.siteId === 'number' && e.site_id !== f.siteId) return false;
    if (f.platform !== 'all' && e.platform !== f.platform) return false;
    if (f.scope === 'shared' && e.owner_id != null) return false;
    if (f.scope === 'personal' && e.owner_id == null) return false;
    if (!q) return true;
    return [e.title, site?.site_name, e.username, e.url, e.notes]
      .some((s) => (s || '').toLowerCase().includes(q));
  });
}

export interface SiteGroup<T> {
  siteId: number | null;
  name: string;
  decommissioned: boolean;
  entries: T[];
}

/** One group per site, alphabetical; entries not tied to a site come last, as "General". */
export function groupBySite<T extends ViewEntry>(entries: T[], sites: Map<number, VaultSite>): SiteGroup<T>[] {
  const groups = new Map<number | null, SiteGroup<T>>();
  for (const e of entries) {
    const key = e.site_id != null && sites.has(e.site_id) ? e.site_id : null;
    let g = groups.get(key);
    if (!g) {
      const site = key != null ? sites.get(key)! : null;
      g = { siteId: key, name: site?.site_name ?? 'General', decommissioned: !!site?.decommissioned, entries: [] };
      groups.set(key, g);
    }
    g.entries.push(e);
  }
  const out = [...groups.values()];
  out.forEach((g) => g.entries.sort((a, b) => a.platform.localeCompare(b.platform) || a.title.localeCompare(b.title)));
  return out.sort((a, b) =>
    a.siteId == null ? 1 : b.siteId == null ? -1 : a.name.localeCompare(b.name));
}
