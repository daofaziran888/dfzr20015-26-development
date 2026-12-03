/**
 * 土样补采办理 —— 本地数据服务。
 *
 * 与 src/api/local-service.ts 同一套 localStorage 持久化风格：
 * - 补采域数据单独存放在 field-patrol:soil-resample:v1；
 * - 任务派发单在创建时同步镜像一条 task_assign 记录（带「关联补采通知」「缺样原因」），
 *   使既有「任务派发」模块也能看到关联任务；
 * - 所有动作同步落盘、返回 OpResult，视图层只负责调用与渲染，业务判断全部在本服务/领域层。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  ACTIVE_NOTICE_STATUSES,
  buildMissingReason,
  buildTraceChain,
  classifyPhoneResult,
  createSeedState,
  DEFAULT_MISSING_REASON,
  MISSING_REASONS,
  pad4,
  reportDisplay,
  stamp,
  STORAGE_KEY,
  type DispatchOrder,
  type EvidenceDecision,
  type EvidenceCheck,
  type LabReport,
  type MissingReasonCode,
  type NoticeStatus,
  type OpResult,
  type ResampleNotice,
  type ResampleState,
  type ResultKind,
  type SampleResultRecord,
  type TraceChain,
} from '@/domain/soil-resample'

export interface PhoneResultInput {
  planItemId: string
  kind: ResultKind
  value?: string | number | null
  detectionLimit?: string | number | null
  reporter: string
  at?: string
}

export interface CreateNoticeInput {
  planItemId: string
  initiator: string
  reasonCode?: MissingReasonCode
  reason?: string
  requestId?: string
  at?: string
}

export interface DispatchNoticeInput {
  dispatcher: string
  assignee?: string
  dueDate?: string
  reasonCode?: MissingReasonCode
  reason?: string
  at?: string
}

export interface ClaimNoticeInput {
  claimer: string
  at?: string
}

export interface StartWorkInput {
  worker?: string
  at?: string
}

export interface LateReportInput {
  reportNo: string
  planItemId: string
  kind?: ResultKind
  value?: string | number | null
  detectionLimit?: string | number | null
  arrivedAt: string
  evidenceRef?: string
  owner?: string
  validity?: '有效' | '无效'
  invalidReason?: string
  operator?: string
  at?: string
}

export interface ReviewReportInput {
  reportId?: string
  reportNo?: string
  reviewer: string
  note?: string
  at?: string
}

export interface VerifyEvidenceInput {
  noticeId: string
  reportId?: string
  checker: string
  confirmer: string
  matched: boolean
  decision: EvidenceDecision
  note?: string
  at?: string
}

export interface ResampleResultInput {
  noticeId: string
  kind: ResultKind
  value?: string | number | null
  detectionLimit?: string | number | null
  reporter?: string
  at?: string
}

export interface CompleteNoticeInput {
  completer?: string
  at?: string
}

export interface CancelNoticeInput {
  operator: string
  reason?: string
  at?: string
}

function ok<T>(message: string, data?: T): OpResult<T> {
  return { ok: true, message, data }
}

function fail(message: string): OpResult<never> {
  return { ok: false, message }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

let cache: ResampleState | null = null

function normalize(raw: unknown): ResampleState {
  const seeded = createSeedState()
  if (!raw || typeof raw !== 'object') return seeded
  const parsed = raw as Partial<ResampleState>
  return {
    ...seeded,
    ...parsed,
    sequences: { ...seeded.sequences, ...(parsed.sequences ?? {}) },
    planItems: Array.isArray(parsed.planItems) ? parsed.planItems : seeded.planItems,
    results: Array.isArray(parsed.results) ? parsed.results : [],
    reports: Array.isArray(parsed.reports) ? parsed.reports : seeded.reports,
    notices: Array.isArray(parsed.notices) ? parsed.notices : [],
    dispatches: Array.isArray(parsed.dispatches) ? parsed.dispatches : [],
    audits: Array.isArray(parsed.audits) ? parsed.audits : seeded.audits,
  }
}

function loadState(): ResampleState {
  if (cache) return cache
  const seeded = createSeedState()
  const ls = storage()
  const raw = ls?.getItem(STORAGE_KEY)
  if (raw) {
    try {
      cache = normalize(JSON.parse(raw))
      return cache
    } catch {
      // 损坏数据重新播种
    }
  }
  cache = seeded
  persistState()
  return cache
}

function persistState(): void {
  const state = loadState()
  const ls = storage()
  if (ls) {
    try {
      ls.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      // 配额或隐私模式下退化为内存态，不阻断办理
    }
  }
}

function addAudit(
  state: ResampleState,
  actor: string,
  action: string,
  detail: string,
  refs: { planItemId?: string; noticeId?: string; reportId?: string } = {},
  at?: string,
): void {
  state.audits.push({ at: stamp(at), actor, action, detail, ...refs })
}

/** 深拷贝快照，供 Vue 视图渲染（避免直接依赖可变缓存引用）。 */
export function snapshot(): ResampleState {
  return clone(loadState())
}

/** 恢复示例采样计划（含那张可回查的无效化验单），清空办理过程数据。 */
export function resetSoilResample(): ResampleState {
  cache = createSeedState()
  persistState()
  return clone(cache)
}

/** 测试专用：丢弃内存缓存与持久化数据，下次读取重新播种。 */
export function __resetSoilResampleForTest(): void {
  cache = null
  const ls = storage()
  ls?.removeItem(STORAGE_KEY)
}

/* ---------------- 手机录入：零值 / 低于检出限 / 没有结果 分别记录 ---------------- */

export function recordPhoneResult(input: PhoneResultInput): OpResult<SampleResultRecord> {
  const state = loadState()
  const item = state.planItems.find((candidate) => candidate.id === input.planItemId)
  if (!item) return fail(`采样计划中没有编号为 ${input.planItemId} 的计划项`)
  const reporter = input.reporter?.trim() ?? ''
  if (!reporter) return fail('请填写手机录入人（采样人员）')

  const classified = classifyPhoneResult({
    kind: input.kind,
    value: input.value,
    detectionLimit: input.detectionLimit,
  })
  if (!classified.ok) return fail(classified.errors.join('；'))

  state.sequences.result += 1
  const record: SampleResultRecord = {
    id: `SR-${pad4(state.sequences.result)}`,
    planItemId: item.id,
    plotCode: item.plotCode,
    itemCode: item.itemCode,
    pointName: item.pointName,
    indicator: item.indicator,
    kind: classified.kind,
    value: classified.value,
    detectionLimit: classified.detectionLimit,
    display: classified.display,
    source: '手机录入',
    reporter,
    recordedAt: stamp(input.at),
  }
  state.results.push(record)
  addAudit(
    state,
    reporter,
    `手机录入${record.kind}`,
    `计划项 ${item.itemCode}（${item.plotCode} ${item.pointName}）${item.indicator} 记录为「${record.kind}」，展示值 ${record.display}`,
    { planItemId: item.id },
    input.at,
  )
  persistState()
  return ok(`已手机录入「${record.kind}」：${item.itemCode} ${item.indicator} = ${record.display}`, clone(record))
}

/* ---------------- 发起土样补采通知：一项缺样一张通知，并发只派一次 ---------------- */

export function createResampleNotice(input: CreateNoticeInput): OpResult<ResampleNotice> {
  const state = loadState()
  const item = state.planItems.find((candidate) => candidate.id === input.planItemId)
  if (!item) return fail(`采样计划中没有编号为 ${input.planItemId} 的计划项`)
  const initiator = input.initiator?.trim() ?? ''
  if (!initiator) return fail('请填写发起补采通知的负责人')

  // 幂等：同一请求重复提交直接返回原通知（双击 / 重试场景）。
  if (input.requestId) {
    const idempotent = state.notices.find((notice) => notice.requestId === input.requestId)
    if (idempotent) {
      return ok(`补采通知 ${idempotent.noticeNo} 已提交，本次为重复请求，未重复派单`, clone(idempotent))
    }
  }

  const latest = [...state.results].reverse().find((record) => record.planItemId === item.id)
  if (!latest || latest.kind !== '没有结果') {
    return fail(
      `计划项 ${item.itemCode} 当前不是「没有结果（未回回单）」的缺样，只有未回缺项才能发起土样补采通知`,
    )
  }

  const existing = state.notices.find(
    (notice) => notice.planItemId === item.id && ACTIVE_NOTICE_STATUSES.includes(notice.status),
  )
  if (existing) {
    return fail(
      `该缺样项已存在补采通知 ${existing.noticeNo}（状态：${existing.status}）；一张通知只对应一项缺样，两位负责人同时提交也只能派一次`,
    )
  }

  const reasonCode: MissingReasonCode = input.reasonCode ?? DEFAULT_MISSING_REASON
  if (!MISSING_REASONS[reasonCode]) return fail('缺项原因归类无效')
  const reason = input.reason?.trim() || buildMissingReason(item, reasonCode)
  const at = stamp(input.at)

  state.sequences.notice += 1
  const noticeNo = `BC-2026-${pad4(state.sequences.notice)}`
  const notice: ResampleNotice = {
    id: `N-${pad4(state.sequences.notice)}`,
    noticeNo,
    requestId: input.requestId,
    planItemId: item.id,
    planNo: item.planNo,
    plotCode: item.plotCode,
    itemCode: item.itemCode,
    pointName: item.pointName,
    indicator: item.indicator,
    reasonCode,
    reason,
    initiator,
    createdAt: at,
    status: '待派发',
    audits: [],
  }
  notice.audits.push({
    at,
    actor: initiator,
    action: '发起土样补采通知',
    detail: `通知 ${noticeNo} 仅对应计划缺样项 ${item.itemCode}（${item.plotCode} ${item.pointName} ${item.indicator}）；原因：${MISSING_REASONS[reasonCode].label}`,
    planItemId: item.id,
    noticeId: notice.id,
  })
  state.notices.push(notice)
  addAudit(
    state,
    initiator,
    '发起土样补采通知',
    `${noticeNo} → 计划项 ${item.itemCode}，原因归类「${MISSING_REASONS[reasonCode].label}」`,
    { planItemId: item.id, noticeId: notice.id },
    input.at,
  )
  persistState()
  return ok(`土样补采通知 ${noticeNo} 已发起，仅对应缺样项 ${item.itemCode}，请继续派发任务`, clone(notice))
}

/* ---------------- 任务派发：关联通知、写明空项原因、允许采样员接着办 ---------------- */

function mirrorTaskAssignRow(dispatch: DispatchOrder): number {
  const rows = listRows('task_assign')
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const row: EntryRow = {
    id,
    status: '待确认',
    pending: true,
    abnormal: false,
    任务内容: dispatch.title,
    执行人员: dispatch.assignee || '待领取',
    截止日期: dispatch.dueDate,
    完成状态: '未开始',
    关联补采通知: dispatch.noticeNo,
    缺样原因: dispatch.reasonCodeLabel,
    登记编号: dispatch.dispatchNo,
    负责人: dispatch.dispatcher,
    生效版本: 'v1.0',
    备注说明: dispatch.reason,
  }
  saveRows('task_assign', [...rows, row])
  return id
}

function patchTaskAssignRow(rowId: number | undefined, patch: Record<string, string | number | boolean>): void {
  if (!rowId) return
  const rows = listRows('task_assign')
  const index = rows.findIndex((row) => Number(row.id) === rowId)
  if (index < 0) return
  rows[index] = { ...rows[index], ...patch } as EntryRow
  saveRows('task_assign', rows)
}

export function dispatchResampleNotice(
  noticeId: string,
  input: DispatchNoticeInput,
): OpResult<DispatchOrder> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return fail(`没有找到补采通知 ${noticeId}`)
  if (notice.status !== '待派发' || notice.dispatchId) {
    const existing = state.dispatches.find((d) => d.noticeId === notice.id)
    return fail(
      `通知 ${notice.noticeNo} 已派发为任务 ${existing?.dispatchNo ?? ''}（状态：${notice.status}），不能重复派发`,
    )
  }
  const dispatcher = input.dispatcher?.trim() ?? ''
  if (!dispatcher) return fail('请填写派发负责人')

  const item = state.planItems.find((candidate) => candidate.id === notice.planItemId)
  if (!item) return fail('通知关联的计划项已不存在')

  const reasonCode: MissingReasonCode = input.reasonCode ?? notice.reasonCode ?? DEFAULT_MISSING_REASON
  if (!MISSING_REASONS[reasonCode]) return fail('缺项原因归类无效')
  const reason = input.reason?.trim() || notice.reason || buildMissingReason(item, reasonCode)
  const at = stamp(input.at)

  state.sequences.dispatch += 1
  const dispatchNo = `PF-2026-${pad4(state.sequences.dispatch)}`
  const dispatch: DispatchOrder = {
    id: `D-${pad4(state.sequences.dispatch)}`,
    dispatchNo,
    noticeId: notice.id,
    noticeNo: notice.noticeNo,
    planItemId: item.id,
    planNo: item.planNo,
    plotCode: item.plotCode,
    itemCode: item.itemCode,
    pointName: item.pointName,
    indicator: item.indicator,
    title: `【土样补采】${item.plotCode} ${item.pointName} ${item.indicator}补采（${notice.noticeNo}）`,
    reason,
    reasonCodeLabel: MISSING_REASONS[reasonCode].label,
    assignee: input.assignee?.trim() ?? '',
    dispatcher,
    dueDate: input.dueDate?.trim() || '2026-12-10',
    status: '待领取',
    createdAt: at,
  }

  dispatch.taskAssignRowId = mirrorTaskAssignRow(dispatch)
  notice.dispatchId = dispatch.id
  notice.status = '已派发' as NoticeStatus
  notice.reasonCode = reasonCode
  notice.reason = reason
  state.dispatches.push(dispatch)
  const audit: AuditEventLike = {
    at,
    actor: dispatcher,
    action: '任务派发并关联补采通知',
    detail: `派发单 ${dispatchNo} 关联 ${notice.noticeNo}；空项原因：${dispatch.reasonCodeLabel}。${reason}`,
    planItemId: item.id,
    noticeId: notice.id,
  }
  notice.audits.push(audit)
  addAudit(state, dispatcher, '任务派发', `${dispatchNo} → ${notice.noticeNo}，已写明未回回单空项原因并同步任务派发模块`, {
    planItemId: item.id,
    noticeId: notice.id,
  }, input.at)
  persistState()
  return ok(`派发单 ${dispatchNo} 已关联补采通知 ${notice.noticeNo}，空项原因已说明，等待采样员领取`, clone(dispatch))
}

type AuditEventLike = ResampleNotice['audits'][number]

/* ---------------- 采样员领走补采：允许接着办 ---------------- */

export function claimResampleNotice(noticeId: string, input: ClaimNoticeInput): OpResult<ResampleNotice> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return fail(`没有找到补采通知 ${noticeId}`)
  const dispatch = state.dispatches.find((d) => d.id === notice.dispatchId)
  if (!dispatch) return fail(`通知 ${notice.noticeNo} 尚未派发任务`)
  const claimer = input.claimer?.trim() ?? ''
  if (!claimer) return fail('请填写领走补采的采样员姓名')

  if (notice.status === '已领取' || notice.status === '证据核对中' || notice.status === '已完成') {
    return fail(`补采任务已由 ${notice.claimer ?? dispatch.claimedBy ?? '其他采样员'} 领走，不能重复领取`)
  }
  if (notice.status !== '已派发' || dispatch.status !== '待领取') {
    return fail(`通知 ${notice.noticeNo} 当前状态「${notice.status}」，不能领取`)
  }

  const at = stamp(input.at)
  notice.status = '已领取'
  notice.claimer = claimer
  notice.claimedAt = at
  dispatch.status = '进行中'
  dispatch.claimedBy = claimer
  dispatch.claimedAt = at
  if (!dispatch.assignee) dispatch.assignee = claimer
  patchTaskAssignRow(dispatch.taskAssignRowId, {
    执行人员: claimer,
    完成状态: '进行中',
    status: '待确认',
    pending: true,
  })
  notice.audits.push({
    at,
    actor: claimer,
    action: '领走补采',
    detail: `${claimer} 领取派发单 ${dispatch.dispatchNo}（${notice.noticeNo}），接着办理同地块缺项补采`,
    noticeId: notice.id,
    planItemId: notice.planItemId,
  })
  addAudit(state, claimer, '领走补采', `${claimer} 领走 ${notice.noticeNo} / ${dispatch.dispatchNo}`, {
    planItemId: notice.planItemId,
    noticeId: notice.id,
  }, input.at)
  persistState()
  return ok(`已由 ${claimer} 领走补采 ${notice.noticeNo}，可开始现场工作并核对迟到证据`, clone(notice))
}

/* ---------------- 开始工作：准备核对迟到样本证据 ---------------- */

export function startResampleWork(noticeId: string, input: StartWorkInput = {}): OpResult<ResampleNotice> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return fail(`没有找到补采通知 ${noticeId}`)
  if (notice.status !== '已领取') {
    return fail(`通知 ${notice.noticeNo} 当前状态「${notice.status}」，需先由采样员领走才能开始工作`)
  }
  const worker = input.worker?.trim() || notice.claimer || '补采员'
  const at = stamp(input.at)
  notice.status = '证据核对中'
  notice.startedBy = worker
  notice.startedAt = at
  notice.audits.push({
    at,
    actor: worker,
    action: '开始工作',
    detail: `${worker} 出发前开始工作，按要求核对该缺项的迟到样本化验单证据`,
    noticeId: notice.id,
    planItemId: notice.planItemId,
  })
  addAudit(state, worker, '开始工作', `${notice.noticeNo} 进入迟到证据核对环节`, {
    planItemId: notice.planItemId,
    noticeId: notice.id,
  }, input.at)
  persistState()
  return ok(`补采员 ${worker} 已开始工作，请核对迟到样本证据并登记确认人`, clone(notice))
}

/* ---------------- 补原资料：领走后迟到的原化验单到达并补录 ---------------- */

export function supplementLateReport(input: LateReportInput): OpResult<LabReport> {
  const state = loadState()
  const item = state.planItems.find((candidate) => candidate.id === input.planItemId)
  if (!item) return fail(`采样计划中没有编号为 ${input.planItemId} 的计划项`)
  const reportNo = input.reportNo?.trim() ?? ''
  if (!reportNo) return fail('请填写化验单编号')
  if (state.reports.some((report) => report.reportNo === reportNo)) {
    return fail(`化验单编号 ${reportNo} 已登记，不能重复补录`)
  }
  const arrivedAt = input.arrivedAt?.trim()
  if (!arrivedAt) return fail('请填写化验单到达时间（迟到时间）')

  const kind: ResultKind = input.kind ?? '正常数值'
  if (kind === '没有结果') return fail('化验单代表已有检测结果，不能登记为「没有结果」')
  const classified = classifyPhoneResult({ kind, value: input.value, detectionLimit: input.detectionLimit })
  if (!classified.ok) return fail(classified.errors.join('；'))

  const validity = input.validity ?? '有效'
  if (validity === '无效' && !input.invalidReason?.trim()) {
    return fail('判定无效化验单必须填写无效原因（供回查）')
  }

  state.sequences.report += 1
  const report: LabReport = {
    id: `RPT-${pad4(state.sequences.report)}`,
    reportNo,
    planItemId: item.id,
    plotCode: item.plotCode,
    pointName: item.pointName,
    itemCode: item.itemCode,
    indicator: item.indicator,
    resultKind: classified.kind,
    value: classified.value,
    detectionLimit: classified.detectionLimit,
    display: classified.display,
    validity,
    invalidReason: validity === '无效' ? input.invalidReason?.trim() : undefined,
    arrivedAt,
    registeredAt: stamp(input.at),
    evidenceRef: input.evidenceRef?.trim() || undefined,
    owner: input.owner?.trim() || item.owner,
    confirmedBy: null,
    confirmedAt: null,
    reviews: [],
  }
  state.reports.push(report)
  addAudit(
    state,
    input.operator?.trim() || '资料补录',
    '补录原化验单',
    `迟到原化验单 ${reportNo}（${validity}，${reportDisplay(report)}，到达 ${arrivedAt}）补录到计划项 ${item.itemCode}，归属 ${report.owner}`,
    { planItemId: item.id, reportId: report.id },
    input.at,
  )
  persistState()
  return ok(`原化验单 ${reportNo} 已补录（${validity}），补采员开始工作时可核对`, clone(report))
}

/* ---------------- 无效化验单回查：可查可审，但不能驱动完成 ---------------- */

export function reviewLabReport(input: ReviewReportInput): OpResult<LabReport> {
  const state = loadState()
  const report = state.reports.find(
    (candidate) =>
      (input.reportId && candidate.id === input.reportId) ||
      (input.reportNo && candidate.reportNo === input.reportNo.trim()),
  )
  if (!report) return fail('没有找到对应的化验单')
  const reviewer = input.reviewer?.trim() ?? ''
  if (!reviewer) return fail('请填写回查人')
  const at = stamp(input.at)
  report.reviews.push({ reviewer, at, note: input.note?.trim() || undefined })
  addAudit(
    state,
    reviewer,
    '化验单回查',
    `回查化验单 ${report.reportNo}：有效性「${report.validity}」${report.invalidReason ? `，无效原因：${report.invalidReason}` : ''}`,
    { planItemId: report.planItemId, reportId: report.id },
    input.at,
  )
  persistState()
  return ok(
    `已回查 ${report.reportNo}（${report.validity}）${report.validity === '无效' ? '；无效化验单仅供回查，不能直接完成补采' : ''}`,
    clone(report),
  )
}

/* ---------------- 迟到证据核对 + 确认人登记 ---------------- */

export function verifyLateEvidence(input: VerifyEvidenceInput): OpResult<EvidenceCheck> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === input.noticeId)
  if (!notice) return fail(`没有找到补采通知 ${input.noticeId}`)
  if (notice.status !== '证据核对中') {
    return fail(`通知 ${notice.noticeNo} 当前状态「${notice.status}」，需先由补采员开始工作再核对证据`)
  }
  const checker = input.checker?.trim() ?? ''
  const confirmer = input.confirmer?.trim() ?? ''
  if (!checker) return fail('请填写证据核对人（补采员）')
  if (!confirmer) return fail('请填写迟到结果的确认人（用于追溯确认责任）')
  if (input.decision !== '接受迟到原单' && input.decision !== '仍需补采') {
    return fail('核对结论必须是「接受迟到原单」或「仍需补采」')
  }

  let report: LabReport | undefined
  if (input.reportId) {
    report = state.reports.find((candidate) => candidate.id === input.reportId)
    if (!report) return fail('选择的迟到化验单不存在')
    if (report.planItemId !== notice.planItemId) {
      return fail(`化验单 ${report.reportNo} 对应计划项 ${report.itemCode}，与通知缺项 ${notice.itemCode} 不一致，不能作为该通知的迟到证据`)
    }
  }

  if (input.decision === '接受迟到原单') {
    if (!report) return fail('接受迟到原单必须选择对应的迟到化验单证据')
    if (report.validity === '无效') {
      return fail(
        `化验单 ${report.reportNo} 已判定无效（${report.invalidReason ?? '原因未登记'}）；无效化验单可回查，但不能确认迟到证据，也不能直接完成补采`,
      )
    }
    if (!input.matched) {
      return fail('证据核对未通过（化验单编号 / 地块样点 / 样本编号 / 回单凭证不一致），不能接受迟到原单，请改判「仍需补采」')
    }
  }

  const at = stamp(input.at)
  state.sequences.check += 1
  const check: EvidenceCheck = {
    id: `CHK-${pad4(state.sequences.check)}`,
    noticeId: notice.id,
    reportId: report?.id ?? null,
    reportNo: report?.reportNo ?? null,
    checkedBy: checker,
    checkedAt: at,
    confirmer,
    confirmedAt: at,
    evidenceMatched: Boolean(input.matched),
    decision: input.decision,
    note: input.note?.trim() || undefined,
  }
  notice.evidenceCheck = check
  if (input.decision === '接受迟到原单' && report) {
    report.confirmedBy = confirmer
    report.confirmedAt = at
    report.confirmNote = input.note?.trim() || '补采员出发前核对迟到原单证据，负责人确认结果归属'
  }
  notice.audits.push({
    at,
    actor: checker,
    action: '核对迟到样本证据',
    detail: `核对人 ${checker}；确认人 ${confirmer}；证据${input.matched ? '一致' : '存在差异'}；结论「${input.decision}」${report ? `；化验单 ${report.reportNo}` : ''}`,
    noticeId: notice.id,
    planItemId: notice.planItemId,
    reportId: report?.id,
  })
  addAudit(
    state,
    checker,
    '迟到证据核对确认',
    `${notice.noticeNo}：${checker} 核对、${confirmer} 确认 → ${input.decision}${report ? `（${report.reportNo}）` : ''}`,
    { planItemId: notice.planItemId, noticeId: notice.id, reportId: report?.id },
    input.at,
  )
  persistState()
  return ok(
    `证据核对已登记：核对人 ${checker}，确认人 ${confirmer}，结论「${input.decision}」，确认链路可追溯`,
    clone(check),
  )
}

/* ---------------- 仍需补采时录入新补采样本结果 ---------------- */

export function recordResampleResult(input: ResampleResultInput): OpResult<SampleResultRecord> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === input.noticeId)
  if (!notice) return fail(`没有找到补采通知 ${input.noticeId}`)
  if (!notice.evidenceCheck || notice.evidenceCheck.decision !== '仍需补采') {
    return fail('只有核对结论为「仍需补采」后，才能录入本次补采样本的结果')
  }
  const item = state.planItems.find((candidate) => candidate.id === notice.planItemId)
  if (!item) return fail('通知关联的计划项已不存在')
  const classified = classifyPhoneResult({ kind: input.kind, value: input.value, detectionLimit: input.detectionLimit })
  if (!classified.ok) return fail(classified.errors.join('；'))

  state.sequences.result += 1
  const record: SampleResultRecord = {
    id: `SR-${pad4(state.sequences.result)}`,
    planItemId: item.id,
    plotCode: item.plotCode,
    itemCode: item.itemCode,
    pointName: item.pointName,
    indicator: item.indicator,
    kind: classified.kind,
    value: classified.value,
    detectionLimit: classified.detectionLimit,
    display: classified.display,
    source: '补采样本',
    reporter: input.reporter?.trim() || notice.claimer || notice.startedBy || '补采员',
    recordedAt: stamp(input.at),
    noticeId: notice.id,
  }
  state.results.push(record)
  notice.resampleResultId = record.id
  addAudit(
    state,
    record.reporter,
    '录入补采样本结果',
    `${notice.noticeNo} 补采样本 ${item.itemCode} ${item.indicator} = ${record.display}（${record.kind}）`,
    { planItemId: item.id, noticeId: notice.id },
    input.at,
  )
  persistState()
  return ok(`补采样本结果已录入：${record.kind} = ${record.display}`, clone(record))
}

/* ---------------- 完成补采：无效化验单一票否决 ---------------- */

export function completeResampleNotice(
  noticeId: string,
  input: CompleteNoticeInput = {},
): OpResult<ResampleNotice> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return fail(`没有找到补采通知 ${noticeId}`)
  if (notice.status === '已完成') return fail(`通知 ${notice.noticeNo} 已完成，不能重复办结`)
  if (notice.status === '已撤销') return fail(`通知 ${notice.noticeNo} 已撤销`)
  if (notice.status !== '证据核对中' || !notice.evidenceCheck) {
    return fail('补采员开始工作并完成迟到证据核对后，才能办结补采')
  }
  const check = notice.evidenceCheck

  if (check.decision === '接受迟到原单') {
    const report = state.reports.find((candidate) => candidate.id === check.reportId)
    if (!report) return fail('核对记录关联的迟到化验单不存在')
    if (report.validity === '无效') {
      return fail(`化验单 ${report.reportNo} 为无效化验单，只能回查，不能直接完成补采`)
    }
    if (!check.evidenceMatched || !report.confirmedBy) {
      return fail('迟到原单证据未核对一致或缺少确认人，不能按原单完成补采')
    }
    notice.resolution = 'LATE_ORIGINAL_CONFIRMED'
  } else {
    const resampleRecord = state.results.find((r) => r.id === notice.resampleResultId)
    if (!resampleRecord || resampleRecord.kind === '没有结果') {
      return fail('核对结论为「仍需补采」，请先手机录入本次补采样本的有效结果（零值 / 低于检出限 / 正常数值均可）')
    }
    notice.resolution = 'RESAMPLE_DONE'
  }

  const at = stamp(input.at)
  const completer = input.completer?.trim() || notice.claimer || notice.startedBy || '补采员'
  notice.status = '已完成'
  notice.completedAt = at
  notice.completer = completer
  const dispatch = state.dispatches.find((d) => d.id === notice.dispatchId)
  if (dispatch) {
    dispatch.status = '已完成'
    dispatch.completedAt = at
    patchTaskAssignRow(dispatch.taskAssignRowId, { 完成状态: '已完成', status: '已确认', pending: false })
  }
  const resolutionText =
    notice.resolution === 'LATE_ORIGINAL_CONFIRMED'
      ? `迟到原单 ${check.reportNo} 经 ${check.confirmer} 确认，结果与归属保留，免重复补采`
      : '补采样本已完成并录入结果'
  notice.audits.push({
    at,
    actor: completer,
    action: '完成补采办理',
    detail: `${notice.noticeNo} 办结：${resolutionText}`,
    noticeId: notice.id,
    planItemId: notice.planItemId,
  })
  addAudit(state, completer, '完成补采', `${notice.noticeNo} 已完成（${resolutionText}）`, {
    planItemId: notice.planItemId,
    noticeId: notice.id,
    reportId: check.reportId ?? undefined,
  }, input.at)
  persistState()
  return ok(`补采办理已完成：${resolutionText}`, clone(notice))
}

/* ---------------- 撤销（留痕） ---------------- */

export function cancelResampleNotice(noticeId: string, input: CancelNoticeInput): OpResult<ResampleNotice> {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return fail(`没有找到补采通知 ${noticeId}`)
  if (notice.status === '已完成') return fail('已完成的补采通知不能撤销')
  if (notice.status === '已撤销') return fail('该通知已撤销')
  const operator = input.operator?.trim() ?? ''
  if (!operator) return fail('请填写撤销操作人')
  const at = stamp(input.at)
  notice.status = '已撤销'
  notice.cancelReason = input.reason?.trim() || '负责人撤销'
  const dispatch = state.dispatches.find((d) => d.id === notice.dispatchId)
  if (dispatch) {
    dispatch.status = '已取消'
    patchTaskAssignRow(dispatch.taskAssignRowId, {
      完成状态: '已取消',
      abnormal: true,
      备注说明: `${dispatch.reason}｜补采通知已撤销：${notice.cancelReason}（${operator}）`,
    })
  }
  notice.audits.push({ at, actor: operator, action: '撤销补采通知', detail: notice.cancelReason, noticeId: notice.id, planItemId: notice.planItemId })
  addAudit(state, operator, '撤销补采', `${notice.noticeNo} 已撤销：${notice.cancelReason}`, {
    planItemId: notice.planItemId,
    noticeId: notice.id,
  }, input.at)
  persistState()
  return ok(`补采通知 ${notice.noticeNo} 已撤销`, clone(notice))
}

/* ---------------- 查询与追溯 ---------------- */

export function getTraceChain(planItemId: string): TraceChain | null {
  return buildTraceChain(loadState(), planItemId)
}

export function getNoticeTrace(noticeId: string): { notice: ResampleNotice; dispatch?: DispatchOrder; trace: TraceChain | null } | null {
  const state = loadState()
  const notice = state.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return null
  return {
    notice: clone(notice),
    dispatch: clone(state.dispatches.find((d) => d.noticeId === notice.id)),
    trace: buildTraceChain(state, notice.planItemId),
  }
}

export function listReports(filter: '全部' | '有效' | '无效' = '全部'): LabReport[] {
  const state = loadState()
  const reports = filter === '全部' ? state.reports : state.reports.filter((r) => r.validity === filter)
  return clone([...reports].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt)))
}

/** 验收脚本：按题目场景一键走查（零值 / 低于检出限 / 未回 → 防重通知 → 派发说明 → 领取 → 迟到原单补录 → 核对确认 → 办结追溯）。 */
export function runAcceptanceScenario(): { ok: boolean; message: string; noticeNo?: string; trace?: TraceChain } {
  __resetSoilResampleForTest()
  const base = '2026-12-03 '
  const r1 = recordPhoneResult({
    planItemId: 'PI-01',
    kind: '零值',
    value: '0',
    reporter: '周敏',
    at: `${base}09:05:00`,
  })
  const r2 = recordPhoneResult({
    planItemId: 'PI-02',
    kind: '低于检出限',
    detectionLimit: '0.5',
    reporter: '周敏',
    at: `${base}09:12:00`,
  })
  const r3 = recordPhoneResult({
    planItemId: 'PI-03',
    kind: '没有结果',
    reporter: '周敏',
    at: `${base}09:20:00`,
  })
  if (!r1.ok || !r2.ok || !r3.ok) return { ok: false, message: '手机录入三类结果失败' }

  const n1 = createResampleNotice({ planItemId: 'PI-03', initiator: '张三', at: `${base}09:30:00` })
  const n2 = createResampleNotice({ planItemId: 'PI-03', initiator: '李四', at: `${base}09:30:05` })
  if (!n1.ok || n2.ok) return { ok: false, message: '并发防重不符合预期' }
  const noticeId = n1.data!.id

  const d = dispatchResampleNotice(noticeId, { dispatcher: '张三', dueDate: '2026-12-05', at: `${base}09:35:00` })
  if (!d.ok) return { ok: false, message: d.message }
  const c = claimResampleNotice(noticeId, { claimer: '陈磊', at: `${base}09:40:00` })
  if (!c.ok) return { ok: false, message: c.message }
  const s = startResampleWork(noticeId, { worker: '陈磊', at: `${base}09:45:00` })
  if (!s.ok) return { ok: false, message: s.message }

  const late = supplementLateReport({
    reportNo: 'LAB-20261203-03',
    planItemId: 'PI-03',
    kind: '正常数值',
    value: '92.0',
    arrivedAt: `${base}08:40:00`,
    evidenceRef: 'lab-LAB-20261203-03.jpg,回单-20261203.jpg',
    operator: '李四',
    at: `${base}09:48:00`,
  })
  if (!late.ok) return { ok: false, message: late.message }

  const v = verifyLateEvidence({
    noticeId,
    reportId: late.data!.id,
    checker: '陈磊',
    confirmer: '李四',
    matched: true,
    decision: '接受迟到原单',
    note: '化验单编号、地块样点与回单凭证一致',
    at: `${base}09:52:00`,
  })
  if (!v.ok) return { ok: false, message: v.message }

  const done = completeResampleNotice(noticeId, { completer: '陈磊', at: `${base}09:55:00` })
  if (!done.ok) return { ok: false, message: done.message }

  const trace = getTraceChain('PI-03')
  return {
    ok: true,
    message: `验收场景走查完成：${n1.data!.noticeNo} 已办结，确认结果 ${trace?.latestConfirmed?.display ?? '—'}，确认人 ${trace?.latestConfirmed?.confirmer ?? '—'}，归属 ${trace?.attribution.owner ?? '—'}`,
    noticeNo: n1.data!.noticeNo,
    trace: trace ?? undefined,
  }
}

// 重新导出领域常量与类型，方便视图只从服务层引入。
export {
  ACTIVE_NOTICE_STATUSES,
  MISSING_REASONS,
  NOTICE_STATUS_ORDER,
  RESULT_KINDS,
  SPECIAL_RESULT_KINDS,
  RESULT_KIND_HINT,
  STORAGE_KEY,
} from '@/domain/soil-resample'
export type {
  DispatchOrder,
  EvidenceCheck,
  LabReport,
  MissingReasonCode,
  NoticeStatus,
  ResampleNotice,
  ResampleState,
  ResultKind,
  SampleResultRecord,
  TraceChain,
} from '@/domain/soil-resample'
