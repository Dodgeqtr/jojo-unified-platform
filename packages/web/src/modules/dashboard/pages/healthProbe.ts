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
): Promise<ServiceStatus> {
  const start = Date.now()
  let status: HealthStatus = 'unknown'
  try {
    const response = await fetcher(`${svc.url}/health`, { signal: AbortSignal.timeout(3000), redirect: 'error' })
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

export function normalizeDashboardStatus(status: unknown): DashboardStatus {
  return status === 'operational' || status === 'degraded' ? status : 'unknown'
}
