import { canonical, clone, detentionCents, displayTime, integer, requireValue, scenarioBinding, text, time } from './values.js';
import { isCooperation, planningBinding } from './cooperation.js';

export function containerWaveInfo(s, container, clock = s.businessClock) {
  const orderTimes = container.orderIds.map(id => {
    const o = s.orders.find(row => row.id === id);
    return { id, readyAt: o.readyAt, readyMs: time(o.readyAt) };
  });
  const latest = orderTimes.reduce((best, cur) => cur.readyMs > best.readyMs ? cur : best, orderTimes[0]);
  const readyNow = time(clock) >= latest.readyMs;
  const readyLabel = displayTime(latest.readyAt, 'Asia/Shanghai');
  const cutoffLabel = container.cutoffAt ? displayTime(container.cutoffAt, 'Asia/Shanghai') : '';
  return {
    containerId: container.id,
    serviceId: container.serviceId,
    cargoReadyAt: latest.readyAt,
    cutoffAt: container.cutoffAt || null,
    departureAt: container.departureAt || null,
    readyNow,
    releaseMode: readyNow ? 'immediate_release' : 'scheduled_precheck',
    waveLabel: readyNow
      ? `当期已备齐 · 按 ${container.serviceId}（${cutoffLabel} 截港）核验待放`
      : `未备齐（最晚 ${readyLabel}）· 计划预核，待备齐后按 ${container.serviceId}（${cutoffLabel} 截港）核放`
  };
}

export function transportBinding(s) {
  return canonical({ orders: s.orders, containers: s.containers, layouts: s.layouts, services: s.services,
    historical: s.historical, inlandTemplate: s.inlandTemplate, originOperationHours: s.originOperationHours,
    returnTerms: s.materials.returnTerms, receiptPolicy: s.materials.receiptPolicy, exceptionPolicy: s.materials.exceptionPolicy });
}

export function material(kind, reference, title, fields, orderIds = [], containerIds = [], evidenceId = '') {
  return { kind, reference, title, fields: clone(fields), orderIds: clone(orderIds), containerIds: clone(containerIds),
    evidenceId, source: 'simulated', issuer: kind === 'late_agreement' ? '委托客户' : kind === 'order' ? '托运方' : '承运人及港口代理' };
}

export function returnTerms(s, c) {
  const declaration = s.materials.returnTerms?.find(t => t.serviceId === c.serviceId);
  if (!declaration || declaration.dailyFees[c.type] === undefined) return null;
  const service = s.services.find(v => v.id === c.serviceId);
  const dailyFeeCents = c.dailyFeeCents ?? declaration.dailyFees[c.type];
  const freeUntilAt = c.freeUntilAt || new Date(time(service.releaseAt) + declaration.freeHours * 3600000).toISOString();
  if (dailyFeeCents === 0 && !declaration.zeroFeeBasis) return null;
  return { serviceId: c.serviceId, containerType: c.type, freeUntilAt, dailyFeeCents,
    billingUnit: '24h', startsAt: c.releaseAt, evidenceId: c.inlandId ? 'M08/M10' : declaration.evidenceId,
    zeroFeeBasis: declaration.zeroFeeBasis || null, source: 'simulated' };
}

// Simulation receipts are issued from declared inputs before students verify them.
export function createPacket(state, { includeDelivery = false } = {}) {
  const s = state.scenario, plan = state.currentPlan, v = plan.version;
  const records = [];
  const bookingEvidence = `${s.id === 'enhanced' ? 'E-' : ''}${s.replan ? 'M09' : 'M06'}`;
  records.push(material('booking', `YL-BOOK-${v}`, '承运订舱确认回执', {
    assignment: plan.containers.map(c => ({ containerId: c.id, orderIds: c.orderIds, type: c.type, serviceId: c.serviceId, inlandId: c.inlandId || null }))
  }, s.orders.map(o => o.id), plan.containers.map(c => c.id), bookingEvidence));
  for (const o of s.orders) {
    const c = plan.containers.find(b => b.orderIds.includes(o.id));
    records.push(material('order', `YL-ORDER-${v}-${o.id}`, `${o.id} 运输委托与装箱清单`, {
      orderId: o.id, customerId: o.customerId, goods: o.goods, count: o.count, netG: o.netG, grossG: o.grossG,
      packaging: o.packaging, origin: o.origin, destination: o.destination, deadlineAt: o.deadlineAt,
      allowMix: o.allowMix, containerId: c.id, serviceId: c.serviceId
    }, [o.id], [c.id], s.id === 'enhanced' ? 'E-M01/E-M02' : 'M01/M02'));
  }
  for (const c of plan.containers) {
    const box = s.containers.find(b => b.id === c.type);
    const count = c.orderIds.reduce((n, id) => n + s.orders.find(o => o.id === id).count, 0);
    if (s.materials.settlementPolicy) records.push(material('quote', `YL-RFQ-${v}-${c.id}`, `${c.id} 全程采购报价明细`, {
      containerId: c.id, serviceId: c.serviceId, containerType: c.type, lines: c.breakdown,
      totalCents: c.transportCostCents ?? c.costCents, condition: '总报价已包含下列各项；费用识别码按本柜适用'
    }, c.orderIds, [c.id], s.materials.settlementPolicy.evidenceId));
    records.push(material('shipping', `YL-SI-${v}-${c.id}`, `${c.id} 提单指示（SI）`, {
      containerId: c.id, orderIds: c.orderIds, type: c.type, serviceId: c.serviceId,
      cutoffAt: c.cutoffAt, departureAt: c.departureAt, destination: s.orders.find(o => o.id === c.orderIds[0]).destination,
      count, grossG: c.grossG, vgmG: c.grossG + box.tareG, loadingStatus: c.loading.status
    }, c.orderIds, [c.id], s.id === 'enhanced' ? 'E-M03/E-M06' : 'M03/M06'));
    const carried = state.execution.snapshot?.materials.find(r => r.kind === 'tally' && r.containerIds.includes(c.id));
    const wave = containerWaveInfo(s, c, state.clock);
    const tallyTitle = isCooperation(state)
      ? (wave.readyNow ? `${c.id} 理货与 VGM 计量回执（当期已备齐）` : `${c.id} 计划预核理货与 VGM 核算单（待分船期实放）`)
      : `${c.id} 理货与 VGM 计量回执`;
    const tallyScope = c.loading.status === 'pending'
      ? 'CY TO CY 货主自装自封，待现场几何装载复核'
      : isCooperation(state)
        ? (wave.readyNow
          ? `本柜货件已于 ${displayTime(wave.cargoReadyAt, 'Asia/Shanghai')} 备齐，单层托盘配载与 SOLAS VI/2 VGM 核验通过，按 ${c.serviceId}（${displayTime(c.cutoffAt, 'Asia/Shanghai')} 截港）核验待放（派运授权后实放）`
          : `本柜货件最晚 ${displayTime(wave.cargoReadyAt, 'Asia/Shanghai')} 备齐，当前为全批门禁计划预核；实物装柜、铅封与 VGM 复磅须在备齐后、${displayTime(c.cutoffAt, 'Asia/Shanghai')} 截港前按 ${c.serviceId} 船期执行`)
        : '单层托盘配载与 SOLAS VI/2 VGM 核验通过';
    records.push(carried ? { ...clone(carried), carriedFrom: carried.planVersion } : material('tally', `YL-TALLY-${v}-${c.id}`, tallyTitle, {
      containerId: c.id, count, grossG: c.grossG, vgmG: c.grossG + box.tareG, seal: `YL-SEAL-${c.id}`,
      physicalScope: tallyScope,
      ...(isCooperation(state) ? { cargoReadyAt: wave.cargoReadyAt, cutoffAt: c.cutoffAt, releaseMode: wave.releaseMode, verificationStage: wave.readyNow ? 'ready' : 'precheck' } : {})
    }, c.orderIds, [c.id], s.id === 'enhanced' ? 'E-M07' : 'M07'));
    const terms = returnTerms(s, c);
    if (terms) records.push(material('return_terms', `YL-TERMS-${v}-${c.id}`, `${c.id} 超期箱使费（Detention）条款`, terms, c.orderIds, [c.id], terms.evidenceId));
    const policy = s.materials.receiptPolicy;
    if (!policy) continue;
    const podRows = c.orderIds.map(id => {
      const o = s.orders.find(row => row.id === id);
      const original = s.materials.pod.find(r => r.orderId === id && r.serviceId === c.serviceId && r.count === o.count);
      const deliveredAt = original?.deliveredAt || new Date(time(c.deliveryAt) + policy.deliveryDelayHours * 3600000).toISOString();
      const row = { orderId: id, containerId: c.id, count: o.count, deliveredAt };
      records.push(material('pod', original?.reference || `YL-POD-${v}-${id}`, `${id} 莫焦干港签收凭证（POD）`, { orders: [row] }, [id], [c.id], policy.evidenceId));
      return row;
    });
    if (terms) {
      const original = s.materials.returns.find(r => r.serviceId === c.serviceId && r.containerType === c.type && canonical([...r.orderIds].sort()) === canonical([...c.orderIds].sort()));
      const lastPod = Math.max(...podRows.map(p => time(p.deliveredAt)));
      let returnAt = c.expectedReturnAt || original?.returnAt || new Date(lastPod + policy.returnDelayHours * 3600000).toISOString();
      const settlement = s.materials.settlementPolicy;
      const settlementTarget = settlement && plan.containers.find(b => b.serviceId === settlement.serviceId && b.type === settlement.containerType);
      if (settlementTarget?.id === c.id) {
        returnAt = new Date(Math.max(time(returnAt), time(terms.freeUntilAt) + settlement.lateReturnHours * 3600000)).toISOString();
      }
      records.push(material('return', original?.reference || `YL-RET-${v}-${c.id}`, `${c.id} 集装箱返空回执`, {
        containerId: c.id, returnAt, ...terms, termsReference: `YL-TERMS-${v}-${c.id}`
      }, c.orderIds, [c.id], policy.evidenceId));
    }
  }
  if (s.materials.exceptionPolicy) for (const o of s.orders) {
    records.push(material('late_agreement', `${s.materials.exceptionPolicy.evidenceId}-${v}-${o.id}`, `${o.id} 客户异常交付确认函`, {
      orderId: o.id, customerId: o.customerId, deadlineAt: o.deadlineAt,
      maximumDelayHours: s.materials.exceptionPolicy.maximumDelayHours,
      compensationCents: s.materials.exceptionPolicy.compensationCents, feePayer: s.materials.exceptionPolicy.feePayer,
      condition: '仅适用于本单不超过约定小时的迟到；须核实际 POD 后由跨境商务主管确认，不改变按期率'
    }, [o.id], [], s.materials.exceptionPolicy.evidenceId));
  }
  for (const r of records) { r.planVersion = v; r.issuedAt = state.clock; }
  const dates = records.flatMap(r => r.kind === 'pod' ? r.fields.orders.map(o => time(o.deliveredAt)) : r.kind === 'return' ? [time(r.fields.returnAt)] : []);
  const released = isCooperation(state) && !includeDelivery ? records.filter(r => !['pod', 'return', 'late_agreement'].includes(r.kind)) : records;
  return { planVersion: v, binding: scenarioBinding(s), records: released, source: 'simulated',
    closeAt: new Date(Math.max(time(s.materials.batchCloseAt), ...dates) + 2 * 3600000).toISOString() };
}

export function currentMaterials(state, kind, { orderId, containerId } = {}) {
  if (!state.packet || state.packet.planVersion !== state.currentPlan?.version || state.packet.binding !== state.currentPlan.scenarioBinding) return [];
  return state.packet.records.filter(r => (!kind || r.kind === kind) && !r.withdrawn && visibleCooperationMaterial(state, r) &&
    (!orderId || r.orderIds.includes(orderId)) && (!containerId || r.containerIds.includes(containerId)) &&
    (r.kind !== 'payment' || (state.finance.actualApproval?.basisBinding === r.basisBinding &&
      state.finance.payableReview?.basisBinding === r.basisBinding && state.finance.actualApproval?.invoiceReference === state.finance.invoice?.reference)));
}

export function issueDeliveryMaterials(state) {
  if (!isCooperation(state)) return;
  const complete = createPacket(state, { includeDelivery: true });
  for (const record of complete.records.filter(r => ['pod', 'return', 'late_agreement'].includes(r.kind))) {
    if (!state.packet.records.some(r => r.kind === record.kind && r.reference === record.reference && !r.withdrawn)) state.packet.records.push(record);
  }
}

function visibleCooperationMaterial(state, record) {
  if (!isCooperation(state)) return true;
  if (['pod', 'return', 'late_agreement'].includes(record.kind)) return state.execution.dispatches.some(d => d.planVersion === state.currentPlan.version) && time(state.clock) >= time(state.packet.closeAt);
  if (['booking', 'tally', 'change_operation'].includes(record.kind)) return !state.planStale && state.approvals.some(a => a.status === 'valid' && a.planVersion === state.currentPlan.version && a.revision === state.revision && a.costCents === state.currentPlan.costCents);
  if (record.kind === 'sample_correction') return !state.planStale && state.documents.review?.status === 'valid' && state.documents.review.planVersion === state.currentPlan.version && record.documentVersion === `D${state.documents.version}`;
  return true;
}

export function issueOperationMaterial(state) {
  if (!isCooperation(state)) return;
  const c = state.cooperation, version = state.currentPlan.version;
  requireValue(c.operations?.feasible && state.currentPlan.cooperationBinding === planningBinding(state), '作业回执须对应当前候选排程');
  const reference = `YL-OP-${version}`;
  if (state.packet.records.some(r => r.reference === reference)) return;
  const record = material('change_operation', reference, '换柜并行作业预核与班组费确认单', {
    method: c.operations.method, durationHours: c.operations.durationHours, chargeCents: c.operations.chargeCents,
    proposalReference: c.proposal.reference, assessmentReference: c.operations.reference,
    windows: c.operations.windows, procurementEvidence: state.scenario.cooperation.operationReference,
    executionScope: '急件波次 C01（已备齐）按 10-12 截港窗先执行并行调位；后续船期柜（C02/C03/C04）在各自备齐后按船期截港分波次落位，本单确认并行排程与外包班组费依据'
  }, state.scenario.orders.map(o => o.id), state.currentPlan.containers.map(g => g.id), state.scenario.cooperation.operationReference);
  Object.assign(record, { planVersion: version, issuedAt: state.clock });
  state.packet.records.push(record);
}

export function issueSampleCorrections(state) {
  if (!isCooperation(state)) return;
  for (const original of state.cooperation.originalSamples) {
    const container = state.currentPlan.containers.find(c => c.orderIds.includes(original.order));
    if (original.label_container === container.id) continue;
    const reference = `YL-LABEL-${state.currentPlan.version}-D${state.documents.version}-${original.order}`;
    if (state.packet.records.some(r => r.reference === reference)) continue;
    const record = material('sample_correction', reference, '更正箱唛标签与整托移柜单', {
      sampleId: original.id, orderId: original.order, originalContainer: original.label_container,
      correctedContainer: container.id, type: container.type, originalReference: original.reference,
      scope: '旧码系统留痕并加贴 VOID 作废覆盖防误扫；按当前复核清单整托移动并复贴新码，不改变原委托数量。'
    }, [original.order], [container.id], state.scenario.cooperation.clauseReference);
    Object.assign(record, { planVersion: state.currentPlan.version, documentVersion: `D${state.documents.version}`, issuedAt: state.clock });
    state.packet.records.push(record);
  }
}

export function evidenceRecord(state, kind, reference, scope = {}) {
  const r = currentMaterials(state, kind, scope).find(r => r.reference === reference);
  requireValue(r, '凭证编号、覆盖对象或适用方案不一致；须核对已签发材料');
  return r;
}

export function receiptProblem(state, kind, input) {
  const scope = kind === 'pod' ? { orderId: input.orderId, containerId: input.containerId } : { containerId: input.containerId };
  if (kind === 'return' && currentMaterials(state, 'return_terms', scope).length === 0) return '缺少当前服务与柜的箱费条款';
  const record = currentMaterials(state, kind, scope).find(r => r.reference === input.reference);
  if (!record) return '凭证未覆盖当前对象或不适用于当前版本';
  if (kind === 'pod') {
    const row = record.fields.orders.find(p => p.orderId === input.orderId);
    if (!row || row.containerId !== input.containerId || row.count !== input.count || Date.parse(row.deliveredAt) !== Date.parse(input.deliveredAt)) return 'POD件数、柜号或签收时间与签发凭证不一致';
    return null;
  }
  const terms = currentMaterials(state, 'return_terms', { containerId: input.containerId }).find(t => t.reference === record.fields.termsReference);
  if (!terms) return '缺少当前服务与柜的箱费条款';
  if (Date.parse(record.fields.returnAt) !== Date.parse(input.returnAt)) return '返空时间与签发回执不一致';
  if (Date.parse(terms.fields.freeUntilAt) !== Date.parse(input.freeUntilAt) || terms.fields.dailyFeeCents !== input.dailyFeeCents) return '返空免费期或费率与承运依据不一致';
  if (input.dailyFeeCents === 0 && !terms.fields.zeroFeeBasis) return '零费率缺少明确零收费依据';
  if (input.boxFeeCents !== undefined && input.boxFeeCents !== detentionCents(input.returnAt, input.freeUntilAt, input.dailyFeeCents)) return '实际箱费与回执计费条件不一致';
  const container = state.currentPlan?.containers.find(c => c.id === input.containerId);
  if (!container || !container.orderIds.every(id => {
    const pod = state.execution.pods[id];
    return pod?.orderId === id && pod.containerId === container.id && receiptValid(state, 'pod', pod);
  })) return '该柜订单尚未全部签收或当前POD尚未核验';
  const lastPod = Math.max(...container.orderIds.map(id => time(state.execution.pods[id].deliveredAt)));
  if (time(input.returnAt) < lastPod) return '返空早于当前有效签收，须重新核验本柜返空凭证';
  return null;
}

export function receiptValid(state, kind, record) {
  return !!record && !state.planStale && record.planVersion === state.currentPlan?.version && !receiptProblem(state, kind, record);
}

export function lateAcceptanceValid(state, orderId) {
  const a = state.execution.lateAcceptances?.[orderId], pod = state.execution.pods[orderId];
  if (!a || !pod || a.planVersion !== state.currentPlan?.version || a.podBinding !== canonical(pod)) return false;
  const letter = currentMaterials(state, 'late_agreement', { orderId }).find(r => r.reference === a.reference);
  const order = state.scenario.orders.find(o => o.id === orderId);
  if (!letter || !order || a.compensationCents !== letter.fields.compensationCents) return false;
  const lateHours = (Date.parse(pod.deliveredAt) - Date.parse(order.deadlineAt)) / 3600000;
  return lateHours > 0 && lateHours <= letter.fields.maximumDelayHours && receiptValid(state, 'pod', pod);
}

export function reviseReceipt(state, input) {
  requireValue(['pod', 'return'].includes(input.kind), '仅可修订模拟POD或返空回执');
  const old = evidenceRecord(state, input.kind, input.originalReference);
  text(input.reference, '新签发凭证编号');
  requireValue(!state.packet.records.some(r => r.reference === input.reference), '新凭证编号重复');
  const next = { ...clone(old), reference: input.reference, supersedes: old.reference, issuedAt: state.clock };
  if (input.kind === 'pod') {
    const row = next.fields.orders.find(r => r.orderId === input.orderId);
    requireValue(row, '修订POD不覆盖该订单');
    time(input.at, '修订签收时间'); row.deliveredAt = input.at;
  } else { time(input.at, '修订返空时间'); next.fields.returnAt = input.at; }
  old.withdrawn = true;
  state.packet.records.push(next);
  state.packet.closeAt = new Date(Math.max(time(state.packet.closeAt), time(input.at) + 2 * 3600000)).toISOString();
  return next;
}

export function validateMaterialDeclarations(s) {
  requireValue(new Set((s.materials.returnTerms || []).map(t => t.serviceId)).size === (s.materials.returnTerms || []).length, '箱费条款的服务重复');
  for (const t of s.materials.returnTerms || []) {
    requireValue(s.services.some(v => v.id === t.serviceId), '箱费条款服务不存在');
    integer(t.freeHours, '箱费免费小时'); text(t.evidenceId, '箱费依据');
    requireValue(t.source === 'simulated', '新增箱费条款必须标为模拟');
    for (const c of s.containers) {
      if (t.dailyFees[c.id] === undefined) continue;
      integer(t.dailyFees[c.id], '箱费日费率');
      if (t.dailyFees[c.id] === 0) text(t.zeroFeeBasis, '零收费依据');
    }
  }
  for (const t of [s.materials.receiptPolicy, s.materials.exceptionPolicy].filter(Boolean)) {
    text(t.evidenceId, '模拟材料政策编号'); requireValue(t.source === 'simulated', '模拟材料来源未明确');
  }
  if (s.materials.receiptPolicy) {
    integer(s.materials.receiptPolicy.deliveryDelayHours, '模拟签收延后小时');
    integer(s.materials.receiptPolicy.returnDelayHours, '模拟返空延后小时');
  }
  if (s.materials.exceptionPolicy) {
    integer(s.materials.exceptionPolicy.maximumDelayHours, '客户可接受迟到小时', 1);
    integer(s.materials.exceptionPolicy.compensationCents, '客户约定赔付');
    text(s.materials.exceptionPolicy.feePayer, '赔付承担方');
  }
  const settlement = s.materials.settlementPolicy;
  if (settlement) {
    requireValue(settlement.source === 'simulated', '新增结算异常必须标为模拟');
    text(settlement.evidenceId, '结算异常依据');
    integer(settlement.lateReturnHours, '模拟返空超免费期小时', 1);
    text(settlement.duplicateChargeCode, '报价含项收费识别码');
    const service = s.services.find(v => v.id === settlement.serviceId);
    requireValue(service && s.containers.some(c => c.id === settlement.containerType), '结算异常的服务或箱型不存在');
    const rows = service.breakdown?.[settlement.containerType] || [];
    requireValue(rows.some(r => r.code === settlement.duplicateChargeCode && Number.isSafeInteger(r.cents) && r.cents > 0), '结算异常缺少报价已含的非零收费项');
    requireValue(new Set(rows.map(r => r.code)).size === rows.length, '结算报价的收费识别码重复');
    requireValue(rows.every(r => Number.isSafeInteger(r.cents) && r.cents >= 0), '结算报价明细金额无效');
  }
}
