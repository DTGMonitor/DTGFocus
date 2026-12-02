// Platforms a password-vault entry can belong to. The keys must match the CHECK on
// vault_entries.platform in .kiro/specs/password-vault/migrations/002_sites_platforms_personal.sql.
export const VAULT_PLATFORMS = [
  { key: 'windows', label: 'Windows', hint: 'PC / server logins' },
  { key: 'remote_access', label: 'Remote access', hint: 'TeamViewer, AnyDesk, VPN, RDC' },
  { key: 'monitoring_software', label: 'Monitoring software', hint: 'MSR, IBIS, GeoMoS…' },
  { key: 'website', label: 'Website', hint: 'Client web apps and portals' },
  { key: 'dtg_account', label: 'DTG account', hint: 'Company mailbox, TeamViewer account…' },
  { key: 'cctv', label: 'CCTV', hint: 'EZVIZ and other cameras' },
  { key: 'development', label: 'Development', hint: 'GitHub, Supabase, Cesium, NAS…' },
  { key: 'other', label: 'Other', hint: '' },
] as const;

export type VaultPlatform = (typeof VAULT_PLATFORMS)[number]['key'];

export function platformLabel(key: string): string {
  return VAULT_PLATFORMS.find((p) => p.key === key)?.label ?? 'Other';
}
