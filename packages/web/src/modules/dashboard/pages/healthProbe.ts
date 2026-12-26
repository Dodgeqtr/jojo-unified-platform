export type HealthStatus = 'active' | 'unknown' | 'error'

export interface ServiceStatus {
  name: string
  status: HealthStatus
  url: string
  latency: number
  expectedService?: string
}

export async function probeServiceHealth(
  svc: ServiceStatus,
  fetcher: typeof fetch = fetch,
  signal: AbortSignal = AbortSignal.timeout(3000),
): Promise<ServiceStatus> {
  const start = Date.now()
  let status: HealthStatus = 'unknown'
  try {
    const response = await fetcher(`${svc.url}/health`, { signal, redirect: 'error' })
    if (!response.ok) {
      status = 'error'
    } else {
      const data: unknown = await response.json()
      if (data && typeof data === 'object' && 'status' in data) {
        // Only an independently identified service may be credited as healthy.
        const serviceMatches = Boolean(svc.expectedService) &&
          ('service' in data && data.service === svc.expectedService)
        if (serviceMatches && (data.status === 'ok' || data.status === 'healthy')) {
          status = 'active'
        } else if (serviceMatches && (data.status === 'error' || data.status === 'unhealthy' || data.status === 'degraded')) {
          status = 'error'
        }
      }
    }
  } catch {
    // A failed or non-JSON health probe is unverified. Never use a generic root page as health evidence.
  }
  return { ...svc, status, latency: Date.now() - start }
}

export type DashboardStatus = 'operational' | 'degraded' | 'unknown'

export type DashboardSnapshot = {
  status: DashboardStatus
  workflows: { active: number | null; total: number | null }
  contacts: number | null
  properties: number | null
}

export function unknownDashboardSnapshot(): DashboardSnapshot {
  return { status: 'unknown', workflows: { active: null, total: null }, contacts: null, properties: null }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isCount(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

export function parseDashboardSnapshot(value: unknown): DashboardSnapshot {
  if (!isRecord(value) || !isRecord(value.workflows) || !isRecord(value.services)) return unknownDashboardSnapshot()
  const { system_status, contacts, properties, workflows, services } = value
  const { active, total } = workflows
  if (system_status !== 'operational' && system_status !== 'degraded') return unknownDashboardSnapshot()
  if (!isCount(contacts) || !isCount(properties) || !isCount(active) || !isCount(total)) return unknownDashboardSnapshot()
  if ((active === null) !== (total === null) || (active !== null && total !== null && active > total)) return unknownDashboardSnapshot()

  const n8nHealthy = services.n8n === 'active'
  const databaseHealthy = services.database === 'connected'
  if (services.n8n !== 'active' && services.n8n !== 'unavailable') return unknownDashboardSnapshot()
  if (services.database !== 'connected' && services.database !== 'unavailable') return unknownDashboardSnapshot()
  if (services.crm !== (databaseHealthy ? 'active' : 'unknown')) return unknownDashboardSnapshot()
  if (n8nHealthy !== (active !== null && total !== null)) return unknownDashboardSnapshot()
  if (databaseHealthy !== (contacts !== null && properties !== null)) return unknownDashboardSnapshot()
  if ((system_status === 'operational') !== (n8nHealthy && databaseHealthy)) return unknownDashboardSnapshot()

  return { status: system_status, workflows: { active, total }, contacts, properties }
}

export async function fetchDashboardSnapshot(
  fetcher: typeof fetch = fetch,
  signal: AbortSignal = AbortSignal.timeout(3000),
): Promise<DashboardSnapshot> {
  try {
    const response = await fetcher('http://localhost:3000/api/dashboard', { signal, redirect: 'error' })
    if (!response.ok) return unknownDashboardSnapshot()
    return parseDashboardSnapshot(await response.json())
  } catch {
    return unknownDashboardSnapshot()
  }
}

export function createRefreshCoordinator<T>(
  load: (signal: AbortSignal) => Promise<T>,
  commit: (value: T) => void,
  fallback: () => T,
  timeoutMs = 3000,
) {
  let disposed = false
  let pending: AbortController | null = null
  return {
    async refresh() {
      if (disposed || pending) return
      const controller = new AbortController()
      pending = controller
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const aborted = new Promise<T>(resolve => {
          controller.signal.addEventListener('abort', () => resolve(fallback()), { once: true })
        })
        const loaded = Promise.resolve().then(() => controller.signal.aborted ? fallback() : load(controller.signal)).catch(() => fallback())
        const result = await Promise.race([loaded, aborted])
        if (!disposed && pending === controller) commit(controller.signal.aborted ? fallback() : result)
      } finally {
        clearTimeout(timer)
        if (pending === controller) pending = null
      }
    },
    dispose() {
      disposed = true
      pending?.abort()
    },
  }
}

export type StorageCounters = { total_gb: number; used_gb: number; free_gb: number }
export type StorageSnapshot = {
  master: string
  disk_g_connected: boolean | null
  storage: StorageCounters | null
}

function isCapacity(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function parseStorageSnapshot(value: unknown): StorageSnapshot | null {
  if (!isRecord(value) || typeof value.master !== 'string' || !value.master.trim() || typeof value.disk_g_connected !== 'boolean') return null
  // The proxy has no published Hub schema. The legacy UI accepts a string sentinel;
  // treat it only as unavailable capacity/connection evidence, never as green health.
  if (typeof value.storage === 'string') {
    return value.storage.trim() ? { master: value.master, disk_g_connected: null, storage: null } : null
  }
  if (!isRecord(value.storage)) return null
  const { total_gb, used_gb, free_gb } = value.storage
  if (!isCapacity(total_gb) || !isCapacity(used_gb) || !isCapacity(free_gb) || total_gb === 0 || used_gb > total_gb || free_gb > total_gb) return null
  return {
    master: value.master,
    disk_g_connected: value.disk_g_connected,
    storage: { total_gb, used_gb, free_gb },
  }
}

export async function fetchStorageSnapshot(
  fetcher: typeof fetch = fetch,
  signal: AbortSignal = AbortSignal.timeout(3000),
): Promise<StorageSnapshot | null> {
  try {
    const response = await fetcher('http://localhost:3000/api/system/storage', { signal, redirect: 'error' })
    if (!response.ok) return null
    return parseStorageSnapshot(await response.json())
  } catch {
    return null
  }
}
