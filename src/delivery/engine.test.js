import { describe, it, expect } from 'vitest';
import {
  formatCycle,
  getNextCycle,
  isFullOffDay,
  getWorkingDaysInCycle,
  schedulePublishDates,
  backScheduleStages,
  makeDeliverableId,
  buildCycleDeliverables,
  buildExtraUnitDeliverables,
  buildRangeCycleDeliverables,
  computeBillingWindow,
  computeContractSummary,
  computeMonthlyServiceReport,
  advanceStageState,
  rewindToStage,
  computeRisk,
  computePace,
  replanAfterDelay,
  computeTeamLoad,
  summarizeDelayReasons,
} from './engine';
import {
  DEFAULT_PIPELINE_TEMPLATES,
  collectAgencyServices,
  inferTemplateId,
  normalizeWorkUrl,
  resolveTemplateForService,
} from './templates';

describe('Delivery Engine', () => {
  it('formats and advances month cycles cleanly across year boundaries', () => {
    expect(formatCycle(new Date(2026, 11, 18))).toBe('2026-12');
    expect(getNextCycle('2026-12')).toBe('2027-01');
    expect(getNextCycle('2026-01')).toBe('2026-02');
  });

  it('respects Admin weekly off-days and custom full vs partial off-dates', () => {
    const offConfig = {
      weeklyOffDays: [5], // Friday off
      customOffDates: [
        { date: '2026-12-16', type: 'full', note: 'Victory Day' },
        { date: '2026-12-17', type: 'partial', hoursOff: 3, note: 'Half day' },
        { date: '2026-12-18', type: 'working', note: 'Special Friday open' },
      ],
    };
    // 2026-12-11 is Friday
    expect(isFullOffDay('2026-12-11', offConfig)).toBe(true);
    // Custom full off-day
    expect(isFullOffDay('2026-12-16', offConfig)).toBe(true);
    // Partial hours off is still a schedulable working day
    expect(isFullOffDay('2026-12-17', offConfig)).toBe(false);
    // Explicit working override on a Friday
    expect(isFullOffDay('2026-12-18', offConfig)).toBe(false);
  });

  it('spreads publish dates across working days without landing on full off-days', () => {
    const offConfig = { weeklyOffDays: [5], customOffDates: [] };
    const dates = schedulePublishDates('2026-12', 4, offConfig);
    expect(dates).toHaveLength(4);
    for (const d of dates) {
      expect(d.startsWith('2026-12-')).toBe(true);
      expect(isFullOffDay(d, offConfig)).toBe(false);
    }
    // Non-decreasing order
    for (let i = 1; i < dates.length; i++) {
      expect(dates[i] >= dates[i - 1]).toBe(true);
    }
  });

  it('back-schedules video stages in chronological order ending on publishDate', () => {
    const video = DEFAULT_PIPELINE_TEMPLATES.find((t) => t.id === 'video');
    const offConfig = { weeklyOffDays: [5], customOffDates: [] };
    const stages = backScheduleStages('2026-12-20', video.stages, offConfig, { shoot: 'cam-1', edit: 'ed-1' });
    expect(stages).toHaveLength(5);
    expect(stages[0].status).toBe('active');
    expect(stages[1].status).toBe('pending');
    expect(stages[1].ownerId).toBe('cam-1');
    expect(stages[2].ownerId).toBe('ed-1');
    expect(stages[4].dueDate).toBe('2026-12-20');
    for (let i = 1; i < stages.length; i++) {
      expect(stages[i].dueDate >= stages[i - 1].dueDate).toBe(true);
    }
  });

  it('generates deterministic IDs so repeated runs never create duplicates', () => {
    const id1 = makeDeliverableId('clientA', 'svc1', '2026-12', 2);
    const id2 = makeDeliverableId('clientA', 'svc1', '2026-12', 2);
    expect(id1).toBe(id2);

    const list = buildCycleDeliverables({
      client: { id: 'clientA', name: 'Selfie Salon' },
      service: { id: 'svc1', name: 'Reels Video', quantity: 2, cadence: 'monthly', isAddOn: true },
      cycle: '2026-12',
    });
    expect(list).toHaveLength(2);
    expect(list[0].templateId).toBe('video');
    expect(list[0].isAddOn).toBe(true);
    expect(list[0].id).toBe(makeDeliverableId('clientA', 'svc1', '2026-12', 1));
  });

  it('supports done, skip, submit_for_verify, request_changes, and verify_approve with workLink', () => {
    const [deliv] = buildCycleDeliverables({
      client: { id: 'c1', name: 'Salon' },
      service: { id: 's1', name: 'Graphic Post', quantity: 1 },
      cycle: '2026-12',
    });
    // Skip brief -> design becomes active
    const d1 = advanceStageState(deliv, 'brief', 'skip', { reason: 'Client sent brief' });
    expect(d1.stages[0].status).toBe('skipped');
    expect(d1.currentStage).toBe('design');
    expect(d1.stages[1].status).toBe('active');

    // Submit design for verify with Drive link
    const d2 = advanceStageState(d1, 'design', 'submit_for_verify', { workLink: 'https://drive.google.com/file/d/123' });
    expect(d2.stages[1].status).toBe('pending_verify');
    expect(d2.stages[1].workLink).toBe('https://drive.google.com/file/d/123');

    // Request changes sends it back to active
    const d3 = advanceStageState(d2, 'design', 'request_changes', { feedback: 'Fix font' });
    expect(d3.stages[1].status).toBe('active');

    // Approve advances to review
    const d4 = advanceStageState(d3, 'design', 'verify_approve', { byUid: 'admin1' });
    expect(d4.stages[1].status).toBe('done');
    expect(d4.currentStage).toBe('review');

    // Skip review, complete publish -> published with carried link
    const d5 = advanceStageState(d4, 'review', 'skip');
    const d6 = advanceStageState(d5, 'publish', 'done', { workLink: 'https://fb.com/post/99' });
    expect(d6.status).toBe('published');
    expect(d6.currentStage).toBe(null);
    expect(d6.publishedLink).toBe('https://fb.com/post/99');
  });

  it('computes risk and monthly pace accurately', () => {
    const list = buildCycleDeliverables({
      client: { id: 'c1', name: 'Salon' },
      service: { id: 's1', name: 'Graphics', quantity: 4 },
      cycle: '2026-12',
    });
    // Simulate Dec 25 with 0 published -> critical & late
    const lateDate = new Date(2026, 11, 25, 12, 0, 0);
    expect(computeRisk(list[0], lateDate)).toBe('late');
    const pace = computePace(list, '2026-12', lateDate);
    expect(pace.committed).toBe(4);
    expect(pace.published).toBe(0);
    expect(pace.status).toBe('critical');
  });

  it('replans downstream stages after a delay and detects month spillover', () => {
    const [deliv] = buildCycleDeliverables({
      client: { id: 'c1', name: 'Salon' },
      service: { id: 's1', name: 'Video', quantity: 1 },
      cycle: '2026-12',
    });
    const res = replanAfterDelay(deliv, 'shoot', 12);
    expect(res.newPublishDate > deliv.publishDate).toBe(true);
    expect(res.pushesPastMonth).toBe(true);
  });

  it('infers pipeline templates and normalizes work links', () => {
    expect(inferTemplateId('Instagram Reels Shoot')).toBe('video');
    expect(inferTemplateId('Facebook Poster Design')).toBe('graphic');
    expect(inferTemplateId('Meta Ads Boost')).toBe('ads');
    expect(normalizeWorkUrl('drive.google.com/file/d/abc')).toBe('https://drive.google.com/file/d/abc');
  });

  it('returns non-empty working days even when all weekdays are marked off', () => {
    const days = getWorkingDaysInCycle('2026-12', { weeklyOffDays: [0, 1, 2, 3, 4, 5, 6], customOffDates: [] });
    expect(days.length).toBe(31);
  });

  it('computes per-user team load, overload flags, and busy blocks', () => {
    const [d1, d2, d3] = buildCycleDeliverables({
      client: { id: 'c1', name: 'Salon' },
      service: { id: 's1', name: 'Video', quantity: 3, stageOwners: { script: 'u1' } },
      cycle: '2026-12',
    });
    const users = [
      { id: 'u1', name: 'Cameraman' },
      { id: 'u2', name: 'Editor' },
    ];
    const busyBlocks = [
      { id: 'b1', userId: 'u1', startDate: '2026-12-18', endDate: '2026-12-20', reason: 'Outdoor shoot' },
    ];
    const load = computeTeamLoad([d1, d2, d3], users, busyBlocks, new Date(2026, 11, 18, 12, 0));
    const cam = load.find((l) => l.user.id === 'u1');
    const ed = load.find((l) => l.user.id === 'u2');
    expect(cam.activeCount).toBe(3);
    expect(cam.isBusyToday).toBe(true);
    expect(cam.loadStatus).toBe('overloaded');
    expect(ed.activeCount).toBe(0);
    expect(ed.loadStatus).toBe('available');
  });

  it('summarizes delay reasons and percentages accurately', () => {
    const summary = summarizeDelayReasons([
      { delayLog: [{ category: 'Team member busy', shiftDays: 2 }, { category: 'Editing taking longer', shiftDays: 1 }] },
      { delayLog: [{ category: 'Team member busy', shiftDays: 3 }] },
    ]);
    expect(summary.totalDelays).toBe(3);
    expect(summary.totalShiftDays).toBe(6);
    expect(summary.breakdown[0]).toEqual({ category: 'Team member busy', count: 2, percent: 67 });
  });

  it('rewinds a published deliverable back to any stage or stage 1 cleanly', () => {
    const [deliv] = buildCycleDeliverables({
      client: { id: 'c1', name: 'Salon' },
      service: { id: 's1', name: 'Graphic Post', quantity: 1 },
      cycle: '2026-12',
    });
    // Complete all stages -> published
    let cur = deliv;
    for (const st of deliv.stages) {
      cur = advanceStageState(cur, st.key, 'done');
    }
    expect(cur.status).toBe('published');

    // Return to 'design' (stage index 1)
    const rewound = rewindToStage(cur, 'design', { reason: 'Client wants new color', byName: 'Admin' });
    expect(rewound.status).toBe('in_production');
    expect(rewound.currentStage).toBe('design');
    expect(rewound.stages[0].status).toBe('done');
    expect(rewound.stages[1].status).toBe('active');
    expect(rewound.stages[2].status).toBe('pending');
    expect(rewound.stages[3].status).toBe('pending');
    expect(rewound.reopenLog).toHaveLength(1);
    expect(rewound.reopenLog[0].reason).toBe('Client wants new color');
  });

  it('maps multiple selected services to one common stage workflow with default owners', () => {
    const customWorkflows = [
      {
        id: 'wf_brand_visuals',
        name: 'Brand & Visual Pack',
        color: '#0066CC',
        services: ['Cover Photo', 'Website Banner', 'Menu Design', 'Pet Catalogue'],
        stages: [
          { key: 'copy', label: 'Copy & Size Check', durationDays: 1, defaultOwnerId: 'u_sara' },
          { key: 'art', label: 'Visual Design', durationDays: 2, defaultOwnerId: 'u_maidul', needsVerify: true },
          { key: 'upload', label: 'Upload & Live Check', durationDays: 1, defaultOwnerId: 'u_ns' },
        ],
      },
    ];

    for (const svcName of ['Cover Photo', 'website banner', 'Menu Design', 'Pet Catalogue']) {
      const wf = resolveTemplateForService({ serviceName: svcName, customWorkflows });
      expect(wf.id).toBe('wf_brand_visuals');
      expect(wf.stages).toHaveLength(3);
    }

    const [deliv] = buildCycleDeliverables({
      client: { id: 'c_pet', name: 'Pet Lover BD' },
      service: { id: 'svc_cat', name: 'Pet Catalogue', quantity: 1, templateId: 'graphic' },
      cycle: '2026-12',
      offConfig: { weeklyOffDays: [], customOffDates: [], stageWorkflows: customWorkflows },
    });
    expect(deliv.templateId).toBe('wf_brand_visuals');
    expect(deliv.stages.map((s) => s.label)).toEqual([
      'Copy & Size Check',
      'Visual Design',
      'Upload & Live Check',
    ]);
    expect(deliv.stages.map((s) => s.ownerId)).toEqual(['u_sara', 'u_maidul', 'u_ns']);
  });

  it('collects and deduplicates all agency services across clients, packages, catalog, and workflows', () => {
    const catalog = collectAgencyServices({
      extraServices: ['3D Product Render'],
      clientServices: [{ name: 'Pet Catalogue' }, { name: 'Website Banner' }],
      packages: [{ services: [{ name: 'website banner' }, { name: 'Monthly SEO' }] }],
      workflows: DEFAULT_PIPELINE_TEMPLATES,
    });
    const names = catalog.map((c) => c.name);
    expect(names).toContain('3D Product Render');
    expect(names).toContain('Pet Catalogue');
    expect(names).toContain('Monthly SEO');
    // Case-insensitive deduplication preserves first-seen casing ('Website Banner')
    expect(names.filter((n) => n.toLowerCase() === 'website banner')).toHaveLength(1);
  });

  it('generates sequential monthly deliverables with flexible empty stage dates when flexibleDates is true', () => {
    const items = buildCycleDeliverables({
      client: { id: 'c1', name: 'Royal Shining' },
      service: { id: 's1', name: 'Graphics', quantity: 7, cadence: 'monthly' },
      cycle: '2026-12',
      flexibleDates: true,
    });
    expect(items).toHaveLength(7);
    expect(items[0].title).toBe('Graphics (1/7)');
    expect(items[6].title).toBe('Graphics (7/7)');
    expect(items[0].publishDate).toBe('');
    expect(items[0].stages.every((s) => s.dueDate === '')).toBe(true);
  });

  it('computes mid-month billing windows accurately including month-end clamping', () => {
    const mid = computeBillingWindow('2026-12-14');
    expect(mid.startDate).toBe('2026-12-14');
    expect(mid.endDate).toBe('2027-01-13');
    expect(mid.cycleId).toBe('2026-12-14');

    const janEnd = computeBillingWindow('2026-01-31');
    expect(janEnd.startDate).toBe('2026-01-31');
    expect(janEnd.endDate).toBe('2026-02-27');
  });

  it('builds extra units directly under an existing package service without renaming it', () => {
    const svc = { id: 's_gfx', name: 'Graphics', quantity: 7, cadence: 'monthly' };
    const extras = buildExtraUnitDeliverables({
      client: { id: 'c1', name: 'Pet Lover BD' },
      service: svc,
      cycle: '2026-12',
      cycleId: '2026-12-14',
      extraCount: 2,
      startSeq: 8,
      note: 'Client requested 2 urgent Eid banners',
      now: 1700000000000,
    });
    expect(extras).toHaveLength(2);
    expect(extras[0].serviceId).toBe('s_gfx');
    expect(extras[0].serviceName).toBe('Graphics');
    expect(extras[0].isExtraUnit).toBe(true);
    expect(extras[0].seq).toBe(8);
    expect(extras[1].seq).toBe(9);
  });

  it('computes accurate monthly service reports separating package qty, extra qty, standalone extras, delivered and pending', () => {
    const services = [
      { id: 's_gfx', name: 'Graphics', quantity: 7, isAddOn: false },
      { id: 's_vid', name: 'Reels', quantity: 4, isAddOn: false },
      { id: 's_fest', name: 'Festival Banner', quantity: 1, isAddOn: true },
    ];
    const pkgDelivs = buildRangeCycleDeliverables({
      client: { id: 'c1', name: 'Pet Lover BD' },
      service: services[0],
      cycleId: '2026-12-14',
      cycleKey: '2026-12',
      startDate: '2026-12-14',
      endDate: '2027-01-13',
    });
    pkgDelivs.slice(0, 6).forEach((d) => { d.status = 'published'; });
    const extraGfx = buildExtraUnitDeliverables({
      client: { id: 'c1', name: 'Pet Lover BD' },
      service: services[0],
      cycle: '2026-12',
      cycleId: '2026-12-14',
      extraCount: 2,
      startSeq: 8,
      now: 1700000000000,
    });
    extraGfx[0].status = 'published';

    const report = computeMonthlyServiceReport({
      client: { id: 'c1', name: 'Pet Lover BD' },
      cycleMeta: { cycleId: '2026-12-14', label: 'Dec 14, 2026 – Jan 13, 2027' },
      services,
      deliverables: [...pkgDelivs, ...extraGfx],
    });

    const gfxRow = report.packageRows.find((r) => r.serviceId === 's_gfx');
    expect(gfxRow.packageQty).toBe(7);
    expect(gfxRow.extraQty).toBe(2);
    expect(gfxRow.totalQty).toBe(9);
    expect(gfxRow.deliveredQty).toBe(7);
    expect(gfxRow.pendingQty).toBe(2);

    expect(report.extraServiceRows).toHaveLength(1);
    expect(report.extraServiceRows[0].serviceName).toBe('Festival Banner');
    expect(report.summary.totalPackageCommitted).toBe(11);
    expect(report.summary.totalExtraUnits).toBe(2);
    expect(report.summary.totalStandaloneExtras).toBe(1);
    expect(report.summary.totalDelivered).toBe(7);
    expect(report.summary.totalPending).toBe(7);
  });

  it('computes contract summary remaining months cleanly', () => {
    const summary = computeContractSummary(
      { durationMonths: 6, startDate: '2026-10-14', renewalHistory: [{ addedMonths: 3 }] },
      [{ cycleId: '2026-10-14' }, { cycleId: '2026-11-14' }]
    );
    expect(summary.totalMonths).toBe(6);
    expect(summary.remainingMonths).toBeGreaterThanOrEqual(0);
    expect(summary.renewalCount).toBe(1);
    expect(summary.contractEndDate).toBe('2027-04-13');
  });
});
