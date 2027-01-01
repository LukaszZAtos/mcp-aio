/* R604: shared types for the public site performance audit shown in the console. */
export type PerformanceDevice = 'mobile' | 'desktop'
export type PerformanceLang = 'en' | 'pl' | 'de' | 'es' | 'fr' | 'uk'

export interface LighthouseMetrics {
  performance: number
  accessibility: number
  bestPractices: number
  seo: number
  lcpMs: number
  cls: number
  tbtMs: number
  ttfbMs: number
  weightBytes: number
}

export interface FieldMetrics {
  lcpMs: number
  cls: number
  inpMs: number
  inpBelow16ms?: boolean
  ttfbMs: number
  jsBytes: number
  fontBytes: number
  imageBytes: number
  totalBytes: number
}

export interface PerformanceSnapshot {
  lighthouse: LighthouseMetrics
  field: FieldMetrics
}

export interface PerformancePage {
  lang: PerformanceLang
  path: string
  before: Record<PerformanceDevice, PerformanceSnapshot>
  after: Record<PerformanceDevice, PerformanceSnapshot>
}

export interface PerformanceAuditReport {
  ok: boolean
  generatedAt: string
  source: string
  liveUrl: string
  beforeBuildId: string
  afterBuildId: string
  ciRuns: { before: number; after: number }
  measurement: { mobile: string; desktop: string }
  pages: PerformancePage[]
  error?: string
}

export type PerformanceMetrics = keyof Pick<FieldMetrics, 'lcpMs' | 'cls' | 'inpMs' | 'ttfbMs'>
