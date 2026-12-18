import crypto from 'node:crypto';

export type DirectLoginBrand =
  | 'apsystems'
  | 'deye'
  | 'goodwe'
  | 'intelbras'
  | 'growatt';

export const DIRECT_LOGIN_BRANDS: readonly DirectLoginBrand[] = [
  'apsystems',
  'deye',
  'goodwe',
  'intelbras',
  'growatt',
];

export function isDirectLoginBrand(value: unknown): value is DirectLoginBrand {
  return (
    typeof value === 'string' &&
    (DIRECT_LOGIN_BRANDS as readonly string[]).includes(value)
  );
}

interface StoredVaultRecord {
  username: string;
  passwordEnc: string;
  updatedAt: string;
  updatedBy?: string;
}

type StoredVaultMap = Partial<Record<DirectLoginBrand, StoredVaultRecord>>;

export interface ResolvedPortalLogin {
  username: string;
  password: string;
  source: 'vault' | 'env';
  updatedAt?: string;
}

export interface SafePortalCredentialMeta {
  configured: boolean;
  username?: string;
  source?: 'vault' | 'env';
  updatedAt?: string;
  needsReauth?: boolean;
}

const VAULT_CONFIG_ID = 'monitoramento_portal_creds_v1';
const VAULT_CACHE_TTL_MS = 45_000;
const SUPABASE_TIMEOUT_MS = 8_000;

// Fallback matches supabaseClient.ts; payload stored in system_configs.value is ALWAYS
// AES-256-GCM encrypted using a server-only secret key from process.env.
const DEFAULT_SUPABASE_URL = 'https://cisfqeaojyklgqgybzyq.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_CAf0jiXLUEm7xzmPc3QIOw_cK--MAEW';

let vaultCache: { expiresAt: number; map: StoredVaultMap } | null = null;
let ephemeralFallbackKey: Buffer | null = null;
const derivedKeyCache = new Map<string, Buffer>();
let pendingMigrationPromise: Promise<void> | null = null;

function readEnv(name: string): string {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

function getSupabaseRestConfig(): { url: string; apiKey: string } {
  const url = (readEnv('SUPABASE_URL') || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const apiKey =
    readEnv('SUPABASE_SERVICE_ROLE_KEY') ||
    readEnv('SUPABASE_ANON_KEY') ||
    DEFAULT_SUPABASE_ANON_KEY;
  return { url, apiKey };
}

function deriveVaultKey(material: string): Buffer {
  const existing = derivedKeyCache.get(material);
  if (existing) return existing;
  const derived = crypto.scryptSync(material, 'orner-solarsync-portal-vault-v1', 32);
  derivedKeyCache.set(material, derived);
  return derived;
}

/**
 * Prioritize PERMANENT, non-rotating secrets over GEMINI_API_KEY (which can rotate
 * across preview/container restarts and previously caused saved vault entries to
 * become undecryptable after session refresh).
 */
const STABLE_KEY_ENV_PRIORITY = [
  'CREDENTIAL_ENCRYPTION_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'FOXESS_API_KEY',
  'GROWATT_API_TOKEN',
  'APSYSTEMS_APP_SECRET',
  'GOODWE_PASSWORD',
  'SOLARMAN_PASSWORD',
  'GEMINI_API_KEY',
] as const;

function getCandidateEncryptionMaterials(): string[] {
  const seen = new Set<string>();
  const materials: string[] = [];
  for (const envName of STABLE_KEY_ENV_PRIORITY) {
    const val = readEnv(envName);
    if (val && !seen.has(val)) {
      seen.add(val);
      materials.push(val);
    }
  }
  return materials;
}

function getServerEncryptionKey(): { key: Buffer; persistent: boolean } {
  const materials = getCandidateEncryptionMaterials();
  if (materials.length === 0) {
    if (!ephemeralFallbackKey) {
      ephemeralFallbackKey = crypto.randomBytes(32);
    }
    return { key: ephemeralFallbackKey, persistent: false };
  }
  return { key: deriveVaultKey(materials[0]), persistent: true };
}

function encryptSecret(plaintext: string): { encoded: string; persistent: boolean } {
  const { key, persistent } = getServerEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    encoded: `v1:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`,
    persistent,
  };
}

function tryDecryptWithKey(encoded: string, key: Buffer): string | null {
  if (!encoded || !encoded.startsWith('v1:')) return null;
  const parts = encoded.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const ciphertext = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

function decryptSecretDetailed(encoded: string): {
  plaintext: string | null;
  usedSecondaryKey: boolean;
} {
  const materials = getCandidateEncryptionMaterials();
  if (materials.length === 0) {
    if (!ephemeralFallbackKey) return { plaintext: null, usedSecondaryKey: false };
    return {
      plaintext: tryDecryptWithKey(encoded, ephemeralFallbackKey),
      usedSecondaryKey: false,
    };
  }

  for (let i = 0; i < materials.length; i += 1) {
    const plain = tryDecryptWithKey(encoded, deriveVaultKey(materials[i]));
    if (plain !== null) {
      return { plaintext: plain, usedSecondaryKey: i > 0 };
    }
  }
  return { plaintext: null, usedSecondaryKey: false };
}

function decryptSecret(encoded: string): string | null {
  return decryptSecretDetailed(encoded).plaintext;
}

function scheduleVaultKeyMigration(
  brand: DirectLoginBrand,
  plaintext: string,
  mapSnapshot: StoredVaultMap,
): void {
  if (pendingMigrationPromise) return;
  const { persistent } = getServerEncryptionKey();
  if (!persistent) return;

  pendingMigrationPromise = (async () => {
    try {
      const existing = mapSnapshot[brand];
      if (!existing) return;
      const reEncrypted = encryptSecret(plaintext);
      if (!reEncrypted.persistent) return;
      const updatedMap: StoredVaultMap = {
        ...mapSnapshot,
        [brand]: {
          ...existing,
          passwordEnc: reEncrypted.encoded,
        },
      };
      const ok = await persistVaultToSupabase(updatedMap);
      if (ok) {
        vaultCache = {
          expiresAt: Date.now() + VAULT_CACHE_TTL_MS,
          map: updatedMap,
        };
      }
    } catch {
      // Non-fatal background migration
    } finally {
      pendingMigrationPromise = null;
    }
  })();
}

async function fetchVaultFromSupabase(): Promise<StoredVaultMap | null> {
  const { url, apiKey } = getSupabaseRestConfig();
  try {
    const resp = await fetch(
      `${url}/rest/v1/system_configs?id=eq.${encodeURIComponent(VAULT_CONFIG_ID)}&select=id,value&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
      },
    );
    if (!resp.ok) return null;
    const rows = (await resp.json()) as Array<{ id?: string; value?: string }>;
    const rawValue = rows?.[0]?.value;
    if (!rawValue || typeof rawValue !== 'string') return {};
    const parsed = JSON.parse(rawValue) as StoredVaultMap;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return null;
  }
}

async function persistVaultToSupabase(map: StoredVaultMap): Promise<boolean> {
  const { url, apiKey } = getSupabaseRestConfig();
  try {
    const resp = await fetch(`${url}/rest/v1/system_configs`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: VAULT_CONFIG_ID,
        value: JSON.stringify(map),
      }),
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function loadPortalVaultMap(force = false): Promise<StoredVaultMap> {
  if (!force && vaultCache && Date.now() < vaultCache.expiresAt) {
    return vaultCache.map;
  }
  const remote = await fetchVaultFromSupabase();
  if (remote !== null) {
    vaultCache = {
      expiresAt: Date.now() + VAULT_CACHE_TTL_MS,
      map: remote,
    };
    return remote;
  }
  // If Supabase is temporarily unreachable, keep the existing in-memory cache if present
  if (vaultCache) {
    return vaultCache.map;
  }
  return {};
}

function getEnvLoginForBrand(brand: DirectLoginBrand): ResolvedPortalLogin | null {
  switch (brand) {
    case 'apsystems': {
      const username = readEnv('APSYSTEMS_USERNAME');
      const password = readEnv('APSYSTEMS_PASSWORD');
      return username && password
        ? { username, password, source: 'env' }
        : null;
    }
    case 'deye': {
      const username = readEnv('SOLARMAN_USERNAME') || readEnv('SOLARMAN_EMAIL');
      const password = readEnv('SOLARMAN_PASSWORD');
      return username && password
        ? { username, password, source: 'env' }
        : null;
    }
    case 'goodwe': {
      const username = readEnv('GOODWE_ACCOUNT');
      const password = readEnv('GOODWE_PASSWORD');
      return username && password
        ? { username, password, source: 'env' }
        : null;
    }
    case 'intelbras': {
      const username = readEnv('INTELBRAS_USERNAME') || readEnv('INTELBRAS_EMAIL');
      const password = readEnv('INTELBRAS_PASSWORD');
      return username && password
        ? { username, password, source: 'env' }
        : null;
    }
    case 'growatt': {
      const username = readEnv('GROWATT_USERNAME');
      const password = readEnv('GROWATT_PASSWORD');
      return username && password
        ? { username, password, source: 'env' }
        : null;
    }
  }
}

export async function getResolvedPortalLogin(
  brand: DirectLoginBrand,
): Promise<ResolvedPortalLogin | null> {
  const map = await loadPortalVaultMap();
  const stored = map[brand];
  if (stored?.username && stored?.passwordEnc) {
    const { plaintext, usedSecondaryKey } = decryptSecretDetailed(stored.passwordEnc);
    if (plaintext) {
      if (usedSecondaryKey) {
        scheduleVaultKeyMigration(brand, plaintext, map);
      }
      return {
        username: stored.username,
        password: plaintext,
        source: 'vault',
        updatedAt: stored.updatedAt,
      };
    }
  }
  return getEnvLoginForBrand(brand);
}

export async function getSafePortalCredentialMeta(
  brand: DirectLoginBrand,
): Promise<SafePortalCredentialMeta> {
  const map = await loadPortalVaultMap();
  const stored = map[brand];
  if (stored?.username && stored?.passwordEnc) {
    const { plaintext, usedSecondaryKey } = decryptSecretDetailed(stored.passwordEnc);
    if (plaintext) {
      if (usedSecondaryKey) {
        scheduleVaultKeyMigration(brand, plaintext, map);
      }
      return {
        configured: true,
        username: stored.username,
        source: 'vault',
        updatedAt: stored.updatedAt,
      };
    }
  }
  const envCred = getEnvLoginForBrand(brand);
  if (envCred) {
    return {
      configured: true,
      username: envCred.username,
      source: 'env',
    };
  }
  if (stored?.username && stored?.passwordEnc) {
    return {
      configured: false,
      username: stored.username,
      source: 'vault',
      updatedAt: stored.updatedAt,
      needsReauth: true,
    };
  }
  return { configured: false };
}

export async function savePortalCredential(
  brand: DirectLoginBrand,
  input: {
    username: string;
    password?: string;
    updatedBy?: string;
  },
): Promise<{ ok: true; persisted: boolean; username: string; updatedAt: string } | { ok: false; error: string }> {
  const cleanUser = input.username.trim();
  const cleanPass = typeof input.password === 'string' ? input.password : '';

  if (!cleanUser || cleanUser.length > 160) {
    return {
      ok: false,
      error: 'Informe um nome de usuário ou e-mail válido.',
    };
  }

  const currentMap = { ...(await loadPortalVaultMap(true)) };
  const existing = currentMap[brand];

  let passwordEnc: string;
  let persistent = true;

  if (cleanPass.length > 0) {
    if (cleanPass.length > 256) {
      return { ok: false, error: 'Senha excede o tamanho máximo permitido.' };
    }
    const encrypted = encryptSecret(cleanPass);
    passwordEnc = encrypted.encoded;
    persistent = encrypted.persistent;
  } else if (existing?.passwordEnc && decryptSecret(existing.passwordEnc)) {
    // Allow updating just the username while preserving the previously stored encrypted password
    passwordEnc = existing.passwordEnc;
    persistent = getServerEncryptionKey().persistent;
  } else {
    return {
      ok: false,
      error: 'Informe a senha de acesso do portal.',
    };
  }

  const updatedAt = new Date().toISOString();
  currentMap[brand] = {
    username: cleanUser,
    passwordEnc,
    updatedAt,
    updatedBy: input.updatedBy?.trim().slice(0, 120) || undefined,
  };

  vaultCache = {
    expiresAt: Date.now() + VAULT_CACHE_TTL_MS,
    map: currentMap,
  };

  let persisted = false;
  if (persistent) {
    persisted = await persistVaultToSupabase(currentMap);
  }

  return {
    ok: true,
    persisted,
    username: cleanUser,
    updatedAt,
  };
}

export async function deletePortalCredential(
  brand: DirectLoginBrand,
): Promise<{ ok: boolean; persisted: boolean }> {
  const currentMap = { ...(await loadPortalVaultMap(true)) };
  delete currentMap[brand];

  vaultCache = {
    expiresAt: Date.now() + VAULT_CACHE_TTL_MS,
    map: currentMap,
  };

  const persisted = getServerEncryptionKey().persistent
    ? await persistVaultToSupabase(currentMap)
    : false;

  return { ok: true, persisted };
}

function readHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string {
  if (!headers) return '';
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (typeof direct === 'string') return direct.trim();
  if (Array.isArray(direct) && typeof direct[0] === 'string') {
    return direct[0].trim();
  }
  return '';
}

export async function verifyPortalCredentialCaller(
  headers: Record<string, string | string[] | undefined> | undefined,
): Promise<
  | { ok: true; userId: string; email: string }
  | { ok: false; status: number; error: string }
> {
  const userId = readHeaderValue(headers, 'x-orner-user-id');
  const email = readHeaderValue(headers, 'x-orner-user-email').toLowerCase();

  if (!userId || !email || userId.length > 120 || email.length > 160 || !email.includes('@')) {
    return {
      ok: false,
      status: 401,
      error: 'Faça login no sistema para gerenciar credenciais de integração.',
    };
  }

  const { url, apiKey } = getSupabaseRestConfig();
  try {
    const userResp = await fetch(
      `${url}/rest/v1/system_users?id=eq.${encodeURIComponent(userId)}&email=eq.${encodeURIComponent(email)}&select=id,email,active,profileId&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
      },
    );

    if (!userResp.ok) {
      return {
        ok: false,
        status: 503,
        error: 'Não foi possível validar sua sessão no banco de dados. Tente novamente.',
      };
    }

    const rows = (await userResp.json()) as Array<{
      id?: string;
      email?: string;
      active?: boolean;
      profileId?: string;
    }>;

    const userRow = rows?.[0];
    if (!userRow || userRow.active === false) {
      return {
        ok: false,
        status: 403,
        error: 'Usuário não autorizado ou inativo para alterar credenciais.',
      };
    }

    // Verify profile permissions when user is not the root admin profile ('001')
    const profileId = String(userRow.profileId || '').trim();
    if (profileId && profileId !== '001' && profileId.toLowerCase() !== 'admin') {
      const profResp = await fetch(
        `${url}/rest/v1/user_profiles?id=eq.${encodeURIComponent(profileId)}&select=id,permissions&limit=1`,
        {
          method: 'GET',
          headers: {
            apikey: apiKey,
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
        },
      ).catch(() => null);

      if (profResp && profResp.ok) {
        const profRows = (await profResp.json()) as Array<{
          permissions?: string[];
        }>;
        const perms = profRows?.[0]?.permissions;
        if (
          Array.isArray(perms) &&
          !perms.includes('MONITORAMENTO_INTEGRACOES') &&
          !perms.includes('MONITORAMENTO') &&
          !perms.includes('MONITORAMENTO_MENU')
        ) {
          return {
            ok: false,
            status: 403,
            error: 'Seu perfil não possui permissão para gerenciar integrações de monitoramento.',
          };
        }
      }
    }

    return { ok: true, userId, email };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Falha temporária ao validar permissões do usuário.',
    };
  }
}
