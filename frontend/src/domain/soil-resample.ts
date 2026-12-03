/**
 * 土样补采办理 —— 领域核心（框架无关，可直接单测）。
 *
 * 业务主线：
 * 1. 手机端按采样计划项录入化验结果，「零值 / 低于检出限 / 没有结果」三类必须分别记录；
 * 2. 只有「没有结果（未回回单）」的计划缺项才能发起土样补采通知，一张通知只对应一项缺样；
 * 3. 同一缺项存在进行中的通知时，无论几位负责人同时提交，都只能派一次；
 * 4. 通知派发为补采任务时必须写明空项原因，采样员可以领走并接着办；
 * 5. 补采员开始工作时核对迟到的原化验单证据，并记录确认人，全程可追溯；
 * 6. 无效化验单只能回查，不能作为证据确认，也不能直接完成补采。
 */

export const FEATURE_KEY = 'soil_resample'
export const FEATURE_NAME = '土样补采'
export const STORAGE_KEY = 'field-patrol:soil-resample:v1'

/** 化验结果的四种记录形态；后三种是题目要求必须分别记录的特殊形态。 */
export type ResultKind = '正常数值' | '零值' | '低于检出限' | '没有结果'

export const RESULT_KINDS: ResultKind[] = ['正常数值', '零值', '低于检出限', '没有结果']

/** 题目点名必须分别记录的三类结果。 */
export const SPECIAL_RESULT_KINDS: ResultKind[] = ['零值', '低于检出限', '没有结果']

export const RESULT_KIND_HINT: Record<ResultKind, string> = {
  正常数值: '化验单回报了具体数值',
  零值: '检测结果恰好为 0，单独记为零值，不能与缺项混同',
  低于检出限: '结果小于检出限，记为 < 检出限，不得写成 0',
  没有结果: '实验室未回化验单（未回回单），即缺样',
}

export type ReportValidity = '有效' | '无效'

export type NoticeStatus =
  | '待派发'
  | '已派发'
  | '已领取'
  | '证据核对中'
  | '已完成'
  | '已撤销'

export const NOTICE_STATUS_ORDER: NoticeStatus[] = [
  '待派发',
  '已派发',
  '已领取',
  '证据核对中',
  '已完成',
  '已撤销',
]

/** 仍在办理链条上、占用该计划缺项的通知状态（防重复派单的依据）。 */
export const ACTIVE_NOTICE_STATUSES: NoticeStatus[] = ['待派发', '已派发', '已领取', '证据核对中']

export type DispatchStatus = '待领取' | '进行中' | '已完成' | '已取消'

export type EvidenceDecision = '接受迟到原单' | '仍需补采'

export type MissingReasonCode =
  | 'LAB_NO_RECEIPT'
  | 'RECEIPT_LOST'
  | 'SAMPLE_DAMAGED'
  | 'SAMPLE_NOT_ARRIVED'

/** 未回回单空项的原因目录：任务派发时必须把原因讲清楚。 */
export const MISSING_REASONS: Record<
  MissingReasonCode,
  { code: MissingReasonCode; label: string; detail: string }
> = {
  LAB_NO_RECEIPT: {
    code: 'LAB_NO_RECEIPT',
    label: '实验室未回化验单',
    detail: '样本已送出，截至派发时实验室仍未返回化验单/回单，该计划项为空项',
  },
  RECEIPT_LOST: {
    code: 'RECEIPT_LOST',
    label: '回单遗失未归档',
    detail: '实验室称已出报告但回单未归档或途中遗失，原资料待补，需采样员续办核对',
  },
  SAMPLE_DAMAGED: {
    code: 'SAMPLE_DAMAGED',
    label: '样本破损污染',
    detail: '运输或交接中样本破损、污染，实验室无法出具有效结果',
  },
  SAMPLE_NOT_ARRIVED: {
    code: 'SAMPLE_NOT_ARRIVED',
    label: '样本未送达实验室',
    detail: '样本未按时送达实验室，没有任何检测结果与回单',
  },
}

export const DEFAULT_MISSING_REASON: MissingReasonCode = 'LAB_NO_RECEIPT'

/** 采样计划中的一个计划项（计划内的一项土样 / 一个缺样候选）。 */
export interface PlanItem {
  id: string
  planNo: string
  plotCode: string
  pointName: string
  itemCode: string
  indicator: string
  sampler: string
  owner: string
  plannedDate: string
}

/** 手机端录入的一条结果记录（零值 / 低于检出限 / 没有结果 各自独立）。 */
export interface SampleResultRecord {
  id: string
  planItemId: string
  plotCode: string
  itemCode: string
  pointName: string
  indicator: string
  kind: ResultKind
  /** 规范数值：零值为 0；正常数值为测量值；低于检出限与没有结果为 null（绝不把低于检出限压成 0）。 */
  value: number | null
  detectionLimit: number | null
  /** 展示文本：0 / <0.5 / 92 / 未回。 */
  display: string
  source: '手机录入' | '补采样本' | '原单补录'
  reporter: string
  recordedAt: string
  reportNo?: string
  noticeId?: string
}

/** 化验单（含迟到补录的原化验单与无效化验单）。 */
export interface LabReport {
  id: string
  reportNo: string
  planItemId: string
  plotCode: string
  pointName: string
  itemCode: string
  indicator: string
  resultKind: ResultKind
  value: number | null
  detectionLimit: number | null
  display: string
  validity: ReportValidity
  invalidReason?: string
  arrivedAt: string
  registeredAt: string
  evidenceRef?: string
  /** 样本归属负责人（结果归属可追到这个人）。 */
  owner: string
  /** 迟到结果的确认人；未核对确认为 null。 */
  confirmedBy: string | null
  confirmedAt: string | null
  confirmNote?: string
  reviews: LabReportReview[]
}

export interface LabReportReview {
  reviewer: string
  at: string
  note?: string
}

export interface AuditEvent {
  at: string
  actor: string
  action: string
  detail: string
  planItemId?: string
  noticeId?: string
  reportId?: string
}

/** 补采员开始工作后对迟到样本证据的核对与确认记录（确认人可追溯）。 */
export interface EvidenceCheck {
  id: string
  noticeId: string
  reportId: string | null
  reportNo: string | null
  checkedBy: string
  checkedAt: string
  confirmer: string
  confirmedAt: string
  evidenceMatched: boolean
  decision: EvidenceDecision
  note?: string
}

/** 土样补采通知：一张通知严格对应一个计划缺样项。 */
export interface ResampleNotice {
  id: string
  noticeNo: string
  requestId?: string
  planItemId: string
  planNo: string
  plotCode: string
  itemCode: string
  pointName: string
  indicator: string
  reasonCode: MissingReasonCode
  reason: string
  initiator: string
  createdAt: string
  status: NoticeStatus
  dispatchId?: string
  claimer?: string
  claimedAt?: string
  startedBy?: string
  startedAt?: string
  evidenceCheck?: EvidenceCheck
  resampleResultId?: string
  resolution?: 'LATE_ORIGINAL_CONFIRMED' | 'RESAMPLE_DONE'
  completedAt?: string
  completer?: string
  cancelReason?: string
  audits: AuditEvent[]
}

/** 任务派发单：关联一张补采通知，承载空项原因与领取/执行信息。 */
export interface DispatchOrder {
  id: string
  dispatchNo: string
  noticeId: string
  noticeNo: string
  planItemId: string
  planNo: string
  plotCode: string
  itemCode: string
  pointName: string
  indicator: string
  title: string
  reason: string
  reasonCodeLabel: string
  assignee: string
  dispatcher: string
  dueDate: string
  status: DispatchStatus
  createdAt: string
  claimedBy?: string
  claimedAt?: string
  taskAssignRowId?: number
  completedAt?: string
}

export interface ResampleState {
  version: number
  planItems: PlanItem[]
  results: SampleResultRecord[]
  reports: LabReport[]
  notices: ResampleNotice[]
  dispatches: DispatchOrder[]
  audits: AuditEvent[]
  sequences: { notice: number; dispatch: number; result: number; report: number; check: number }
}

export interface OpResult<T = undefined> {
  ok: boolean
  message: string
  data?: T
}

export interface ClassifiedResult {
  ok: boolean
  errors: string[]
  kind: ResultKind
  value: number | null
  detectionLimit: number | null
  display: string
}

export interface TraceChain {
  planItem: PlanItem
  attribution: { owner: string; sampler: string }
  phoneResults: SampleResultRecord[]
  reports: LabReport[]
  notices: ResampleNotice[]
  dispatches: DispatchOrder[]
  latestConfirmed: {
    reportNo: string
    display: string
    kind: ResultKind
    value: number | null
    detectionLimit: number | null
    confirmer: string
    confirmedAt: string
    owner: string
    validity: ReportValidity
  } | null
  resampleResult: SampleResultRecord | null
  auditTrail: AuditEvent[]
}

export function pad4(n: number): string {
  return String(n).padStart(4, '0')
}

/** 统一时间戳格式：YYYY-MM-DD HH:mm:ss。传入 at 时原样使用（便于测试）。 */
export function stamp(at?: string | Date): string {
  if (at !== undefined) {
    if (typeof at === 'string') return at
    return formatDate(at)
  }
  return formatDate(new Date())
}

function formatDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  if (Number.isInteger(n)) return String(n)
  return String(Number(n.toFixed(6)))
}

/**
 * 把手机录入的原始值按结果分类规范化。
 * 关键不变量：
 * - 零值的规范值恒为 0；
 * - 低于检出限的规范值恒为 null，并保留检出限与 <DL 展示，绝不写成 0；
 * - 没有结果不带任何数值。
 */
export function classifyPhoneResult(input: {
  kind: ResultKind
  value?: string | number | null
  detectionLimit?: string | number | null
}): ClassifiedResult {
  const kind = input.kind
  const rawValue = input.value === null || input.value === undefined ? '' : String(input.value).trim()
  const rawDl =
    input.detectionLimit === null || input.detectionLimit === undefined
      ? ''
      : String(input.detectionLimit).trim()
  const errors: string[] = []

  if (kind === '零值') {
    if (rawValue !== '') {
      const v = Number(rawValue)
      if (!Number.isFinite(v)) {
        errors.push('零值记录的数值必须是数字 0')
      } else if (v !== 0) {
        errors.push('零值记录的数值必须为 0；非零结果请选择「正常数值」')
      }
    }
    return { ok: errors.length === 0, errors, kind, value: 0, detectionLimit: null, display: '0' }
  }

  if (kind === '低于检出限') {
    const dl = Number(rawDl)
    const dlValid = rawDl !== '' && Number.isFinite(dl) && dl > 0
    if (!dlValid) errors.push('低于检出限必须填写大于 0 的检出限值')
    if (rawValue !== '') {
      const v = Number(rawValue)
      if (Number.isFinite(v) && dlValid && v >= dl) {
        errors.push(`录入值 ${formatNumber(v)} 不低于检出限 ${formatNumber(dl)}，应按「正常数值」记录`)
      }
    }
    return {
      ok: errors.length === 0,
      errors,
      kind,
      value: null,
      detectionLimit: dlValid ? dl : null,
      display: dlValid ? `<${formatNumber(dl)}` : '低于检出限',
    }
  }

  if (kind === '没有结果') {
    return { ok: true, errors, kind, value: null, detectionLimit: null, display: '未回' }
  }

  // 正常数值
  const v = Number(rawValue)
  if (rawValue === '' || !Number.isFinite(v)) {
    errors.push('正常数值必须填写数字结果')
  } else if (v < 0) {
    errors.push('检测结果不能为负数')
  }
  return {
    ok: errors.length === 0,
    errors,
    kind,
    value: Number.isFinite(v) ? v : null,
    detectionLimit: null,
    display: Number.isFinite(v) ? formatNumber(v) : '无效数值',
  }
}

/** 化验单结果展示（与手机录入同一套分类规则）。 */
export function reportDisplay(report: Pick<LabReport, 'resultKind' | 'value' | 'detectionLimit'>): string {
  if (report.resultKind === '零值') return '0'
  if (report.resultKind === '低于检出限') {
    return report.detectionLimit !== null ? `<${formatNumber(report.detectionLimit)}` : '低于检出限'
  }
  if (report.resultKind === '没有结果') return '未回'
  return report.value === null ? '—' : formatNumber(report.value)
}

/** 生成派发给采样员的空项原因说明（必须解释「为什么是空项 / 未回回单」）。 */
export function buildMissingReason(item: PlanItem, code: MissingReasonCode = DEFAULT_MISSING_REASON): string {
  const meta = MISSING_REASONS[code] ?? MISSING_REASONS[DEFAULT_MISSING_REASON]
  return [
    `空项原因说明：计划项 ${item.itemCode}（${item.plotCode} · ${item.pointName} · ${item.indicator}）当前没有化验结果回单，属于未回回单的空项。`,
    `原因归类：${meta.label}——${meta.detail}。`,
    '请采样员核对样本与回单后接着办理：可领取补采任务，出发前核对迟到的原化验单证据；确无有效原单时按同地块缺项发起并完成土样补采。',
  ].join('')
}

export function latestResultFor(state: ResampleState, planItemId: string): SampleResultRecord | undefined {
  let latest: SampleResultRecord | undefined
  for (const record of state.results) {
    if (record.planItemId === planItemId) latest = record
  }
  return latest
}

/** 计划项是否为「未回缺样」：以手机端明确录入的「没有结果」为准。 */
export function isMissingItem(state: ResampleState, item: PlanItem): boolean {
  return latestResultFor(state, item.id)?.kind === '没有结果'
}

export function missingPlanItems(state: ResampleState): PlanItem[] {
  return state.planItems.filter((item) => isMissingItem(state, item))
}

/** 同一计划项上仍在链条中的补采通知（防重 / 并发派单的核心查询）。 */
export function activeNoticeForItem(
  state: ResampleState,
  planItemId: string,
  excludeNoticeId?: string,
): ResampleNotice | undefined {
  return state.notices.find(
    (notice) =>
      notice.planItemId === planItemId &&
      notice.id !== excludeNoticeId &&
      ACTIVE_NOTICE_STATUSES.includes(notice.status),
  )
}

export function dispatchForNotice(state: ResampleState, noticeId: string): DispatchOrder | undefined {
  return state.dispatches.find((dispatch) => dispatch.noticeId === noticeId)
}

/** 某计划项相关的全部化验单（含迟到单与无效单），按到达时间排序。 */
export function reportsForPlanItem(state: ResampleState, planItemId: string): LabReport[] {
  return state.reports
    .filter((report) => report.planItemId === planItemId)
    .sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))
}

export function noticesForPlanItem(state: ResampleState, planItemId: string): ResampleNotice[] {
  return state.notices
    .filter((notice) => notice.planItemId === planItemId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** 汇总看板指标。 */
export function computeStats(state: ResampleState) {
  const countKind = (kind: ResultKind) => state.results.filter((r) => r.kind === kind).length
  return {
    planItems: state.planItems.length,
    zero: countKind('零值'),
    belowDetectionLimit: countKind('低于检出限'),
    noResult: countKind('没有结果'),
    missingItems: missingPlanItems(state).length,
    noticesTotal: state.notices.length,
    noticesActive: state.notices.filter((n) => ACTIVE_NOTICE_STATUSES.includes(n.status)).length,
    claimed: state.notices.filter((n) => n.status === '已领取' || n.status === '证据核对中').length,
    completed: state.notices.filter((n) => n.status === '已完成').length,
    cancelled: state.notices.filter((n) => n.status === '已撤销').length,
    reportsTotal: state.reports.length,
    invalidReports: state.reports.filter((r) => r.validity === '无效').length,
  }
}

/** 全链路追溯：计划项 → 归属 → 三类录入 → 化验单确认人 → 通知/派发/领取/核对 → 审计。 */
export function buildTraceChain(state: ResampleState, planItemId: string): TraceChain | null {
  const planItem = state.planItems.find((item) => item.id === planItemId)
  if (!planItem) return null
  const phoneResults = state.results.filter((r) => r.planItemId === planItemId)
  const reports = reportsForPlanItem(state, planItemId)
  const notices = noticesForPlanItem(state, planItemId)
  const dispatches = state.dispatches.filter((d) => d.planItemId === planItemId)
  const confirmed = reports
    .filter((r) => r.validity === '有效' && r.confirmedBy)
    .sort((a, b) => String(b.confirmedAt).localeCompare(String(a.confirmedAt)))
  const latestConfirmed = confirmed.length
    ? {
        reportNo: confirmed[0].reportNo,
        display: reportDisplay(confirmed[0]),
        kind: confirmed[0].resultKind,
        value: confirmed[0].value,
        detectionLimit: confirmed[0].detectionLimit,
        confirmer: confirmed[0].confirmedBy as string,
        confirmedAt: confirmed[0].confirmedAt as string,
        owner: confirmed[0].owner,
        validity: confirmed[0].validity,
      }
    : null
  const resampleResult =
    phoneResults.find((r) => r.source === '补采样本') ??
    state.results.find((r) => r.noticeId && notices.some((n) => n.id === r.noticeId && n.planItemId === planItemId)) ??
    null
  const noticeIds = new Set(notices.map((n) => n.id))
  const auditTrail = state.audits
    .filter((a) => a.planItemId === planItemId || (a.noticeId && noticeIds.has(a.noticeId)) || (a.reportId && reports.some((r) => r.id === a.reportId)))
    .sort((a, b) => a.at.localeCompare(b.at))
  return {
    planItem,
    attribution: { owner: planItem.owner, sampler: planItem.sampler },
    phoneResults,
    reports,
    notices,
    dispatches,
    latestConfirmed,
    resampleResult,
    auditTrail,
  }
}

/** 首次打开 / 重置时的示例采样计划与一张可回查的无效化验单。 */
export function createSeedState(): ResampleState {
  const planItems: PlanItem[] = [
    {
      id: 'PI-01',
      planNo: 'SOIL-PLAN-202612',
      plotCode: 'PLOT-A01',
      pointName: '东南角样点',
      itemCode: 'A01-S01',
      indicator: '有机质（g/kg）',
      sampler: '周敏',
      owner: '张三',
      plannedDate: '2026-11-28',
    },
    {
      id: 'PI-02',
      planNo: 'SOIL-PLAN-202612',
      plotCode: 'PLOT-A01',
      pointName: '中心田块样点',
      itemCode: 'A01-S02',
      indicator: '有效磷（mg/kg）',
      sampler: '周敏',
      owner: '张三',
      plannedDate: '2026-11-28',
    },
    {
      id: 'PI-03',
      planNo: 'SOIL-PLAN-202612',
      plotCode: 'PLOT-A01',
      pointName: '西北排水沟样点',
      itemCode: 'A01-S03',
      indicator: '碱解氮（mg/kg）',
      sampler: '陈磊',
      owner: '李四',
      plannedDate: '2026-11-29',
    },
    {
      id: 'PI-04',
      planNo: 'SOIL-PLAN-202612',
      plotCode: 'PLOT-A02',
      pointName: '洼地样点',
      itemCode: 'A02-S01',
      indicator: 'pH',
      sampler: '陈磊',
      owner: '李四',
      plannedDate: '2026-11-29',
    },
    {
      id: 'PI-05',
      planNo: 'SOIL-PLAN-202612',
      plotCode: 'PLOT-B01',
      pointName: '中心样点',
      itemCode: 'B01-S01',
      indicator: '有机质（g/kg）',
      sampler: '王五',
      owner: '李四',
      plannedDate: '2026-11-30',
    },
  ]

  const invalidReport: LabReport = {
    id: 'RPT-SEED-01',
    reportNo: 'LAB-20261130-11',
    planItemId: 'PI-05',
    plotCode: 'PLOT-B01',
    pointName: '中心样点',
    itemCode: 'B01-S01',
    indicator: '有机质（g/kg）',
    resultKind: '正常数值',
    value: 1.1,
    detectionLimit: null,
    display: '1.1',
    validity: '无效',
    invalidReason: '化验单样本编号登记为 B01-S02，与计划项 B01-S01 不一致，结果归属无法确认',
    arrivedAt: '2026-12-01 09:20:00',
    registeredAt: '2026-12-01 10:05:00',
    evidenceRef: 'lab-LAB-20261130-11.jpg',
    owner: '李四',
    confirmedBy: null,
    confirmedAt: null,
    reviews: [],
  }

  return {
    version: 1,
    planItems,
    results: [],
    reports: [invalidReport],
    notices: [],
    dispatches: [],
    audits: [
      {
        at: '2026-12-01 10:05:00',
        actor: '系统',
        action: '化验单登记',
        detail: '登记化验单 LAB-20261130-11，核验为无效化验单，保留供回查',
        planItemId: 'PI-05',
        reportId: invalidReport.id,
      },
    ],
    sequences: { notice: 0, dispatch: 0, result: 0, report: 1, check: 0 },
  }
}
