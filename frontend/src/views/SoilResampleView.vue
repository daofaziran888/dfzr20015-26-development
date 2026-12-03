<template>
  <section class="rs-page" data-testid="soil-resample-page" data-module="soil_resample">
    <header class="rs-header">
      <div class="rs-header-text">
        <p class="rs-eyebrow">土壤检测 · 手机端续办能力</p>
        <h2>土样补采办理</h2>
        <p class="rs-sub">
          等化验期间，采样人员可为同地块「没有结果 / 未回回单」的缺项发起土样补采通知。
          一张通知只对应计划中的一项缺样；派发写明空项原因，采样员领走后接着办；出发前核对迟到的原化验单证据并登记确认人；无效化验单只可回查，不能直接完成补采。
        </p>
      </div>
      <div class="rs-header-actions">
        <RouterLink class="btn" to="/soil" data-testid="link-soil">土壤检测台账</RouterLink>
        <button class="btn" type="button" data-testid="reset-demo" @click="resetDemo">重置演示数据</button>
        <button class="btn primary" type="button" data-testid="run-scenario" @click="runScenario">验收脚本一键走查</button>
      </div>
    </header>

    <output class="rs-message" :class="{ error: messageError }" data-testid="rs-message" aria-live="polite">{{ message }}</output>

    <div class="rs-stats" data-testid="rs-stats">
      <article v-for="card in statCards" :key="card.key" class="rs-stat" :data-testid="`stat-${card.key}`">
        <span>{{ card.label }}</span>
        <strong>{{ card.value }}</strong>
      </article>
    </div>

    <!-- ① 手机录入：零值 / 低于检出限 / 没有结果 分别记录 -->
    <section class="rs-card" data-testid="entry-section">
      <h3><span class="rs-step-no">1</span>手机录入化验结果</h3>
      <p class="rs-hint">三类特殊结果分别记录：零值固定记 0；低于检出限记为「&lt; 检出限」，绝不写成 0；没有结果即未回回单的缺样。</p>
      <form class="rs-form" data-testid="entry-form" @submit.prevent="submitResult">
        <label class="rs-field">
          <span>计划采样项</span>
          <select v-model="entry.planItemId" data-testid="entry-plan-item">
            <option v-for="item in state.planItems" :key="item.id" :value="item.id">
              {{ item.plotCode }} · {{ item.pointName }} · {{ item.indicator }}（{{ item.itemCode }}／归属 {{ item.owner }}）
            </option>
          </select>
        </label>

        <fieldset class="rs-kind-group" data-testid="entry-kind-group">
          <legend>结果分类（分别记录）</legend>
          <label
            v-for="kind in RESULT_KINDS"
            :key="kind"
            class="rs-kind"
            :class="{ active: entry.kind === kind, [`kind-${kind}`]: true }"
          >
            <input type="radio" name="entry-kind" :value="kind" v-model="entry.kind" :data-testid="`entry-kind-${kind}`" />
            <span class="rs-kind-label">{{ kind }}</span>
            <small>{{ RESULT_KIND_HINT[kind] }}</small>
          </label>
        </fieldset>

        <div class="rs-field-row">
          <label v-if="entry.kind === '正常数值' || entry.kind === '零值'" class="rs-field">
            <span>数值{{ entry.kind === '零值' ? '（零值固定为 0）' : '' }}</span>
            <input
              v-model="entry.value"
              type="number"
              step="any"
              data-testid="entry-value"
              :disabled="entry.kind === '零值'"
              :placeholder="entry.kind === '零值' ? '0' : '如 92.0'"
            />
          </label>
          <label v-if="entry.kind === '低于检出限'" class="rs-field">
            <span>检出限</span>
            <input v-model="entry.detectionLimit" type="number" step="any" min="0" data-testid="entry-detection-limit" placeholder="如 0.5" />
          </label>
          <label class="rs-field">
            <span>录入人</span>
            <input v-model="entry.reporter" data-testid="entry-reporter" placeholder="采样人员姓名" />
          </label>
        </div>

        <div class="rs-form-actions">
          <button class="btn primary" type="submit" data-testid="submit-result">录入结果</button>
          <span class="rs-preview" data-testid="entry-preview">规范记录预览：{{ entryPreview }}</span>
        </div>
      </form>

      <div class="rs-result-list" data-testid="result-list">
        <article
          v-for="record in recentResults"
          :key="record.id"
          class="rs-result"
          :data-testid="`result-${record.id}`"
          :data-kind="record.kind"
        >
          <span class="rs-badge" :class="kindBadgeClass(record.kind)">{{ record.kind }}</span>
          <div class="rs-result-body">
            <strong>{{ record.itemCode }} · {{ record.indicator }}</strong>
            <small>
              {{ record.plotCode }} {{ record.pointName }} · 展示值 <b data-testid="result-display">{{ record.display }}</b>
              · {{ record.reporter }} 录入 · {{ record.recordedAt }}
            </small>
          </div>
        </article>
        <p v-if="!state.results.length" class="rs-empty" data-testid="result-empty">还没有手机录入的结果</p>
      </div>
    </section>

    <!-- ② 缺项发起通知 + 派发 + 领取 + 证据核对 + 办结 -->
    <section class="rs-card" data-testid="notice-section">
      <h3><span class="rs-step-no">2</span>同地块缺项发起补采通知并办理</h3>
      <p class="rs-hint">
        下方仅列出明确录入「没有结果」的未回缺项。发起通知时选择空项原因；同一缺项已有进行中通知时，两位负责人同时提交也只能派一次。
      </p>

      <div class="rs-missing-list" data-testid="missing-list">
        <article v-for="item in missingItems" :key="item.id" class="rs-missing" :data-testid="`missing-${item.id}`">
          <div class="rs-missing-head">
            <div>
              <strong>{{ item.plotCode }} · {{ item.pointName }}</strong>
              <small>{{ item.itemCode }}｜{{ item.indicator }}｜采样 {{ item.sampler }}｜归属负责人 {{ item.owner }}</small>
            </div>
            <span class="rs-badge danger">未回回单</span>
          </div>
          <div class="rs-missing-form">
            <label class="rs-field">
              <span>空项原因归类（派发时写明）</span>
              <select v-model="noticeForm(item.id).reasonCode" :data-testid="`notice-reason-${item.id}`">
                <option v-for="reason in reasonOptions" :key="reason.code" :value="reason.code">{{ reason.label }}</option>
              </select>
            </label>
            <label class="rs-field">
              <span>提交负责人</span>
              <input v-model="noticeForm(item.id).initiator" :data-testid="`notice-initiator-${item.id}`" placeholder="如 张三" />
            </label>
            <button class="btn primary" type="button" :data-testid="`create-notice-${item.id}`" @click="createNoticeFor(item)">
              发起补采通知
            </button>
          </div>
        </article>
        <p v-if="!missingItems.length" class="rs-empty" data-testid="missing-empty">
          当前没有「没有结果」的未回缺项；可先在第 1 步选择计划项录入一份未回样本。
        </p>
      </div>

      <h4 class="rs-subhead">补采通知与办理链</h4>
      <div class="rs-notice-list" data-testid="notice-list">
        <article
          v-for="notice in state.notices"
          :key="notice.id"
          class="rs-notice"
          :data-testid="`notice-${notice.id}`"
          :data-status="notice.status"
        >
          <header class="rs-notice-head">
            <div>
              <strong data-testid="notice-no">{{ notice.noticeNo }}</strong>
              <small>{{ notice.itemCode }}｜{{ notice.plotCode }} {{ notice.pointName }}｜{{ notice.indicator }}</small>
            </div>
            <span class="rs-status" :class="statusClass(notice.status)" data-testid="notice-status">{{ notice.status }}</span>
          </header>
          <p class="rs-reason" data-testid="notice-reason">{{ notice.reason }}</p>
          <p class="rs-meta-line">
            发起人：{{ notice.initiator }} · {{ notice.createdAt }}
            <template v-if="notice.claimer"> · 领走：{{ notice.claimer }}（{{ notice.claimedAt }}）</template>
          </p>

          <!-- 待派发 -->
          <div v-if="notice.status === '待派发'" class="rs-panel" data-testid="dispatch-panel">
            <h5>任务派发 · 关联土样补采通知</h5>
            <div class="rs-field-row">
              <label class="rs-field"><span>派发负责人</span><input v-model="wf(notice.id).dispatcher" data-testid="dispatch-dispatcher" /></label>
              <label class="rs-field"><span>执行采样员（留空待领取）</span><input v-model="wf(notice.id).assignee" data-testid="dispatch-assignee" placeholder="可留空" /></label>
              <label class="rs-field"><span>截止日期</span><input v-model="wf(notice.id).dueDate" type="date" data-testid="dispatch-due" /></label>
            </div>
            <p class="rs-reason-box" data-testid="dispatch-reason-preview">任务将向采样员说明空项原因：{{ notice.reason }}</p>
            <button class="btn primary" type="button" :data-testid="`confirm-dispatch-${notice.id}`" @click="dispatchNotice(notice)">
              派发任务并关联通知
            </button>
          </div>

          <!-- 已派发：采样员领走 -->
          <div v-else-if="notice.status === '已派发'" class="rs-panel" data-testid="claim-panel">
            <p class="rs-meta-line" data-testid="dispatch-meta">
              派发单 {{ dispatchOf(notice.id)?.dispatchNo }} · 原因归类：{{ dispatchOf(notice.id)?.reasonCodeLabel }} · 截止 {{ dispatchOf(notice.id)?.dueDate }}
            </p>
            <div class="rs-inline-form">
              <input v-model="wf(notice.id).claimer" data-testid="claimant" placeholder="领走补采的采样员姓名" />
              <button class="btn primary" type="button" :data-testid="`claim-notice-${notice.id}`" @click="claimNotice(notice)">领走补采</button>
            </div>
          </div>

          <!-- 已领取 / 证据核对中 -->
          <div v-else-if="notice.status === '已领取' || notice.status === '证据核对中'" class="rs-panel" data-testid="work-panel">
            <button
              v-if="notice.status === '已领取'"
              class="btn primary"
              type="button"
              :data-testid="`start-work-${notice.id}`"
              @click="startWork(notice)"
            >
              开始工作 · 核对迟到样本证据
            </button>

            <div v-if="notice.status === '证据核对中'" class="rs-evidence" data-testid="evidence-panel">
              <h5>迟到样本证据核对（补采员准备出发时）</h5>

              <div class="rs-late-add" data-testid="late-add">
                <h6>补录迟到的原化验单（领走补采后原资料才到达）</h6>
                <div class="rs-field-row">
                  <label class="rs-field"><span>化验单编号</span><input v-model="wf(notice.id).lateReportNo" data-testid="late-report-no" placeholder="LAB-20261203-03" /></label>
                  <label class="rs-field"><span>到达时间</span><input v-model="wf(notice.id).lateArrivedAt" data-testid="late-arrived-at" placeholder="2026-12-03 08:40:00" /></label>
                  <label class="rs-field"><span>结果数值</span><input v-model="wf(notice.id).lateValue" type="number" step="any" data-testid="late-value" placeholder="如 92.0" /></label>
                  <label class="rs-field"><span>凭证（化验单/回单照片）</span><input v-model="wf(notice.id).lateEvidence" data-testid="late-evidence" placeholder="照片编号或说明" /></label>
                </div>
                <button class="btn" type="button" :data-testid="`supplement-late-report-${notice.id}`" @click="supplementLate(notice)">补录原资料</button>
              </div>

              <p class="rs-hint">该计划项可核对的化验单（含迟到单；无效单不能作为确认依据）：</p>
              <div class="rs-report-picks" data-testid="evidence-report-list">
                <label
                  v-for="rep in reportsOfItem(notice.planItemId)"
                  :key="rep.id"
                  class="rs-report-pick"
                  :class="{ invalid: rep.validity === '无效' }"
                >
                  <input
                    type="radio"
                    :name="`evidence-${notice.id}`"
                    :value="rep.id"
                    v-model="wf(notice.id).reportId"
                    :data-testid="`evidence-report-${rep.id}`"
                  />
                  <span>
                    <b>{{ rep.reportNo }}</b> · {{ rep.indicator }} ＝ {{ rep.display }} · 到达 {{ rep.arrivedAt }}
                    <span class="rs-badge" :class="rep.validity === '有效' ? 'ok' : 'danger'" data-testid="evidence-report-validity">{{ rep.validity }}</span>
                    <small v-if="rep.invalidReason" class="rs-invalid-reason">无效原因：{{ rep.invalidReason }}</small>
                  </span>
                </label>
                <p v-if="!reportsOfItem(notice.planItemId).length" class="rs-empty">
                  暂无化验单；可先在上方补录迟到原资料。确无有效原单时，结论选择「仍需补采」。
                </p>
              </div>

              <label class="rs-checkline">
                <input type="checkbox" v-model="wf(notice.id).matched" data-testid="evidence-matched" />
                证据核对一致（化验单编号、地块/样点、样本编号、回单凭证均匹配）
              </label>
              <div class="rs-field-row">
                <label class="rs-field"><span>核对人（补采员）</span><input v-model="wf(notice.id).checker" data-testid="evidence-checker" /></label>
                <label class="rs-field">
                  <span>确认人（迟到结果归属确认）</span>
                  <input v-model="wf(notice.id).confirmer" data-testid="evidence-confirmer" placeholder="必填，用于追到确认人" />
                </label>
              </div>
              <fieldset class="rs-decision" data-testid="evidence-decision-group">
                <legend>核对结论</legend>
                <label><input type="radio" value="接受迟到原单" v-model="wf(notice.id).decision" data-testid="evidence-decision-accept" /> 接受迟到原单，免重复补采</label>
                <label><input type="radio" value="仍需补采" v-model="wf(notice.id).decision" data-testid="evidence-decision-resample" /> 原单不能采信，继续补采</label>
              </fieldset>
              <button class="btn primary" type="button" :data-testid="`verify-evidence-${notice.id}`" @click="verifyEvidence(notice)">
                提交核对与确认
              </button>

              <div v-if="notice.evidenceCheck" class="rs-check-record" data-testid="evidence-check-record">
                ✅ 核对记录 {{ notice.evidenceCheck.id }}：核对人 <b data-testid="check-checked-by">{{ notice.evidenceCheck.checkedBy }}</b>；
                确认人 <b data-testid="check-confirmer">{{ notice.evidenceCheck.confirmer }}</b>；
                结论 <b>{{ notice.evidenceCheck.decision }}</b>；确认时间 {{ notice.evidenceCheck.confirmedAt }}
              </div>

              <div v-if="notice.evidenceCheck?.decision === '仍需补采'" class="rs-resample-form" data-testid="resample-result-form">
                <h6>录入本次补采样本结果</h6>
                <div class="rs-field-row">
                  <label class="rs-field">
                    <span>结果分类</span>
                    <select v-model="wf(notice.id).resampleKind" data-testid="resample-kind">
                      <option v-for="kind in RESULT_KINDS" :key="kind" :value="kind">{{ kind }}</option>
                    </select>
                  </label>
                  <label v-if="wf(notice.id).resampleKind === '正常数值' || wf(notice.id).resampleKind === '零值'" class="rs-field">
                    <span>数值</span>
                    <input v-model="wf(notice.id).resampleValue" type="number" step="any" data-testid="resample-value" :disabled="wf(notice.id).resampleKind === '零值'" />
                  </label>
                  <label v-if="wf(notice.id).resampleKind === '低于检出限'" class="rs-field">
                    <span>检出限</span>
                    <input v-model="wf(notice.id).resampleDl" type="number" step="any" data-testid="resample-dl" />
                  </label>
                  <label class="rs-field"><span>录入人</span><input v-model="wf(notice.id).resampleReporter" data-testid="resample-reporter" /></label>
                </div>
                <button class="btn" type="button" :data-testid="`submit-resample-result-${notice.id}`" @click="submitResampleResult(notice)">保存补采结果</button>
              </div>

              <div class="rs-complete-row">
                <button class="btn primary" type="button" :data-testid="`complete-notice-${notice.id}`" @click="completeNotice(notice)">完成补采办理</button>
                <button class="btn ghost rs-danger-text" type="button" :data-testid="`cancel-notice-${notice.id}`" @click="cancelNoticeFlow(notice)">撤销通知</button>
              </div>
            </div>
          </div>

          <!-- 已完成：追溯摘要 -->
          <div v-else-if="notice.status === '已完成'" class="rs-trace-card" :data-testid="`trace-${notice.id}`">
            <h5>办理完成 · 确认结果与归属可查</h5>
            <p data-testid="trace-resolution">办结方式：{{ resolutionText(notice) }}</p>
            <p v-if="traceOf(notice.id)?.latestConfirmed" data-testid="trace-confirmed">
              确认结果：<b data-testid="trace-result-value">{{ traceOf(notice.id)?.latestConfirmed?.display }}</b>
              （{{ traceOf(notice.id)?.latestConfirmed?.reportNo }}，{{ traceOf(notice.id)?.latestConfirmed?.kind }}）；
              确认人 <b data-testid="trace-confirmer">{{ traceOf(notice.id)?.latestConfirmed?.confirmer }}</b>；
              结果归属负责人 <b data-testid="trace-owner">{{ traceOf(notice.id)?.latestConfirmed?.owner }}</b>
            </p>
            <p v-else-if="traceOf(notice.id)?.resampleResult" data-testid="trace-resample">
              补采结果：<b data-testid="trace-result-value">{{ traceOf(notice.id)?.resampleResult?.display }}</b>
              （{{ traceOf(notice.id)?.resampleResult?.kind }}）；归属负责人 <b data-testid="trace-owner">{{ itemOwner(notice.planItemId) }}</b>
            </p>
            <p class="rs-meta-line">
              领走/补采员：{{ notice.claimer }} · 办结人：{{ notice.completer }} · 完成时间：{{ notice.completedAt }}
            </p>
            <details class="rs-audit-details" data-testid="trace-audit">
              <summary>查看审计轨迹（{{ traceOf(notice.id)?.auditTrail.length ?? 0 }} 条）</summary>
              <ol class="rs-audit-list">
                <li v-for="(event, idx) in traceOf(notice.id)?.auditTrail ?? []" :key="idx">
                  <time>{{ event.at }}</time>
                  <b>{{ event.actor }}</b> · {{ event.action }} — {{ event.detail }}
                </li>
              </ol>
            </details>
          </div>

          <div v-else-if="notice.status === '已撤销'" class="rs-panel rs-cancelled" data-testid="cancelled-panel">
            通知已撤销：{{ notice.cancelReason }}
          </div>
        </article>
        <p v-if="!state.notices.length" class="rs-empty" data-testid="notice-empty">还没有补采通知，先在上方为未回缺项发起。</p>
      </div>
    </section>

    <!-- ③ 化验单回查 -->
    <section class="rs-card" data-testid="report-section">
      <h3><span class="rs-step-no">3</span>化验单回查</h3>
      <p class="rs-hint">所有化验单（含无效单）都可回查并留痕；无效化验单不能确认迟到证据，也不能直接完成补采。</p>
      <div class="rs-filter-row" data-testid="report-filters">
        <button
          v-for="filter in reportFilters"
          :key="filter"
          class="btn"
          :class="{ primary: reportFilter === filter }"
          type="button"
          :data-testid="`report-filter-${filter}`"
          @click="reportFilter = filter"
        >
          {{ filter }}
        </button>
      </div>
      <div class="rs-report-list" data-testid="report-list">
        <article
          v-for="rep in filteredReports"
          :key="rep.id"
          class="rs-report"
          :data-testid="`report-${rep.id}`"
          :data-validity="rep.validity"
        >
          <div class="rs-report-main">
            <strong>{{ rep.reportNo }}</strong>
            <small>{{ rep.itemCode }}｜{{ rep.plotCode }} {{ rep.pointName }}｜{{ rep.indicator }} ＝ {{ rep.display }}</small>
            <small>到达 {{ rep.arrivedAt }}｜归属 {{ rep.owner }}<template v-if="rep.confirmedBy">｜确认人 {{ rep.confirmedBy }}</template></small>
            <p v-if="rep.validity === '无效'" class="rs-invalid-reason" data-testid="report-invalid-reason">无效原因：{{ rep.invalidReason }}</p>
          </div>
          <span class="rs-badge" :class="rep.validity === '有效' ? 'ok' : 'danger'">{{ rep.validity }}</span>
          <button class="btn" type="button" :data-testid="`review-report-${rep.id}`" @click="openReview(rep)">回查</button>
        </article>
        <p v-if="!filteredReports.length" class="rs-empty" data-testid="report-empty">当前筛选下没有化验单</p>
      </div>
    </section>

    <!-- ④ 计划项级追溯 -->
    <section class="rs-card" data-testid="trace-section">
      <h3><span class="rs-step-no">4</span>缺项确认结果与归属追溯</h3>
      <label class="rs-field rs-trace-select">
        <span>选择计划项</span>
        <select v-model="traceItemId" data-testid="trace-item-select">
          <option v-for="item in state.planItems" :key="item.id" :value="item.id">
            {{ item.plotCode }} · {{ item.itemCode }} · {{ item.pointName }}（{{ item.indicator }}）
          </option>
        </select>
      </label>
      <div v-if="traceChain" class="rs-trace-detail" data-testid="trace-detail">
        <div class="rs-trace-grid">
          <div><span>计划编号</span><b>{{ traceChain.planItem.planNo }}</b></div>
          <div><span>地块 / 样点</span><b>{{ traceChain.planItem.plotCode }} · {{ traceChain.planItem.pointName }}</b></div>
          <div><span>采样人</span><b>{{ traceChain.attribution.sampler }}</b></div>
          <div><span>归属负责人</span><b data-testid="trace-owner-detail">{{ traceChain.attribution.owner }}</b></div>
        </div>
        <div class="rs-trace-block">
          <h5>手机录入的结果分类</h5>
          <ul data-testid="trace-results">
            <li v-for="r in traceChain.phoneResults" :key="r.id" :data-kind="r.kind">{{ r.kind }}：{{ r.display }}（{{ r.reporter }} 录入）</li>
            <li v-if="!traceChain.phoneResults.length" class="rs-empty">暂无手机录入结果</li>
          </ul>
        </div>
        <div class="rs-trace-block">
          <h5>化验单与确认人</h5>
          <ul data-testid="trace-reports">
            <li v-for="rep in traceChain.reports" :key="rep.id">
              {{ rep.reportNo }}｜{{ rep.validity }}｜{{ rep.display }}
              <template v-if="rep.confirmedBy">｜确认人 <b data-testid="trace-report-confirmer">{{ rep.confirmedBy }}</b>（{{ rep.confirmedAt }}）</template>
            </li>
            <li v-if="!traceChain.reports.length" class="rs-empty">暂无化验单</li>
          </ul>
          <p v-if="traceChain.latestConfirmed" class="rs-confirmed-line" data-testid="trace-confirmed-result">
            最新确认结果：<b>{{ traceChain.latestConfirmed.display }}</b>，确认人 {{ traceChain.latestConfirmed.confirmer }}，归属 {{ traceChain.latestConfirmed.owner }}
          </p>
        </div>
        <div class="rs-trace-block">
          <h5>补采通知 / 派发 / 领取 / 核对</h5>
          <ul data-testid="trace-notices">
            <li v-for="n in traceChain.notices" :key="n.id">
              {{ n.noticeNo }}（{{ n.status }}）· 发起 {{ n.initiator }}
              <template v-if="n.claimer"> · 领取 {{ n.claimer }}</template>
              <template v-if="n.evidenceCheck"> · 核对 {{ n.evidenceCheck.checkedBy }}／确认人 {{ n.evidenceCheck.confirmer }}</template>
            </li>
            <li v-if="!traceChain.notices.length" class="rs-empty">暂无补采通知</li>
          </ul>
        </div>
      </div>
    </section>

    <!-- 化验单回查弹窗 -->
    <div v-if="reviewing" class="modal-backdrop" data-testid="review-modal" @click.self="closeReview">
      <form class="modal rs-review-modal" data-testid="review-detail" @submit.prevent="submitReview">
        <h3>化验单回查 · {{ reviewing.reportNo }}</h3>
        <dl class="rs-review-dl">
          <dt>计划项</dt>
          <dd>{{ reviewing.itemCode }}（{{ reviewing.plotCode }} {{ reviewing.pointName }}）</dd>
          <dt>检测项 / 结果</dt>
          <dd>{{ reviewing.indicator }}：{{ reviewing.display }}</dd>
          <dt>有效性</dt>
          <dd><span class="rs-badge" :class="reviewing.validity === '有效' ? 'ok' : 'danger'" data-testid="review-validity">{{ reviewing.validity }}</span></dd>
          <template v-if="reviewing.invalidReason">
            <dt>无效原因</dt>
            <dd class="rs-invalid-reason" data-testid="review-invalid-reason">{{ reviewing.invalidReason }}</dd>
          </template>
          <dt>到达时间</dt>
          <dd>{{ reviewing.arrivedAt }}</dd>
          <dt>凭证</dt>
          <dd>{{ reviewing.evidenceRef || '未登记' }}</dd>
          <dt>归属负责人</dt>
          <dd>{{ reviewing.owner }}</dd>
          <dt>确认人</dt>
          <dd>{{ reviewing.confirmedBy || '尚未确认' }}</dd>
        </dl>
        <div class="rs-review-history" data-testid="review-history">
          <h5>回查记录</h5>
          <ul>
            <li v-for="(rv, index) in reviewing.reviews" :key="index">{{ rv.at }} · {{ rv.reviewer }}<template v-if="rv.note">：{{ rv.note }}</template></li>
            <li v-if="!reviewing.reviews.length" class="rs-empty">还没有回查记录</li>
          </ul>
        </div>
        <label class="rs-field"><span>回查人</span><input v-model="reviewer" data-testid="reviewer-name" /></label>
        <label class="rs-field"><span>回查备注（可选）</span><input v-model="reviewNote" data-testid="review-note" placeholder="如：核对纸质回单后维持无效判定" /></label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="review-close" @click="closeReview">关闭</button>
          <button class="btn primary" type="submit" data-testid="review-submit">登记回查</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import { resetRows } from '@/data/local-store'
import {
  cancelResampleNotice,
  claimResampleNotice,
  completeResampleNotice,
  createResampleNotice,
  dispatchResampleNotice,
  recordPhoneResult,
  recordResampleResult,
  resetSoilResample,
  reviewLabReport,
  runAcceptanceScenario,
  snapshot,
  startResampleWork,
  supplementLateReport,
  verifyLateEvidence,
  MISSING_REASONS,
  RESULT_KINDS,
  RESULT_KIND_HINT,
} from '@/api/soil-resample-service'
import {
  buildTraceChain,
  classifyPhoneResult,
  computeStats,
  missingPlanItems,
  reportsForPlanItem,
  type LabReport,
  type MissingReasonCode,
  type PlanItem,
  type ResampleNotice,
  type ResampleState,
  type ResultKind,
  type TraceChain,
} from '@/domain/soil-resample'

const state = ref<ResampleState>(snapshot())
const message = ref('')
const messageError = ref(false)

function refresh(): void {
  state.value = snapshot()
}

function notify(text: string, error = false): void {
  message.value = text
  messageError.value = error
}

interface HandleResult {
  ok: boolean
  message: string
}

function handle(result: HandleResult): boolean {
  if (!result.ok) {
    notify(result.message, true)
    return false
  }
  notify(result.message)
  refresh()
  return true
}

/* ① 手机录入表单 */
const entry = reactive<{ planItemId: string; kind: ResultKind; value: string; detectionLimit: string; reporter: string }>({
  planItemId: 'PI-01',
  kind: '正常数值',
  value: '',
  detectionLimit: '',
  reporter: '周敏',
})

const entryPreview = computed(() => {
  const classified = classifyPhoneResult({
    kind: entry.kind,
    value: entry.kind === '零值' ? '0' : entry.value,
    detectionLimit: entry.detectionLimit,
  })
  return classified.ok ? `${classified.kind} → ${classified.display}` : classified.errors.join('；')
})

const recentResults = computed(() => [...state.value.results].reverse())

function submitResult(): void {
  const result = recordPhoneResult({
    planItemId: entry.planItemId,
    kind: entry.kind,
    value: entry.kind === '零值' ? '0' : entry.value,
    detectionLimit: entry.detectionLimit,
    reporter: entry.reporter,
  })
  if (handle(result)) {
    entry.value = ''
    entry.detectionLimit = ''
  }
}

/* ② 缺项与通知表单 */
const missingItems = computed<PlanItem[]>(() => missingPlanItems(state.value))
const reasonOptions = Object.values(MISSING_REASONS)

interface NoticeForm {
  reasonCode: MissingReasonCode
  initiator: string
}
const noticeForms = reactive<Record<string, NoticeForm>>({})
function noticeForm(id: string): NoticeForm {
  if (!noticeForms[id]) noticeForms[id] = { reasonCode: 'LAB_NO_RECEIPT', initiator: '张三' }
  return noticeForms[id]
}

function createNoticeFor(item: PlanItem): void {
  const form = noticeForm(item.id)
  handle(
    createResampleNotice({
      planItemId: item.id,
      initiator: form.initiator,
      reasonCode: form.reasonCode,
    }),
  )
}

interface WfForm {
  dispatcher: string
  assignee: string
  dueDate: string
  claimer: string
  reportId: string
  matched: boolean
  checker: string
  confirmer: string
  decision: '接受迟到原单' | '仍需补采'
  lateReportNo: string
  lateArrivedAt: string
  lateValue: string
  lateEvidence: string
  resampleKind: ResultKind
  resampleValue: string
  resampleDl: string
  resampleReporter: string
}
const wfForms = reactive<Record<string, WfForm>>({})
function wf(id: string): WfForm {
  if (!wfForms[id]) {
    wfForms[id] = {
      dispatcher: '张三',
      assignee: '',
      dueDate: '2026-12-05',
      claimer: '陈磊',
      reportId: '',
      matched: false,
      checker: '陈磊',
      confirmer: '李四',
      decision: '接受迟到原单',
      lateReportNo: '',
      lateArrivedAt: '2026-12-03 08:40:00',
      lateValue: '',
      lateEvidence: '',
      resampleKind: '正常数值',
      resampleValue: '',
      resampleDl: '',
      resampleReporter: '陈磊',
    }
  }
  return wfForms[id]
}

function dispatchOf(noticeId: string) {
  return state.value.dispatches.find((dispatch) => dispatch.noticeId === noticeId)
}

function reportsOfItem(planItemId: string): LabReport[] {
  return reportsForPlanItem(state.value, planItemId)
}

function itemOwner(planItemId: string): string {
  return state.value.planItems.find((item) => item.id === planItemId)?.owner ?? '—'
}

function traceOf(noticeId: string): TraceChain | null {
  const notice = state.value.notices.find((candidate) => candidate.id === noticeId)
  if (!notice) return null
  return buildTraceChain(state.value, notice.planItemId)
}

function dispatchNotice(notice: ResampleNotice): void {
  const form = wf(notice.id)
  handle(
    dispatchResampleNotice(notice.id, {
      dispatcher: form.dispatcher,
      assignee: form.assignee,
      dueDate: form.dueDate,
    }),
  )
}

function claimNotice(notice: ResampleNotice): void {
  handle(claimResampleNotice(notice.id, { claimer: wf(notice.id).claimer }))
}

function startWork(notice: ResampleNotice): void {
  handle(startResampleWork(notice.id, { worker: wf(notice.id).claimer }))
}

function supplementLate(notice: ResampleNotice): void {
  const form = wf(notice.id)
  const result = supplementLateReport({
    reportNo: form.lateReportNo,
    planItemId: notice.planItemId,
    kind: '正常数值',
    value: form.lateValue,
    arrivedAt: form.lateArrivedAt,
    evidenceRef: form.lateEvidence,
    operator: notice.claimer,
  })
  if (handle(result)) {
    form.lateReportNo = ''
    form.lateValue = ''
    form.lateEvidence = ''
  }
}

function verifyEvidence(notice: ResampleNotice): void {
  const form = wf(notice.id)
  handle(
    verifyLateEvidence({
      noticeId: notice.id,
      reportId: form.reportId || undefined,
      checker: form.checker,
      confirmer: form.confirmer,
      matched: form.matched,
      decision: form.decision,
    }),
  )
}

function submitResampleResult(notice: ResampleNotice): void {
  const form = wf(notice.id)
  handle(
    recordResampleResult({
      noticeId: notice.id,
      kind: form.resampleKind,
      value: form.resampleKind === '零值' ? '0' : form.resampleValue,
      detectionLimit: form.resampleDl,
      reporter: form.resampleReporter,
    }),
  )
}

function completeNotice(notice: ResampleNotice): void {
  handle(completeResampleNotice(notice.id, { completer: wf(notice.id).checker }))
}

function cancelNoticeFlow(notice: ResampleNotice): void {
  handle(cancelResampleNotice(notice.id, { operator: wf(notice.id).checker, reason: '现场核对后撤销' }))
}

function resolutionText(notice: ResampleNotice): string {
  if (notice.resolution === 'LATE_ORIGINAL_CONFIRMED') return '迟到原单经确认人确认，结果与归属保留，免重复补采'
  if (notice.resolution === 'RESAMPLE_DONE') return '按核对结论完成新土样补采并录入结果'
  return notice.status
}

/* ③ 化验单回查 */
const reportFilters = ['全部', '有效', '无效'] as const
const reportFilter = ref<(typeof reportFilters)[number]>('全部')
const filteredReports = computed<LabReport[]>(() =>
  state.value.reports
    .filter((report) => reportFilter.value === '全部' || report.validity === reportFilter.value)
    .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt)),
)

const reviewingId = ref<string | null>(null)
const reviewer = ref('陈磊')
const reviewNote = ref('')
const reviewing = computed<LabReport | null>(() => state.value.reports.find((r) => r.id === reviewingId.value) ?? null)

function openReview(report: LabReport): void {
  reviewingId.value = report.id
  reviewer.value = '陈磊'
  reviewNote.value = ''
}

function closeReview(): void {
  reviewingId.value = null
}

function submitReview(): void {
  if (!reviewing.value) return
  const result = reviewLabReport({ reportId: reviewing.value.id, reviewer: reviewer.value, note: reviewNote.value })
  if (handle(result)) closeReview()
}

/* ④ 计划项追溯 */
const traceItemId = ref('PI-03')
const traceChain = computed<TraceChain | null>(() => buildTraceChain(state.value, traceItemId.value))

/* 看板与样式 */
const stats = computed(() => computeStats(state.value))
const statCards = computed(() => [
  { key: 'planItems', label: '计划采样项', value: stats.value.planItems },
  { key: 'zero', label: '零值记录', value: stats.value.zero },
  { key: 'below', label: '低于检出限', value: stats.value.belowDetectionLimit },
  { key: 'noResult', label: '未回样本', value: stats.value.noResult },
  { key: 'active', label: '进行中补采', value: stats.value.noticesActive },
  { key: 'completed', label: '已办结', value: stats.value.completed },
  { key: 'invalid', label: '无效化验单', value: stats.value.invalidReports },
])

function kindBadgeClass(kind: ResultKind): string {
  if (kind === '零值') return 'zero'
  if (kind === '低于检出限') return 'dl'
  if (kind === '没有结果') return 'danger'
  return 'ok'
}

function statusClass(status: ResampleNotice['status']): string {
  if (status === '已完成') return 'is-done'
  if (status === '已撤销') return 'is-cancel'
  if (status === '待派发' || status === '已派发') return 'is-wait'
  return 'is-active'
}

function clearForms(): void {
  for (const key of Object.keys(wfForms)) delete wfForms[key]
  for (const key of Object.keys(noticeForms)) delete noticeForms[key]
}

function resetDemo(): void {
  resetSoilResample()
  resetRows('task_assign')
  clearForms()
  traceItemId.value = 'PI-03'
  refresh()
  notify('演示数据已重置为初始采样计划（含一张可回查的无效化验单）')
}

function runScenario(): void {
  resetRows('task_assign')
  clearForms()
  const result = runAcceptanceScenario()
  traceItemId.value = 'PI-03'
  refresh()
  notify(result.message, !result.ok)
}
</script>

<style scoped>
.rs-page {
  max-width: 920px;
  margin: 0 auto;
  padding-bottom: 40px;
}
.rs-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
  margin: 8px 0 14px;
}
.rs-eyebrow {
  margin: 0 0 4px;
  font-size: 12px;
  letter-spacing: 0.12em;
  color: #175849;
  font-weight: 700;
}
.rs-header h2 {
  margin: 0 0 8px;
  font-size: clamp(24px, 4vw, 32px);
}
.rs-sub {
  margin: 0;
  max-width: 640px;
  color: #50665e;
  font-size: 13px;
  line-height: 1.7;
}
.rs-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.rs-message {
  display: block;
  min-height: 22px;
  margin: 0 0 12px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #e6ede7;
  color: #234;
  font-size: 13px;
}
.rs-message:empty {
  display: none;
}
.rs-message.error {
  background: #fdecea;
  color: #b42318;
  border: 1px solid #f3c2bd;
}
.rs-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 10px;
  margin-bottom: 16px;
}
.rs-stat {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-top: 3px solid #708c70;
  border-radius: 10px;
  padding: 10px 12px;
}
.rs-stat span {
  display: block;
  font-size: 12px;
  color: #50665e;
}
.rs-stat strong {
  font: 600 22px/1.4 'IBM Plex Mono', monospace;
  color: #163e32;
}
.rs-card {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 14px;
  padding: 18px;
  margin-bottom: 18px;
  box-shadow: 0 1px 2px rgb(23 60 50 / 4%);
}
.rs-card h3 {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 6px;
  font-size: 18px;
  color: #163e32;
}
.rs-step-no {
  display: inline-grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #175849;
  color: #fff;
  font-size: 14px;
  flex: none;
}
.rs-subhead {
  margin: 18px 0 10px;
  font-size: 15px;
  color: #163e32;
  border-left: 4px solid #708c70;
  padding-left: 8px;
}
.rs-hint {
  margin: 0 0 12px;
  font-size: 12.5px;
  color: #50665e;
  line-height: 1.7;
}
.rs-form {
  display: grid;
  gap: 12px;
  padding: 14px;
  background: #f6f9f5;
  border: 1px dashed #b9cbbf;
  border-radius: 10px;
}
.rs-field {
  display: grid;
  gap: 5px;
  font-size: 13px;
  color: #344e40;
  min-width: 0;
}
.rs-field span {
  font-weight: 600;
}
.rs-field input,
.rs-field select {
  width: 100%;
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 8px;
  padding: 9px 10px;
  background: #fff;
  color: #192e27;
}
.rs-field input:disabled {
  background: #eef2ee;
  color: #50665e;
}
.rs-field-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}
.rs-kind-group {
  border: 0;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
}
.rs-kind-group legend {
  font-size: 13px;
  font-weight: 600;
  color: #344e40;
  margin-bottom: 6px;
}
.rs-kind {
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: auto auto;
  gap: 2px 8px;
  align-items: center;
  border: 1px solid #cfdbd5;
  border-radius: 10px;
  padding: 9px 10px;
  background: #fff;
  cursor: pointer;
}
.rs-kind input {
  grid-row: 1 / 3;
  width: 17px;
  height: 17px;
  accent-color: #175849;
}
.rs-kind-label {
  font-size: 14px;
  font-weight: 700;
  color: #163e32;
}
.rs-kind small {
  grid-column: 2;
  font-size: 11.5px;
  color: #6b7f76;
  line-height: 1.5;
}
.rs-kind.active {
  border-color: #175849;
  box-shadow: 0 0 0 2px rgb(23 88 73 / 18%);
  background: #eef5ee;
}
.rs-form-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.rs-preview {
  font-size: 12.5px;
  color: #175849;
  font-weight: 600;
}
.rs-result-list {
  margin-top: 12px;
  display: grid;
  gap: 8px;
}
.rs-result {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  border: 1px solid #e2e9e4;
  border-radius: 10px;
  padding: 10px 12px;
  background: #fff;
}
.rs-result-body {
  min-width: 0;
  display: grid;
  gap: 2px;
}
.rs-result-body strong {
  font-size: 13.5px;
}
.rs-result-body small {
  color: #50665e;
  font-size: 12px;
  line-height: 1.6;
}
.rs-badge {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 700;
  background: #e6ede7;
  color: #344e40;
}
.rs-badge.ok {
  background: #dce9cc;
  color: #163e32;
}
.rs-badge.zero {
  background: #e3eefc;
  color: #1d4e89;
}
.rs-badge.dl {
  background: #fdf0d9;
  color: #8a5a12;
}
.rs-badge.danger {
  background: #fdecea;
  color: #b42318;
}
.rs-empty {
  margin: 6px 0;
  color: #7a8c83;
  font-size: 13px;
}
.rs-missing-list {
  display: grid;
  gap: 10px;
}
.rs-missing {
  border: 1px solid #e7c9c4;
  background: #fff8f7;
  border-radius: 12px;
  padding: 12px;
  display: grid;
  gap: 10px;
}
.rs-missing-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
}
.rs-missing-head small {
  display: block;
  margin-top: 3px;
  color: #6b5550;
  font-size: 12px;
  line-height: 1.6;
}
.rs-missing-form {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 10px;
  align-items: end;
}
.rs-missing-form .btn {
  min-height: 42px;
}
.rs-notice-list {
  display: grid;
  gap: 12px;
}
.rs-notice {
  border: 1px solid #d8e2db;
  border-radius: 12px;
  padding: 14px;
  background: #fcfdfc;
}
.rs-notice[data-status='已完成'] {
  border-color: #b9d3b0;
  background: #f7fbf5;
}
.rs-notice[data-status='已撤销'] {
  opacity: 0.75;
}
.rs-notice-head {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  align-items: flex-start;
}
.rs-notice-head small {
  display: block;
  margin-top: 3px;
  color: #50665e;
  font-size: 12px;
}
.rs-status {
  border-radius: 999px;
  padding: 3px 12px;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.rs-status.is-wait {
  background: #eef2f7;
  color: #475569;
}
.rs-status.is-active {
  background: #dce9cc;
  color: #163e32;
}
.rs-status.is-done {
  background: #175849;
  color: #fff;
}
.rs-status.is-cancel {
  background: #fdecea;
  color: #b42318;
}
.rs-reason {
  margin: 10px 0 6px;
  padding: 10px 12px;
  background: #f6f9f5;
  border-left: 3px solid #ab6e29;
  border-radius: 0 8px 8px 0;
  font-size: 12.5px;
  line-height: 1.75;
  color: #4a3f2a;
  white-space: pre-wrap;
}
.rs-meta-line {
  margin: 4px 0;
  font-size: 12px;
  color: #6b7f76;
  line-height: 1.7;
}
.rs-panel {
  margin-top: 10px;
  padding: 12px;
  border: 1px solid #e2e9e4;
  border-radius: 10px;
  background: #fff;
  display: grid;
  gap: 10px;
}
.rs-panel h5,
.rs-evidence h5,
.rs-late-add h6,
.rs-resample-form h6 {
  margin: 0;
  font-size: 14px;
  color: #163e32;
}
.rs-reason-box {
  margin: 0;
  font-size: 12.5px;
  color: #4a3f2a;
  background: #fdf6ea;
  border: 1px solid #ecd9b8;
  border-radius: 8px;
  padding: 8px 10px;
  line-height: 1.7;
}
.rs-inline-form {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.rs-inline-form input {
  flex: 1;
  min-width: 180px;
  font: inherit;
  border: 1px solid #9eafa4;
  border-radius: 8px;
  padding: 9px 10px;
}
.rs-evidence {
  display: grid;
  gap: 10px;
}
.rs-late-add {
  border: 1px dashed #c9b98f;
  background: #fdfaf2;
  border-radius: 10px;
  padding: 12px;
  display: grid;
  gap: 10px;
}
.rs-report-picks {
  display: grid;
  gap: 8px;
}
.rs-report-pick {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  border: 1px solid #e2e9e4;
  border-radius: 8px;
  padding: 9px 10px;
  font-size: 12.5px;
  line-height: 1.7;
  cursor: pointer;
  background: #fff;
}
.rs-report-pick.invalid {
  border-color: #e7c9c4;
  background: #fff8f7;
}
.rs-report-pick input {
  margin-top: 3px;
  accent-color: #175849;
}
.rs-invalid-reason {
  color: #b42318;
  margin: 2px 0 0;
}
.rs-checkline {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 13px;
  line-height: 1.6;
}
.rs-checkline input {
  margin-top: 3px;
  width: 17px;
  height: 17px;
  accent-color: #175849;
  flex: none;
}
.rs-decision {
  border: 1px solid #e2e9e4;
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  margin: 0;
}
.rs-decision legend {
  font-size: 13px;
  font-weight: 600;
  color: #344e40;
  padding: 0 6px;
}
.rs-decision label {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
}
.rs-decision input {
  accent-color: #175849;
  width: 16px;
  height: 16px;
}
.rs-check-record {
  border-radius: 8px;
  background: #eef5ee;
  border: 1px solid #b9d3b0;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.8;
  color: #163e32;
}
.rs-resample-form {
  border: 1px solid #d8e2db;
  border-radius: 10px;
  padding: 12px;
  display: grid;
  gap: 10px;
  background: #f6f9f5;
}
.rs-complete-row {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.rs-danger-text {
  color: #b42318;
}
.rs-trace-card {
  margin-top: 10px;
  border-top: 2px solid #708c70;
  padding-top: 10px;
  display: grid;
  gap: 6px;
  font-size: 13px;
  line-height: 1.8;
}
.rs-audit-details summary {
  cursor: pointer;
  font-weight: 600;
  color: #175849;
  font-size: 13px;
}
.rs-audit-list {
  margin: 8px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: #46584f;
}
.rs-audit-list time {
  font-family: 'IBM Plex Mono', monospace;
  color: #7a8c83;
  margin-right: 6px;
}
.rs-cancelled {
  color: #b42318;
  font-weight: 600;
}
.rs-filter-row {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
.rs-report-list {
  display: grid;
  gap: 8px;
}
.rs-report {
  display: flex;
  gap: 10px;
  align-items: center;
  border: 1px solid #e2e9e4;
  border-radius: 10px;
  padding: 10px 12px;
  background: #fff;
}
.rs-report[data-validity='无效'] {
  border-color: #e7c9c4;
  background: #fff8f7;
}
.rs-report-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
}
.rs-report-main small {
  color: #50665e;
  font-size: 12px;
  line-height: 1.6;
}
.rs-trace-select {
  max-width: 520px;
  margin-bottom: 12px;
}
.rs-trace-detail {
  display: grid;
  gap: 12px;
}
.rs-trace-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 8px;
}
.rs-trace-grid div {
  background: #f6f9f5;
  border: 1px solid #e2e9e4;
  border-radius: 8px;
  padding: 8px 10px;
  display: grid;
  gap: 2px;
}
.rs-trace-grid span {
  font-size: 11.5px;
  color: #6b7f76;
}
.rs-trace-block {
  border: 1px solid #e2e9e4;
  border-radius: 10px;
  padding: 10px 12px;
}
.rs-trace-block h5 {
  margin: 0 0 6px;
  font-size: 13.5px;
  color: #163e32;
}
.rs-trace-block ul {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 12.5px;
  line-height: 1.7;
}
.rs-confirmed-line {
  margin: 8px 0 0;
  padding: 8px 10px;
  background: #eef5ee;
  border-radius: 8px;
  font-size: 13px;
  color: #163e32;
}
.rs-review-modal {
  width: min(640px, 100%);
}
.rs-review-dl {
  display: grid;
  grid-template-columns: 96px 1fr;
  gap: 6px 12px;
  margin: 12px 0;
  font-size: 13px;
}
.rs-review-dl dt {
  color: #6b7f76;
}
.rs-review-dl dd {
  margin: 0;
  min-width: 0;
  line-height: 1.7;
}
.rs-review-history {
  background: #f6f9f5;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
}
.rs-review-history h5 {
  margin: 0 0 6px;
  font-size: 13px;
}
.rs-review-history ul {
  margin: 0;
  padding-left: 18px;
  font-size: 12.5px;
  display: grid;
  gap: 4px;
}
@media (max-width: 720px) {
  .rs-card {
    padding: 14px;
    border-radius: 12px;
  }
  .rs-missing-form {
    grid-template-columns: 1fr;
  }
  .rs-header-actions .btn {
    flex: 1;
  }
  .rs-review-dl {
    grid-template-columns: 80px 1fr;
  }
  .rs-report {
    flex-wrap: wrap;
  }
  .rs-report .btn {
    width: 100%;
  }
}
</style>
