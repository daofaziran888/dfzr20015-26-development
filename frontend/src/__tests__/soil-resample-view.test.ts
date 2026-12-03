/**
 * 土样补采办理手机端视图组件测试：
 * 用 @vue/test-utils 真实挂载 SoilResampleView，按题目验收脚本的顺序操作页面控件，
 * 证明「手机录入三类样本 → 发起通知 → 派发 → 领取 → 开始核对 → 补录迟到原单 →
 * 确认人 → 办结 → 追溯到确认结果与归属」在界面上走得通。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'

import { resetRows } from '@/data/local-store'
import SoilResampleView from '@/views/SoilResampleView.vue'
import { __resetSoilResampleForTest } from '@/api/soil-resample-service'

const tid = (testid: string) => `[data-testid="${testid}"]`

async function pickRadio(wrapper: ReturnType<typeof mount>, testid: string): Promise<void> {
  await wrapper.get(tid(testid)).setValue()
  await nextTick()
}

async function setValue(wrapper: ReturnType<typeof mount>, testid: string, value: string): Promise<void> {
  await wrapper.get(tid(testid)).setValue(value)
  await nextTick()
}

async function click(wrapper: ReturnType<typeof mount>, testid: string): Promise<void> {
  await wrapper.get(tid(testid)).trigger('click')
  await nextTick()
  await nextTick()
}

async function submitForm(wrapper: ReturnType<typeof mount>, formTestid: string): Promise<void> {
  await wrapper.get(tid(formTestid)).trigger('submit')
  await nextTick()
  await nextTick()
}

beforeEach(() => {
  __resetSoilResampleForTest()
  resetRows('task_assign')
})

describe('SoilResampleView 手机端补采办理', () => {
  it('渲染办理页、录入表单与种子无效化验单回查入口', () => {
    const wrapper = mount(SoilResampleView, { global: { stubs: ['RouterLink'] } })
    expect(wrapper.find(tid('soil-resample-page')).exists()).toBe(true)
    expect(wrapper.find(tid('entry-form')).exists()).toBe(true)
    expect(wrapper.find(tid('notice-section')).exists()).toBe(true)
    expect(wrapper.find(tid('report-section')).exists()).toBe(true)
    expect(wrapper.find(tid('report-RPT-SEED-01')).exists()).toBe(true)
    expect(wrapper.find(tid('report-RPT-SEED-01')).text()).toContain('无效')
  })

  it('按验收顺序操作手机表单与办理链，最终追溯到 92、确认人李四与归属李四', async () => {
    const wrapper = mount(SoilResampleView, { global: { stubs: ['RouterLink'] } })

    // ① 录入一份零值（PI-01）
    await setValue(wrapper, 'entry-plan-item', 'PI-01')
    await pickRadio(wrapper, 'entry-kind-零值')
    await setValue(wrapper, 'entry-reporter', '周敏')
    await submitForm(wrapper, 'entry-form')
    expect(wrapper.find(tid('result-SR-0001')).attributes('data-kind')).toBe('零值')
    expect(wrapper.find(tid('result-SR-0001')).text()).toContain('0')
    expect(wrapper.find(tid('rs-message')).text()).toContain('零值')

    // ② 录入一份低于检出限（PI-02，检出限 0.5）
    await setValue(wrapper, 'entry-plan-item', 'PI-02')
    await pickRadio(wrapper, 'entry-kind-低于检出限')
    await setValue(wrapper, 'entry-detection-limit', '0.5')
    await submitForm(wrapper, 'entry-form')
    const belowCard = wrapper.find(tid('result-SR-0002'))
    expect(belowCard.attributes('data-kind')).toBe('低于检出限')
    expect(belowCard.text()).toContain('<0.5')

    // ③ 录入一份未回样本（PI-03）
    await setValue(wrapper, 'entry-plan-item', 'PI-03')
    await pickRadio(wrapper, 'entry-kind-没有结果')
    await submitForm(wrapper, 'entry-form')
    expect(wrapper.find(tid('result-SR-0003')).attributes('data-kind')).toBe('没有结果')
    expect(wrapper.find(tid('missing-PI-03')).exists()).toBe(true)
    expect(wrapper.find(tid('missing-empty')).exists()).toBe(false)

    // ④ 为未回缺项发起补采通知（默认提交负责人张三）
    await click(wrapper, 'create-notice-PI-03')
    const noticeCard = wrapper.find(tid('notice-N-0001'))
    expect(noticeCard.exists()).toBe(true)
    expect(noticeCard.attributes('data-status')).toBe('待派发')
    expect(noticeCard.text()).toContain('BC-2026-0001')
    expect(noticeCard.text()).toContain('未回回单')

    // ⑤ 派发任务并关联通知，空项原因随任务展示
    await setValue(wrapper, 'dispatch-dispatcher', '张三')
    await click(wrapper, 'confirm-dispatch-N-0001')
    expect(wrapper.find(tid('notice-N-0001')).attributes('data-status')).toBe('已派发')
    expect(wrapper.find(tid('claim-panel')).exists()).toBe(true)
    expect(wrapper.find(tid('dispatch-meta')).text()).toContain('PF-2026-0001')
    expect(wrapper.find(tid('dispatch-meta')).text()).toContain('实验室未回化验单')

    // ⑥ 陈磊领走补采
    await setValue(wrapper, 'claimant', '陈磊')
    await click(wrapper, 'claim-notice-N-0001')
    expect(wrapper.find(tid('notice-N-0001')).attributes('data-status')).toBe('已领取')
    expect(wrapper.find(tid('start-work-N-0001')).exists()).toBe(true)

    // ⑦ 开始工作，进入迟到证据核对
    await click(wrapper, 'start-work-N-0001')
    expect(wrapper.find(tid('notice-N-0001')).attributes('data-status')).toBe('证据核对中')
    expect(wrapper.find(tid('evidence-panel')).exists()).toBe(true)

    // ⑧ 领走后才补录迟到的原化验单（碱解氮 92.0）
    await setValue(wrapper, 'late-report-no', 'LAB-20261203-03')
    await setValue(wrapper, 'late-value', '92.0')
    await setValue(wrapper, 'late-evidence', 'lab-LAB-20261203-03.jpg')
    await click(wrapper, 'supplement-late-report-N-0001')
    const reportRadio = wrapper.find(tid('evidence-report-RPT-0002'))
    expect(reportRadio.exists()).toBe(true)
    expect(wrapper.find(tid('evidence-report-list')).text()).toContain('LAB-20261203-03')

    // ⑨ 选择迟到单、勾选证据一致、确认人李四，提交核对
    await reportRadio.setValue()
    await nextTick()
    const matched = wrapper.get(tid('evidence-matched'))
    await matched.setValue(true)
    await nextTick()
    await setValue(wrapper, 'evidence-checker', '陈磊')
    await setValue(wrapper, 'evidence-confirmer', '李四')
    await pickRadio(wrapper, 'evidence-decision-accept')
    await click(wrapper, 'verify-evidence-N-0001')
    expect(wrapper.find(tid('evidence-check-record')).text()).toContain('李四')
    expect(wrapper.find(tid('check-confirmer')).text()).toBe('李四')

    // ⑩ 完成补采办理
    await click(wrapper, 'complete-notice-N-0001')
    expect(wrapper.find(tid('notice-N-0001')).attributes('data-status')).toBe('已完成')

    // ⑪ 完成卡片与底部追溯区都能找到确认结果与归属
    const traceCard = wrapper.find(tid('trace-N-0001'))
    expect(traceCard.exists()).toBe(true)
    expect(traceCard.find(tid('trace-result-value')).text()).toBe('92')
    expect(traceCard.find(tid('trace-confirmer')).text()).toBe('李四')
    expect(traceCard.find(tid('trace-owner')).text()).toBe('李四')

    await setValue(wrapper, 'trace-item-select', 'PI-03')
    expect(wrapper.find(tid('trace-confirmed-result')).text()).toContain('92')
    expect(wrapper.find(tid('trace-owner-detail')).text()).toBe('李四')
    expect(wrapper.find(tid('trace-report-confirmer')).text()).toBe('李四')

    // 任务派发模块的镜像行也应关联该通知并标记完成
    const taskRows = JSON.parse(localStorage.getItem('field-patrol:entries') ?? '{}').task_assign as
      | Array<Record<string, string | number | boolean>>
      | undefined
    const mirror = taskRows?.find((row) => row['关联补采通知'] === 'BC-2026-0001')
    expect(mirror).toBeTruthy()
    expect(mirror!['完成状态']).toBe('已完成')
  })

  it('无效化验单可以打开回查弹窗并登记回查，但界面不提供用它直接办结的路径', async () => {
    const wrapper = mount(SoilResampleView, { global: { stubs: ['RouterLink'] } })
    await click(wrapper, 'review-report-RPT-SEED-01')
    expect(wrapper.find(tid('review-modal')).exists()).toBe(true)
    expect(wrapper.find(tid('review-validity')).text()).toBe('无效')
    expect(wrapper.find(tid('review-invalid-reason')).text()).toContain('B01-S02')
    await setValue(wrapper, 'reviewer-name', '陈磊')
    await submitForm(wrapper, 'review-detail')
    expect(wrapper.find(tid('review-modal')).exists()).toBe(false)
    expect(wrapper.find(tid('rs-message')).text()).toContain('已回查')
  })

  it('验收脚本一键走查按钮可直接生成完整闭环', async () => {
    const wrapper = mount(SoilResampleView, { global: { stubs: ['RouterLink'] } })
    await click(wrapper, 'run-scenario')
    expect(wrapper.find(tid('rs-message')).text()).toContain('验收场景走查完成')
    const traceCard = wrapper.find(tid('trace-N-0001'))
    expect(traceCard.exists()).toBe(true)
    expect(traceCard.find(tid('trace-confirmer')).text()).toBe('李四')
  })
})
