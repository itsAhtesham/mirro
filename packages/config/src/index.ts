import { isIP } from 'node:net'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { z } from 'zod'
import type { Service } from '@mirro/shared'

const defaults = { api: 4100, sync: 4101, worker: 4102 } satisfies Record<Service, number>
const port = z
  .string()
  .regex(/^[0-9]+$/)
  .transform(Number)
  .pipe(z.int().min(1).max(65535))

export function servicePort(service: Service, env: NodeJS.ProcessEnv): number {
  const key = `${service.toUpperCase()}_PORT`
  const value = env[key]
  if (value === undefined) return defaults[service]

  const result = port.safeParse(value)
  if (!result.success) throw new Error(`${key} must be an integer between 1 and 65535`)
  return result.data
}

export function loadPort(service: Service): number {
  const file = new URL('../../../.env', import.meta.url)
  if (existsSync(file)) loadEnvFile(file)
  return servicePort(service, process.env)
}

export function appMode(env: NodeJS.ProcessEnv) {
  if (env.MIRRO_DEMO === 'true') {
    if (env.MIRRO_AUTH === 'true' || env.NODE_ENV?.trim().toLowerCase() === 'production')
      throw new Error('Demo identities cannot be enabled with accounts or in production')
    return 'demo'
  }
  return env.MIRRO_AUTH === 'true' || env.NODE_ENV === 'production' ? 'accounts' : 'preview'
}

export function evaluationEnabled(env: NodeJS.ProcessEnv) {
  return appMode(env) === 'accounts' && env.EVAL_ENABLED === 'true'
}

// Only accept explicit upstream IPs. A proxy must overwrite X-Forwarded-For.
export function trustedProxies(env: NodeJS.ProcessEnv) {
  const entries =
    env.TRUSTED_PROXIES?.split(',')
      .map((value) => value.trim())
      .filter(Boolean) ?? []
  if (entries.some((address) => !isIP(address)))
    throw new Error('TRUSTED_PROXIES must contain IP addresses')
  return entries.length ? entries : false
}
