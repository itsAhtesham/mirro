export type Service = 'api' | 'sync' | 'worker'

export interface Health {
  service: Service
  status: 'ok'
}
