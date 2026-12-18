import base from './enhanced.json' with { type: 'json' };

export default {
  ...base,
  name: '东非内陆批次 · 莫焦干港 8 票集拼履约',
  competition: { events: [base.competition.events[0]], authorizations: [] },
  cooperation: {
    id: 'cooperation-v1',
    source: 'simulated',
    intakeReference: 'YL-COM-01',
    reservationReference: 'YL-RES-01',
    clauseReference: 'YL-CLAUSE-01',
    operationReference: 'YL-OPS-01',
    forecastReference: 'YL-RETURN-PLAN-01',
    initialGroups: [
      { type: '20GP', serviceId: 'S2', orderIds: ['E01'] },
      { type: '40GP', serviceId: 'S3', orderIds: ['E02', 'E03', 'E04', 'E08'] },
      { type: '20GP', serviceId: 'S4', orderIds: ['E05', 'E06'] },
      { type: '20GP', serviceId: 'S4', orderIds: ['E07'] }
    ],
    movementClause: {
      wholePalletOnly: true,
      preparationBeforeFinalDocuments: true,
      conditions: '仅按预核分柜清单整托移动，不拆托；未取得正式单证和作业复核前，只能在隔离区准备，不能封柜派运。'
    },
    operationPolicy: {
      documentHours: 4,
      stagingHours: 5,
      releaseHours: 2,
      parallelChargeCents: 20000,
      parallelScope: '独立整托调位班组与隔离作业区；单证预核可与仓内准备并行，合流后复验并进港。',
      zeroSequentialBasis: '常规顺序作业无额外班组费。'
    },
    returnForecast: {
      serviceId: 'S3',
      containerType: '20GP',
      lateHours: 12,
      scope: 'S3 20GP 按返空排班预计超免费期 12 小时，预算暂按日费率预留，最终以实际返空回执结算。'
    }
  }
};
