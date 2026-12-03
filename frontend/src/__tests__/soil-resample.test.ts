/**
 * 土样补采办理领域 + 服务规则测试。
 * 覆盖题目中的全部硬性规则与验收走查：
 *  - 零值 / 低于检出限 / 没有结果 分别记录；
 *  - 一张补采通知只对应一项计划缺样，两位负责人同时提交只派一次；
 *  - 派发说明未回回单空项原因，采样员可领走接着办；
 *  - 领走后迟到原化验单补录，开始工作核对证据并追到确认人；
 *  - 无效化验单可回查，但不能确认证据 / 不能直接完成补采；
 *  - 验收脚本全链路仍能找到确认结果与归属。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { listRows, resetRows } from '@/data/local-store'
import { classifyPhoneResult, missingPlanItems } from '@/domain/soil-resample'
import {
  __resetSoilResampleForTest,
  claimResampleNotice,
  completeResampleNotice,
  createResampleNotice,
  dispatchResampleNotice,
  getTraceChain,
  recordPhoneResult,
  recordResampleResult,
  resetSoilResample,
  reviewLabReport,
  runAcceptanceScenario,
  snapshot,
  startResampleWork,
  supplementLateReport,
  verifyLateEvidence,
} from '@/api/soil-resample-service'

const T = '2026-12-03 '

/** 手机录入题目要求的三份样本：PI-01 零值、PI-02 低于检出限、PI-03 未回。 */
function enterThreePhoneSamples() {
  const zero = recordPhoneResult({
    planItemId: 'PI-01',
    kind: '零值',
    value: '0',
    reporter: '周敏',
    at: `${T}09:05:00`,
  })
  const below = recordPhoneResult({
    planItemId: 'PI-02',
    kind: '低于检出限',
    detectionLimit: '0.5',
    reporter: '周敏',
    at: `${T}09:12:00`,
  })
  const missing = recordPhoneResult({
    planItemId: 'PI-03',
    kind: '没有结果',
    reporter: '周敏',
    at: `${T}09:20:00`,
  })
  expect(zero.ok, zero.message).toBe(true)
  expect(below.ok, below.message).toBe(true)
  expect(missing.ok, missing.message).toBe(true)
}

function createAndDispatchPi03(initiator = '张三', dispatcher = '张三') {
  const created = createResampleNotice({ planItemId: 'PI-03', initiator, at: `${T}09:30:00` })
  expect(created.ok, created.message).toBe(true)
  const noticeId = created.data!.id
  const dispatched = dispatchResampleNotice(noticeId, { dispatcher, dueDate: '2026-12-05', at: `${T}09:35:00` })
  expect(dispatched.ok, dispatched.message).toBe(true)
  return { noticeId, noticeNo: created.data!.noticeNo, dispatchNo: dispatched.data!.dispatchNo }
}

beforeEach(() => {
  __resetSoilResampleForTest()
  resetRows('task_assign')
})

describe('结果分类：零值 / 低于检出限 / 没有结果 分别记录', () => {
  it('零值规范化为数值 0 且展示 0', () => {
    const result = classifyPhoneResult({ kind: '零值', value: '0.00' })
    expect(result.ok).toBe(true)
    expect(result.value).toBe(0)
    expect(result.display).toBe('0')
  })

  it('零值表单填非零数字会被拒绝', () => {
    const result = classifyPhoneResult({ kind: '零值', value: '3' })
    expect(result.ok).toBe(false)
    expect(result.errors.join('；')).toContain('必须为 0')
  })

  it('低于检出限保留检出限并展示 <DL，规范值为 null，绝不写成 0', () => {
    const result = classifyPhoneResult({ kind: '低于检出限', detectionLimit: '0.5' })
    expect(result.ok).toBe(true)
    expect(result.value).toBeNull()
    expect(result.detectionLimit).toBe(0.5)
    expect(result.display).toBe('<0.5')
    expect(result.display).not.toBe('0')
  })

  it('低于检出限缺少检出限或录入值不低于检出限时拒绝', () => {
    expect(classifyPhoneResult({ kind: '低于检出限', detectionLimit: '' }).ok).toBe(false)
    const contradictory = classifyPhoneResult({ kind: '低于检出限', detectionLimit: '0.5', value: '0.8' })
    expect(contradictory.ok).toBe(false)
    expect(contradictory.errors.join('；')).toContain('正常数值')
  })

  it('没有结果规范化为「未回」且不带数值', () => {
    const result = classifyPhoneResult({ kind: '没有结果' })
    expect(result.ok).toBe(true)
    expect(result.value).toBeNull()
    expect(result.detectionLimit).toBeNull()
    expect(result.display).toBe('未回')
  })

  it('正常数值接受 92.0 并规范化为 92', () => {
    const result = classifyPhoneResult({ kind: '正常数值', value: '92.0' })
    expect(result.ok).toBe(true)
    expect(result.value).toBe(92)
    expect(result.display).toBe('92')
  })
})

describe('手机录入三份样本后的计划项状态', () => {
  it('三类记录各自独立落盘，只有未回项进入缺项清单', () => {
    enterThreePhoneSamples()
    const state = snapshot()

    const zero = state.results.find((r) => r.planItemId === 'PI-01')!
    const below = state.results.find((r) => r.planItemId === 'PI-02')!
    const missing = state.results.find((r) => r.planItemId === 'PI-03')!

    expect(zero.kind).toBe('零值')
    expect(zero.value).toBe(0)
    expect(zero.display).toBe('0')

    expect(below.kind).toBe('低于检出限')
    expect(below.value).toBeNull()
    expect(below.detectionLimit).toBe(0.5)
    expect(below.display).toBe('<0.5')

    expect(missing.kind).toBe('没有结果')
    expect(missing.value).toBeNull()
    expect(missing.display).toBe('未回')

    expect(missingPlanItems(state).map((item) => item.id)).toEqual(['PI-03'])

    const stats = {
      zero: state.results.filter((r) => r.kind === '零值').length,
      below: state.results.filter((r) => r.kind === '低于检出限').length,
      noResult: state.results.filter((r) => r.kind === '没有结果').length,
    }
    expect(stats).toEqual({ zero: 1, below: 1, noResult: 1 })
  })

  it('缺少录入人或非法分类值被拒绝', () => {
    const result = recordPhoneResult({ planItemId: 'PI-01', kind: '零值', reporter: '' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('录入人')
  })
})

describe('补采通知：一项缺样一张通知，双人同时提交只派一次', () => {
  beforeEach(() => enterThreePhoneSamples())

  it('为未回项发起通知，编号 BC-2026-0001，只关联 PI-03', () => {
    const result = createResampleNotice({ planItemId: 'PI-03', initiator: '张三', at: `${T}09:30:00` })
    expect(result.ok, result.message).toBe(true)
    expect(result.data!.noticeNo).toBe('BC-2026-0001')
    expect(result.data!.planItemId).toBe('PI-03')
    expect(result.data!.status).toBe('待派发')
  })

  it('两位负责人先后提交同一缺项：第二位被防重拦截，只保留一张通知', () => {
    const first = createResampleNotice({ planItemId: 'PI-03', initiator: '张三', at: `${T}09:30:00` })
    const second = createResampleNotice({ planItemId: 'PI-03', initiator: '李四', at: `${T}09:30:05` })
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(false)
    expect(second.message).toContain('BC-2026-0001')
    expect(second.message).toContain('只能派一次')
    expect(snapshot().notices).toHaveLength(1)
    expect(snapshot().notices[0].initiator).toBe('张三')
  })

  it('两位负责人在同一微任务批次中并发提交，也只有一次成功', async () => {
    __resetSoilResampleForTest()
    enterThreePhoneSamples()
    const outcomes = await Promise.all([
      Promise.resolve().then(() => createResampleNotice({ planItemId: 'PI-03', initiator: '张三' })),
      Promise.resolve().then(() => createResampleNotice({ planItemId: 'PI-03', initiator: '李四' })),
    ])
    expect(outcomes.filter((r) => r.ok)).toHaveLength(1)
    expect(outcomes.filter((r) => !r.ok)[0].message).toContain('BC-2026-0001')
    expect(snapshot().notices).toHaveLength(1)
  })

  it('零值 / 低于检出限的已回报项不能发起补采通知', () => {
    const zeroItem = createResampleNotice({ planItemId: 'PI-01', initiator: '张三' })
    const belowItem = createResampleNotice({ planItemId: 'PI-02', initiator: '李四' })
    expect(zeroItem.ok).toBe(false)
    expect(zeroItem.message).toContain('不是「没有结果')
    expect(belowItem.ok).toBe(false)
    expect(snapshot().notices).toHaveLength(0)
  })

  it('相同 requestId 的重复提交幂等返回同一张通知', () => {
    const first = createResampleNotice({ planItemId: 'PI-03', initiator: '张三', requestId: 'req-001' })
    const retry = createResampleNotice({ planItemId: 'PI-03', initiator: '张三', requestId: 'req-001' })
    expect(first.ok).toBe(true)
    expect(retry.ok).toBe(true)
    expect(retry.data!.id).toBe(first.data!.id)
    expect(snapshot().notices).toHaveLength(1)
  })
})

describe('任务派发：关联通知并给未回空项说明原因', () => {
  beforeEach(() => enterThreePhoneSamples())

  it('派发单 PF-2026-0001 关联通知，原因写明未回回单与计划项', () => {
    const { noticeId, noticeNo, dispatchNo } = createAndDispatchPi03()
    const state = snapshot()
    const notice = state.notices.find((n) => n.id === noticeId)!
    const dispatch = state.dispatches.find((d) => d.noticeId === noticeId)!

    expect(notice.status).toBe('已派发')
    expect(dispatch.dispatchNo).toBe('PF-2026-0001')
    expect(dispatch.noticeNo).toBe(noticeNo)
    expect(dispatch.reason).toContain('未回回单')
    expect(dispatch.reason).toContain('A01-S03')
    expect(dispatch.reason).toContain('西北排水沟样点')
    expect(dispatch.reasonCodeLabel).toBe('实验室未回化验单')
    expect(dispatch.title).toContain('土样补采')
    expect(dispatchNo).toBe('PF-2026-0001')

    // 同步镜像到既有「任务派发」模块，带上关联通知与缺样原因字段
    const taskRows = listRows('task_assign')
    const mirror = taskRows.find((row) => row['关联补采通知'] === noticeNo)
    expect(mirror).toBeTruthy()
    expect(mirror!['缺样原因']).toBe('实验室未回化验单')
    expect(String(mirror!['任务内容'])).toContain(noticeNo)
    expect(String(mirror!['备注说明'])).toContain('空项原因说明')
    expect(mirror!['登记编号']).toBe(dispatchNo)
  })

  it('同一通知不能重复派发，任务派发模块只有一条镜像', () => {
    const { noticeId, noticeNo } = createAndDispatchPi03()
    const again = dispatchResampleNotice(noticeId, { dispatcher: '李四' })
    expect(again.ok).toBe(false)
    expect(again.message).toContain('不能重复派发')
    expect(snapshot().dispatches).toHaveLength(1)
    expect(listRows('task_assign').filter((row) => row['关联补采通知'] === noticeNo)).toHaveLength(1)
  })
})

describe('采样员领走补采并接着办', () => {
  beforeEach(() => enterThreePhoneSamples())

  it('陈磊领走未回补采，派发单进入进行中并回写任务模块', () => {
    const { noticeId, noticeNo } = createAndDispatchPi03()
    const claim = claimResampleNotice(noticeId, { claimer: '陈磊', at: `${T}09:40:00` })
    expect(claim.ok, claim.message).toBe(true)

    const state = snapshot()
    const notice = state.notices[0]
    const dispatch = state.dispatches[0]
    expect(notice.status).toBe('已领取')
    expect(notice.claimer).toBe('陈磊')
    expect(dispatch.status).toBe('进行中')
    expect(dispatch.claimedBy).toBe('陈磊')
    expect(dispatch.assignee).toBe('陈磊')

    const mirror = listRows('task_assign').find((row) => row['关联补采通知'] === noticeNo)!
    expect(mirror['执行人员']).toBe('陈磊')
    expect(mirror['完成状态']).toBe('进行中')

    const second = claimResampleNotice(noticeId, { claimer: '周敏' })
    expect(second.ok).toBe(false)
    expect(second.message).toContain('陈磊')
  })

  it('通知未派发时不能直接领取', () => {
    const created = createResampleNotice({ planItemId: 'PI-03', initiator: '张三' })
    const result = claimResampleNotice(created.data!.id, { claimer: '陈磊' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('尚未派发')
  })
})

describe('迟到原单核对、确认人与最终追溯（题目验收走查）', () => {
  beforeEach(() => enterThreePhoneSamples())

  it('领走后补录迟到化验单 → 开始工作核对 → 登记确认人 → 办结 → 仍能找到确认结果与归属', () => {
    const { noticeId, noticeNo } = createAndDispatchPi03()
    expect(claimResampleNotice(noticeId, { claimer: '陈磊', at: `${T}09:40:00` }).ok).toBe(true)
    expect(startResampleWork(noticeId, { worker: '陈磊', at: `${T}09:45:00` }).ok).toBe(true)
    expect(snapshot().notices[0].status).toBe('证据核对中')

    // 领走之后原资料才迟到补录：LAB-20261203-03，碱解氮 92.0
    const late = supplementLateReport({
      reportNo: 'LAB-20261203-03',
      planItemId: 'PI-03',
      kind: '正常数值',
      value: '92.0',
      arrivedAt: `${T}08:40:00`,
      evidenceRef: 'lab-LAB-20261203-03.jpg,回单-20261203.jpg',
      operator: '李四',
      at: `${T}09:48:00`,
    })
    expect(late.ok, late.message).toBe(true)
    const lateReportId = late.data!.id
    expect(late.data!.owner).toBe('李四') // 归属随计划项负责人

    // 确认人必填
    const noConfirmer = verifyLateEvidence({
      noticeId,
      reportId: lateReportId,
      checker: '陈磊',
      confirmer: '',
      matched: true,
      decision: '接受迟到原单',
    })
    expect(noConfirmer.ok).toBe(false)
    expect(noConfirmer.message).toContain('确认人')

    // 证据不一致不能接受
    const mismatch = verifyLateEvidence({
      noticeId,
      reportId: lateReportId,
      checker: '陈磊',
      confirmer: '李四',
      matched: false,
      decision: '接受迟到原单',
    })
    expect(mismatch.ok).toBe(false)
    expect(mismatch.message).toContain('核对未通过')

    // 别的计划项的化验单不能冒充本通知的迟到证据（种子无效单属于 PI-05）
    const wrongItem = verifyLateEvidence({
      noticeId,
      reportId: 'RPT-SEED-01',
      checker: '陈磊',
      confirmer: '李四',
      matched: true,
      decision: '接受迟到原单',
    })
    expect(wrongItem.ok).toBe(false)
    expect(wrongItem.message).toContain('不一致')

    // 正式核对 + 确认
    const verified = verifyLateEvidence({
      noticeId,
      reportId: lateReportId,
      checker: '陈磊',
      confirmer: '李四',
      matched: true,
      decision: '接受迟到原单',
      note: '编号、地块样点与回单凭证一致',
      at: `${T}09:52:00`,
    })
    expect(verified.ok, verified.message).toBe(true)
    expect(verified.data!.checkedBy).toBe('陈磊')
    expect(verified.data!.confirmer).toBe('李四')

    const stateAfterVerify = snapshot()
    const report = stateAfterVerify.reports.find((r) => r.id === lateReportId)!
    expect(report.confirmedBy).toBe('李四')
    expect(report.confirmedAt).toBe(`${T}09:52:00`)
    expect(stateAfterVerify.notices[0].evidenceCheck?.confirmer).toBe('李四')

    // 办结
    const done = completeResampleNotice(noticeId, { completer: '陈磊', at: `${T}09:55:00` })
    expect(done.ok, done.message).toBe(true)
    expect(done.data!.status).toBe('已完成')
    expect(done.data!.resolution).toBe('LATE_ORIGINAL_CONFIRMED')

    const finalState = snapshot()
    expect(finalState.dispatches[0].status).toBe('已完成')
    const mirror = listRows('task_assign').find((row) => row['关联补采通知'] === noticeNo)!
    expect(mirror['完成状态']).toBe('已完成')
    expect(mirror.status).toBe('已确认')
    expect(mirror.pending).toBe(false)

    // 全链路追溯：确认结果、确认人、归属都还在
    const trace = getTraceChain('PI-03')!
    expect(trace).not.toBeNull()
    expect(trace.latestConfirmed).not.toBeNull()
    expect(trace.latestConfirmed!.display).toBe('92')
    expect(trace.latestConfirmed!.reportNo).toBe('LAB-20261203-03')
    expect(trace.latestConfirmed!.confirmer).toBe('李四')
    expect(trace.latestConfirmed!.owner).toBe('李四')
    expect(trace.attribution.owner).toBe('李四')
    expect(trace.attribution.sampler).toBe('陈磊')
    // PI-03 自身的手机记录是「没有结果」；同地块另外两份分别是零值与低于检出限
    expect(trace.phoneResults.map((r) => r.kind)).toEqual(['没有结果'])
    const plotKinds = snapshot()
      .results.filter((r) => r.plotCode === 'PLOT-A01')
      .map((r) => r.kind)
    expect(plotKinds).toHaveLength(3)
    expect(new Set(plotKinds)).toEqual(new Set(['低于检出限', '零值', '没有结果']))
    const actions = trace.auditTrail.map((e) => e.action).join('|')
    expect(actions).toContain('发起土样补采通知')
    expect(actions).toContain('任务派发')
    expect(actions).toContain('领走补采')
    expect(actions).toContain('开始工作')
    expect(actions).toContain('迟到证据核对确认')
    expect(actions).toContain('完成补采')
  })
})

describe('无效化验单可回查，但不能确认证据或直接完成补采', () => {
  it('种子无效化验单可以回查并留痕，且不能作为 PI-05 补采的迟到证据', () => {
    const reviewed = reviewLabReport({ reportId: 'RPT-SEED-01', reviewer: '陈磊', note: '维持无效判定', at: `${T}10:00:00` })
    expect(reviewed.ok, reviewed.message).toBe(true)
    expect(reviewed.data!.validity).toBe('无效')
    expect(reviewed.data!.invalidReason).toContain('B01-S02')
    expect(reviewed.data!.reviews).toHaveLength(1)
    expect(reviewed.message).toContain('不能直接完成补采')

    // PI-05 录入未回 → 通知 → 派发 → 领取 → 开始工作
    expect(
      recordPhoneResult({ planItemId: 'PI-05', kind: '没有结果', reporter: '王五', at: `${T}10:05:00` }).ok,
    ).toBe(true)
    const notice = createResampleNotice({ planItemId: 'PI-05', initiator: '李四', at: `${T}10:10:00` })
    expect(notice.ok).toBe(true)
    const noticeId = notice.data!.id
    expect(dispatchResampleNotice(noticeId, { dispatcher: '李四', at: `${T}10:12:00` }).ok).toBe(true)
    expect(claimResampleNotice(noticeId, { claimer: '王五', at: `${T}10:15:00` }).ok).toBe(true)
    expect(startResampleWork(noticeId, { worker: '王五', at: `${T}10:20:00` }).ok).toBe(true)

    // 试图用无效单确认接受 → 拒绝
    const useInvalid = verifyLateEvidence({
      noticeId,
      reportId: 'RPT-SEED-01',
      checker: '王五',
      confirmer: '李四',
      matched: true,
      decision: '接受迟到原单',
    })
    expect(useInvalid.ok).toBe(false)
    expect(useInvalid.message).toContain('无效')
    expect(useInvalid.message).toContain('回查')
    expect(snapshot().notices.find((n) => n.id === noticeId)!.evidenceCheck).toBeUndefined()

    // 没有有效核对记录，不能办结
    const completeBlocked = completeResampleNotice(noticeId, { completer: '王五' })
    expect(completeBlocked.ok).toBe(false)

    // 补录一张有效迟到单后走正常确认办结
    const validLate = supplementLateReport({
      reportNo: 'LAB-20261202-05',
      planItemId: 'PI-05',
      value: '1.6',
      arrivedAt: `${T}07:50:00`,
      operator: '李四',
      at: `${T}10:25:00`,
    })
    expect(validLate.ok).toBe(true)
    const verified = verifyLateEvidence({
      noticeId,
      reportId: validLate.data!.id,
      checker: '王五',
      confirmer: '李四',
      matched: true,
      decision: '接受迟到原单',
      at: `${T}10:30:00`,
    })
    expect(verified.ok, verified.message).toBe(true)
    expect(completeResampleNotice(noticeId, { completer: '王五', at: `${T}10:35:00` }).ok).toBe(true)

    const trace = getTraceChain('PI-05')!
    expect(trace.latestConfirmed!.reportNo).toBe('LAB-20261202-05')
    expect(trace.latestConfirmed!.confirmer).toBe('李四')

    // 无效单仍可再次回查
    const reviewedAgain = reviewLabReport({ reportNo: 'LAB-20261130-11', reviewer: '李四' })
    expect(reviewedAgain.ok).toBe(true)
    expect(reviewedAgain.data!.reviews).toHaveLength(2)
  })
})

describe('核对结论为仍需补采时，录入新补采结果后办结', () => {
  it('补采样本支持低于检出限记录，办结方式为 RESAMPLE_DONE', () => {
    expect(
      recordPhoneResult({ planItemId: 'PI-04', kind: '没有结果', reporter: '陈磊', at: `${T}11:00:00` }).ok,
    ).toBe(true)
    const notice = createResampleNotice({ planItemId: 'PI-04', initiator: '李四', at: `${T}11:05:00` })
    const noticeId = notice.data!.id
    expect(
      dispatchResampleNotice(noticeId, { dispatcher: '李四', assignee: '周敏', dueDate: '2026-12-08', at: `${T}11:08:00` }).ok,
    ).toBe(true)
    expect(claimResampleNotice(noticeId, { claimer: '周敏', at: `${T}11:12:00` }).ok).toBe(true)
    expect(startResampleWork(noticeId, { worker: '周敏', at: `${T}11:20:00` }).ok).toBe(true)

    const check = verifyLateEvidence({
      noticeId,
      checker: '周敏',
      confirmer: '李四',
      matched: false,
      decision: '仍需补采',
      note: '无迟到原单',
      at: `${T}11:22:00`,
    })
    expect(check.ok, check.message).toBe(true)

    // 未录入补采结果不能办结
    expect(completeResampleNotice(noticeId).ok).toBe(false)

    const resample = recordResampleResult({
      noticeId,
      kind: '低于检出限',
      detectionLimit: '0.01',
      reporter: '周敏',
      at: `${T}12:00:00`,
    })
    expect(resample.ok, resample.message).toBe(true)
    expect(resample.data!.display).toBe('<0.01')
    expect(resample.data!.value).toBeNull()

    const done = completeResampleNotice(noticeId, { completer: '周敏', at: `${T}12:10:00` })
    expect(done.ok, done.message).toBe(true)
    expect(done.data!.resolution).toBe('RESAMPLE_DONE')

    const trace = getTraceChain('PI-04')!
    expect(trace.resampleResult?.display).toBe('<0.01')
    expect(trace.resampleResult?.source).toBe('补采样本')
    expect(trace.latestConfirmed).toBeNull()
  })
})

describe('验收脚本 runAcceptanceScenario（题目最终走查）', () => {
  it('一键走查：三份手机录入 → 防重通知 → 派发说明 → 领走 → 补原资料 → 确认 → 追溯', () => {
    resetRows('task_assign')
    const result = runAcceptanceScenario()
    expect(result.ok, result.message).toBe(true)
    expect(result.noticeNo).toBe('BC-2026-0001')
    expect(result.trace?.latestConfirmed?.display).toBe('92')
    expect(result.trace?.latestConfirmed?.confirmer).toBe('李四')
    expect(result.trace?.latestConfirmed?.owner).toBe('李四')
    expect(result.trace?.attribution.owner).toBe('李四')

    const state = snapshot()
    expect(state.notices[0].status).toBe('已完成')
    expect(state.notices[0].evidenceCheck?.confirmer).toBe('李四')
    expect(listRows('task_assign').some((row) => row['关联补采通知'] === 'BC-2026-0001')).toBe(true)
  })

  it('resetSoilResample 恢复初始计划与无效化验单', () => {
    enterThreePhoneSamples()
    createResampleNotice({ planItemId: 'PI-03', initiator: '张三' })
    const reset = resetSoilResample()
    expect(reset.results).toHaveLength(0)
    expect(reset.notices).toHaveLength(0)
    expect(reset.reports).toHaveLength(1)
    expect(reset.reports[0].validity).toBe('无效')
    expect(snapshot().planItems).toHaveLength(5)
  })
})
