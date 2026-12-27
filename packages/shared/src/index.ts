export type Service = 'api' | 'sync' | 'worker'

export interface Health {
  service: Service
  status: 'ok'
}
export * from './auth.js'
export * from './demo.js'
export * from './workspaces.js'
export * from './discussion.js'
export * from './ai.js'
