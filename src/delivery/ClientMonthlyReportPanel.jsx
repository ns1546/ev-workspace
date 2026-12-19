import React, { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileBarChart2,
  History,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Zap,
} from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import MobileBottomSheet from '../components/MobileBottomSheet';
import { showSmartToast } from '../utils/themeManager';
import {
  computeBillingWindow,
  computeContractSummary,
  computeMonthlyServiceReport,
  formatCycle,
  formatCycleLabel,
  parseDateStr,
  toDateStr,
} from './engine';
import {
  addExtraUnitsToService,
  renewClientContract,
  saveMonthlyReportSnapshot,
  startClientServiceCycle,
} from './deliveryActions';

/**
 * ClientMonthlyReportPanel
 * Complete client-level Contract & Renewal tracker, Mid-Month Service Cycle starter,
 * inline +Extra Qty action on existing package services, and permanently saved Monthly Reports.
 */
export default function ClientMonthlyReportPanel({
  client,
  services = [],
  onClientUpdated,
}) {
  const { userData } = useAuth();
  const actorName = userData?.name || 'Admin';

  const [cycles, setCycles] = useState([]);
  const [allClientDelivs, setAllClientDelivs] = useState([]);
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [showRenewalHistory, setShowRenewalHistory] = useState(false);

  // Modals (finger-draggable bottom sheets)
  const [startMonthOpen, setStartMonthOpen] = useState(false);
  const [newStartDate, setNewStartDate] = useState(() => toDateStr(new Date()));
  const [newEndDate, setNewEndDate] = useState(() => computeBillingWindow(toDateStr(new Date())).endDate);
  const [flexibleDates, setFlexibleDates] = useState(false);
  const [startingCycle, setStartingCycle] = useState(false);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewMonths, setRenewMonths] = useState(3);
  const [renewNote, setRenewNote] = useState('');
  const [renewing, setRenewing] = useState(false);

  const [extraTargetService, setExtraTargetService] = useState(null);
  const [extraQty, setExtraQty] = useState(1);
  const [extraNote, setExtraNote] = useState('');
  const [addingExtra, setAddingExtra] = useState(false);

  const [savingSnapshot, setSavingSnapshot] = useState(false);

  // Subscribe to this client's saved cycles & deliverables
  useEffect(() => {
    if (!client?.id) return undefined;
    const unsubCycles = onSnapshot(
      collection(db, `clients/${client.id}/cycles`),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => String(b.startDate || b.cycleId || '').localeCompare(String(a.startDate || a.cycleId || '')));
        setCycles(list);
      },
      () => {}
    );
    const unsubDelivs = onSnapshot(
      query(collection(db, 'deliverables'), where('clientId', '==', client.id)),
      (snap) => {
        setAllClientDelivs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      () => {}
    );
    return () => {
      unsubCycles();
      unsubDelivs();
    };
  }, [client?.id]);

  // Combine saved custom cycles + any calendar cycles found in deliverables
  const availableCycles = useMemo(() => {
    const map = new Map();
    cycles.forEach((c) => {
      const id = c.cycleId || c.id;
      map.set(id, {
        cycleId: id,
        cycleKey: c.cycleKey || String(id).slice(0, 7),
        startDate: c.startDate || '',
        endDate: c.endDate || '',
        label: c.label || formatCycleLabel(c.cycleKey || id),
        monthNumber: c.monthNumber || null,
        isCustom: true,
      });
    });

    allClientDelivs.forEach((d) => {
      const cid = d.cycleId || d.cycle;
      if (!cid || map.has(cid)) return;
      map.set(cid, {
        cycleId: cid,
        cycleKey: d.cycle || String(cid).slice(0, 7),
        startDate: d.cycleStartDate || '',
        endDate: d.cycleEndDate || '',
        label: d.cycleStartDate && d.cycleEndDate
          ? computeBillingWindow(d.cycleStartDate, d.cycleEndDate).label
          : formatCycleLabel(d.cycle || cid),
        monthNumber: null,
        isCustom: Boolean(d.cycleStartDate),
      });
    });

    if (map.size === 0) {
      const curr = formatCycle(new Date());
      map.set(curr, {
        cycleId: curr,
        cycleKey: curr,
        startDate: '',
        endDate: '',
        label: formatCycleLabel(curr),
        monthNumber: 1,
        isCustom: false,
      });
    }

    return Array.from(map.values()).sort((a, b) =>
      String(b.startDate || b.cycleId).localeCompare(String(a.startDate || a.cycleId))
    );
  }, [cycles, allClientDelivs]);

  // Ensure a valid selected cycle
  const activeCycleMeta = useMemo(() => {
    if (selectedCycleId) {
      const found = availableCycles.find((c) => c.cycleId === selectedCycleId);
      if (found) return found;
    }
    return availableCycles[0];
  }, [availableCycles, selectedCycleId]);

  const cycleDeliverables = useMemo(() => {
    if (!activeCycleMeta) return [];
    return allClientDelivs.filter(
      (d) =>
        (d.cycleId && d.cycleId === activeCycleMeta.cycleId) ||
        (!d.cycleId && d.cycle === activeCycleMeta.cycleKey)
    );
  }, [allClientDelivs, activeCycleMeta]);

  const report = useMemo(
    () =>
      computeMonthlyServiceReport({
        client,
        cycleMeta: activeCycleMeta || {},
        services,
        deliverables: cycleDeliverables,
      }),
    [client, activeCycleMeta, services, cycleDeliverables]
  );

  const contract = useMemo(() => computeContractSummary(client, cycles), [client, cycles]);
  const renewals = Array.isArray(client?.renewalHistory) ? client.renewalHistory : [];

  const openStartNewMonth = () => {
    let suggestedStart = toDateStr(new Date());
    if (cycles.length > 0 && cycles[0].endDate) {
      const nextDay = parseDateStr(cycles[0].endDate);
      nextDay.setDate(nextDay.getDate() + 1);
      suggestedStart = toDateStr(nextDay);
    } else if (client?.startDate) {
      suggestedStart = client.startDate;
    }
    const win = computeBillingWindow(suggestedStart);
    setNewStartDate(win.startDate);
    setNewEndDate(win.endDate);
    setFlexibleDates(false);
    setStartMonthOpen(true);
  };

  const handleStartDateChange = (val) => {
    setNewStartDate(val);
    if (val) {
      setNewEndDate(computeBillingWindow(val).endDate);
    }
  };

  const handleCreateServiceMonth = async (e) => {
    e.preventDefault();
    if (!newStartDate) return;
    setStartingCycle(true);
    try {
      const { cycleMeta, createdCount } = await startClientServiceCycle({
        client,
        startDate: newStartDate,
        endDate: newEndDate,
        services,
        flexibleDates,
        createdBy: actorName,
      });
      if (cycleMeta?.cycleId) setSelectedCycleId(cycleMeta.cycleId);
      setStartMonthOpen(false);
      showSmartToast(`Started ${cycleMeta.label} (${createdCount} deliverables generated)`);
    } catch (err) {
      console.error(err);
      showSmartToast('Could not start service month');
    } finally {
      setStartingCycle(false);
    }
  };

  const handleRenewContract = async (e) => {
    e.preventDefault();
    setRenewing(true);
    try {
      const res = await renewClientContract({
        client,
        addMonths: renewMonths,
        note: renewNote,
        byName: actorName,
      });
      if (res && onClientUpdated) {
        onClientUpdated({
          ...client,
          durationMonths: res.durationMonths,
          renewalHistory: res.renewalHistory,
          status: 'Active',
        });
      }
      setRenewOpen(false);
      setRenewNote('');
      showSmartToast(`Contract renewed (+${renewMonths} month${renewMonths > 1 ? 's' : ''})`);
    } catch (err) {
      console.error(err);
      showSmartToast('Failed to renew contract');
    } finally {
      setRenewing(false);
    }
  };

  const handleAddExtraQty = async (e) => {
    e.preventDefault();
    if (!extraTargetService || !activeCycleMeta) return;
    setAddingExtra(true);
    try {
      const added = await addExtraUnitsToService({
        client,
        service: extraTargetService,
        cycleKey: activeCycleMeta.cycleKey,
        cycleId: activeCycleMeta.cycleId,
        startDate: activeCycleMeta.startDate,
        endDate: activeCycleMeta.endDate,
        extraCount: extraQty,
        note: extraNote,
        byName: actorName,
      });
      // Save updated monthly snapshot right away
      const nextReport = computeMonthlyServiceReport({
        client,
        cycleMeta: activeCycleMeta,
        services,
        deliverables: [...cycleDeliverables, ...added],
      });
      await saveMonthlyReportSnapshot(client.id, activeCycleMeta.cycleId, nextReport, actorName);
      setExtraTargetService(null);
      setExtraQty(1);
      setExtraNote('');
      showSmartToast(`Added +${added.length} extra ${extraTargetService.name}`);
    } catch (err) {
      console.error(err);
      showSmartToast('Could not add extra quantity');
    } finally {
      setAddingExtra(false);
    }
  };

  const handleSaveSnapshot = async () => {
    if (!client?.id || !activeCycleMeta?.cycleId) return;
    setSavingSnapshot(true);
    try {
      await saveMonthlyReportSnapshot(client.id, activeCycleMeta.cycleId, report, actorName);
      showSmartToast(`Saved monthly report for ${activeCycleMeta.label}`);
    } catch (err) {
      console.error(err);
      showSmartToast('Failed to save report');
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleExportPdf = () => {
    try {
      const pdf = new jsPDF();
      pdf.setFontSize(20);
      pdf.setTextColor(11, 87, 208);
      pdf.text('EVORISE SOLUTIONS', 14, 20);

      pdf.setFontSize(13);
      pdf.setTextColor(15, 23, 42);
      pdf.text(`Monthly Service Delivery Report — ${client.name}`, 14, 29);

      pdf.setFontSize(10);
      pdf.setTextColor(100, 116, 139);
      pdf.text(`Service Period: ${report.cycleLabel}`, 14, 36);
      pdf.text(
        `Contract: ${contract.usedMonths}/${contract.totalMonths} months used (${contract.remainingMonths} remaining)   |   Generated: ${new Date().toLocaleDateString()}`,
        14,
        42
      );

      const s = report.summary;
      pdf.setFontSize(11);
      pdf.setTextColor(15, 23, 42);
      pdf.text(
        `Package: ${s.totalPackageCommitted}   |   Extra Given: +${s.totalExtrasAll}   |   Delivered: ${s.totalDelivered}   |   Pending: ${s.totalPending}   (${s.completionPct}%)`,
        14,
        52
      );

      const rows = [
        ...report.packageRows.map((r) => [
          r.serviceName,
          'Package',
          String(r.packageQty),
          r.extraQty > 0 ? `+${r.extraQty}` : '0',
          String(r.deliveredQty),
          String(r.pendingQty),
          `${r.completionPct}%`,
        ]),
        ...report.extraServiceRows.map((r) => [
          r.serviceName,
          'Extra Service',
          '0',
          `+${r.qty}`,
          String(r.deliveredQty),
          String(r.pendingQty),
          `${r.completionPct}%`,
        ]),
      ];

      autoTable(pdf, {
        startY: 59,
        head: [['Service', 'Type', 'Package Qty', 'Extra Qty', 'Delivered', 'Pending', 'Progress']],
        body: rows.length > 0 ? rows : [['No services recorded', '-', '0', '0', '0', '0', '0%']],
        theme: 'grid',
        headStyles: { fillColor: [11, 87, 208] },
        styles: { fontSize: 9.5 },
      });

      const safeName = String(client.name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');
      pdf.save(`Evorise_Monthly_Report_${safeName}_${report.cycleId || 'current'}.pdf`);
      showSmartToast('Monthly PDF report exported');
    } catch (err) {
      console.error(err);
      showSmartToast('PDF export failed');
    }
  };

  const s = report.summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '12px 14px 36px' }}>
      {/* 1. Contract Duration & Renewal Card */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 18,
          padding: 15,
          border: contract.isExpiringSoon ? '1.5px solid #FDBA74' : '1px solid rgba(15,23,42,0.08)',
          boxShadow: '0 2px 10px rgba(15,23,42,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: 11,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 32, height: 32, borderRadius: 10, background: '#EFF6FF', color: '#0066CC', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Calendar size={16} />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>Contract &amp; Duration</div>
              <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>
                {contract.startDate ? `Started ${contract.startDate}` : 'Start date not set'}
                {contract.contractEndDate ? ` · Ends ${contract.contractEndDate}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRenewOpen(true)}
            style={{
              background: '#0066CC',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 10,
              padding: '7px 12px',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <RefreshCw size={13} /> Renew
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <div style={{ background: '#F8FAFC', borderRadius: 12, padding: '9px 10px', textAlign: 'center' }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A' }}>{contract.totalMonths}m</div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B' }}>Total</div>
          </div>
          <div style={{ background: '#EFF6FF', borderRadius: 12, padding: '9px 10px', textAlign: 'center' }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#0066CC' }}>{contract.usedMonths}m</div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#0066CC' }}>Served</div>
          </div>
          <div
            style={{
              background: contract.remainingMonths <= 1 ? '#FFF7ED' : '#ECFDF5',
              borderRadius: 12,
              padding: '9px 10px',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                fontSize: 17,
                fontWeight: 800,
                color: contract.remainingMonths <= 1 ? '#EA580C' : '#059669',
              }}
            >
              {contract.remainingMonths}m
            </div>
            <div
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: contract.remainingMonths <= 1 ? '#EA580C' : '#059669',
              }}
            >
              Remaining
            </div>
          </div>
        </div>

        {renewals.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowRenewalHistory((v) => !v)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: '#0066CC',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <History size={13} />
              {showRenewalHistory ? 'Hide' : 'View'} Renewal History ({renewals.length})
            </button>
            {showRenewalHistory && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {renewals.map((r, i) => (
                  <div
                    key={r.id || i}
                    style={{
                      background: '#F8FAFC',
                      borderRadius: 10,
                      padding: '8px 10px',
                      fontSize: 12,
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ color: '#0F172A' }}>+{r.addedMonths} month{r.addedMonths > 1 ? 's' : ''}</strong>
                      <span style={{ color: '#64748B' }}> ({r.previousTotalMonths}m → {r.newTotalMonths}m)</span>
                      {r.note && <div style={{ color: '#475569', marginTop: 2 }}>{r.note}</div>}
                    </div>
                    <div style={{ color: '#64748B', fontSize: 11, textAlign: 'right', flexShrink: 0 }}>
                      {r.renewedAt ? new Date(r.renewedAt).toLocaleDateString() : ''}
                      {r.byName ? <div>by {r.byName}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Service Month Selector + Mid-Month Starter */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 18,
          padding: 14,
          border: '1px solid rgba(15,23,42,0.08)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 6 }}>
            <FileBarChart2 size={16} color="#0066CC" />
            Service Month Report
          </div>
          <button
            type="button"
            onClick={openStartNewMonth}
            style={{
              background: '#EFF6FF',
              color: '#0066CC',
              border: '1px solid #BFDBFE',
              borderRadius: 10,
              padding: '6px 10px',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Plus size={13} /> Start Month
          </button>
        </div>

        {/* Cycle Pills */}
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
          {availableCycles.map((c) => {
            const active = activeCycleMeta?.cycleId === c.cycleId;
            return (
              <button
                key={c.cycleId}
                type="button"
                onClick={() => setSelectedCycleId(c.cycleId)}
                style={{
                  flexShrink: 0,
                  border: active ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                  background: active ? '#0066CC' : '#F8FAFC',
                  color: active ? '#FFFFFF' : '#334155',
                  borderRadius: 999,
                  padding: '6px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {c.monthNumber ? `M${c.monthNumber} · ` : ''}{c.label}
              </button>
            );
          })}
        </div>

        {/* 4-Metric Summary Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
          <div style={{ background: '#F8FAFC', borderRadius: 12, padding: '8px 6px', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A' }}>{s.totalPackageCommitted}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748B' }}>Package</div>
          </div>
          <div style={{ background: '#FFF7ED', borderRadius: 12, padding: '8px 6px', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#EA580C' }}>+{s.totalExtrasAll}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#EA580C' }}>Extra</div>
          </div>
          <div style={{ background: '#ECFDF5', borderRadius: 12, padding: '8px 6px', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#059669' }}>{s.totalDelivered}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#059669' }}>Delivered</div>
          </div>
          <div style={{ background: s.totalPending > 0 ? '#FEF2F2' : '#F8FAFC', borderRadius: 12, padding: '8px 6px', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: s.totalPending > 0 ? '#DC2626' : '#64748B' }}>{s.totalPending}</div>
            <div style={{ fontSize: 10, fontWeight: 700, color: s.totalPending > 0 ? '#DC2626' : '#64748B' }}>Pending</div>
          </div>
        </div>

        {/* Overall Progress Bar */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
            <span style={{ color: '#334155' }}>Month Completion</span>
            <span style={{ color: s.completionPct >= 100 ? '#059669' : '#0066CC' }}>{s.completionPct}%</span>
          </div>
          <div style={{ height: 7, borderRadius: 999, background: '#E2E8F0', overflow: 'hidden' }}>
            <div
              style={{
                width: `${s.completionPct}%`,
                height: '100%',
                borderRadius: 999,
                background: s.completionPct >= 100 ? '#10B981' : '#0066CC',
                transition: 'width 0.25s ease',
              }}
            />
          </div>
        </div>

        {/* Package Services Breakdown (with inline +Extra Qty) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          <div style={{ fontSize: 11.5, fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            Package Services ({report.packageRows.length})
          </div>
          {report.packageRows.length === 0 ? (
            <div style={{ padding: 14, borderRadius: 12, background: '#F8FAFC', textAlign: 'center', fontSize: 12.5, color: '#64748B' }}>
              No package services yet. Add services under the Services tab, then tap <strong>+ Start Month</strong>.
            </div>
          ) : (
            report.packageRows.map((row) => {
              const matchingSvc = services.find((x) => x.id === row.serviceId);
              return (
                <div
                  key={row.serviceId}
                  style={{
                    background: '#F8FAFC',
                    borderRadius: 14,
                    padding: '11px 12px',
                    border: '1px solid rgba(15,23,42,0.06)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#0F172A' }}>{row.serviceName}</div>
                    {matchingSvc && (
                      <button
                        type="button"
                        onClick={() => {
                          setExtraTargetService(matchingSvc);
                          setExtraQty(1);
                          setExtraNote('');
                        }}
                        style={{
                          background: '#FFF7ED',
                          border: '1px solid #FDBA74',
                          color: '#EA580C',
                          borderRadius: 9,
                          padding: '4px 9px',
                          fontSize: 11.5,
                          fontWeight: 800,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 3,
                        }}
                      >
                        <Zap size={11} /> + Extra
                      </button>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11.5, fontWeight: 700 }}>
                    <span style={{ background: '#EFF6FF', color: '#0066CC', padding: '2px 8px', borderRadius: 999 }}>
                      Package: {row.packageQty}
                    </span>
                    {row.extraQty > 0 && (
                      <span style={{ background: '#FFF7ED', color: '#EA580C', padding: '2px 8px', borderRadius: 999 }}>
                        Extra: +{row.extraQty}
                      </span>
                    )}
                    <span style={{ background: '#ECFDF5', color: '#059669', padding: '2px 8px', borderRadius: 999, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <CheckCircle2 size={11} /> Done: {row.deliveredQty}
                    </span>
                    <span
                      style={{
                        background: row.pendingQty > 0 ? '#FEF2F2' : '#F1F5F9',
                        color: row.pendingQty > 0 ? '#DC2626' : '#64748B',
                        padding: '2px 8px',
                        borderRadius: 999,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                      }}
                    >
                      <Clock size={11} /> Pending: {row.pendingQty}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Standalone Extra / Add-On Services */}
        {report.extraServiceRows.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: '#EA580C', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Standalone Extra Services ({report.extraServiceRows.length})
            </div>
            {report.extraServiceRows.map((row) => (
              <div
                key={row.serviceId}
                style={{
                  background: '#FFF7ED',
                  borderRadius: 14,
                  padding: '10px 12px',
                  border: '1px solid #FED7AA',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0F172A' }}>{row.serviceName}</div>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#EA580C', marginTop: 2 }}>
                    Extra Qty: +{row.qty} · Done: {row.deliveredQty} · Pending: {row.pendingQty}
                  </div>
                </div>
                <span style={{ fontSize: 12, fontWeight: 800, color: row.pendingQty === 0 ? '#059669' : '#EA580C' }}>
                  {row.completionPct}%
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Save Snapshot + Export PDF Actions */}
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          <button
            type="button"
            disabled={savingSnapshot}
            onClick={handleSaveSnapshot}
            style={{
              flex: 1,
              background: '#F1F5F9',
              color: '#0F172A',
              border: '1px solid #CBD5E1',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Save size={14} /> {savingSnapshot ? 'Saving...' : 'Save Month Report'}
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            style={{
              flex: 1,
              background: '#0066CC',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Download size={14} /> Export PDF
          </button>
        </div>
      </div>

      {/* Sheet 1: Start New Mid-Month Service Cycle */}
      <MobileBottomSheet
        isOpen={startMonthOpen}
        onClose={() => setStartMonthOpen(false)}
        title="Start Service Month"
        subtitle={`Create a custom billing month for ${client.name}`}
      >
        <form onSubmit={handleCreateServiceMonth} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 4px 20px' }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Month Start Date (any day of the month)
            </label>
            <input
              type="date"
              required
              value={newStartDate}
              onChange={(e) => handleStartDateChange(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Month End Date (auto 1-month window, editable)
            </label>
            <input
              type="date"
              required
              value={newEndDate}
              onChange={(e) => setNewEndDate(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={flexibleDates}
              onChange={(e) => setFlexibleDates(e.target.checked)}
              style={{ width: 16, height: 16 }}
            />
            Leave stage dates flexible (assign dates manually later)
          </label>
          <button
            type="submit"
            disabled={startingCycle}
            style={{
              width: '100%',
              padding: '13px',
              borderRadius: 13,
              border: 'none',
              background: '#0066CC',
              color: '#FFFFFF',
              fontSize: 14.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {startingCycle ? 'Starting Month...' : `Start Month (${computeBillingWindow(newStartDate, newEndDate).label})`}
          </button>
        </form>
      </MobileBottomSheet>

      {/* Sheet 2: Renew Contract */}
      <MobileBottomSheet
        isOpen={renewOpen}
        onClose={() => setRenewOpen(false)}
        title="Renew Client Contract"
        subtitle={`Current duration: ${contract.totalMonths} months (${contract.remainingMonths} remaining)`}
      >
        <form onSubmit={handleRenewContract} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 4px 20px' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {[1, 3, 6, 12].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRenewMonths(m)}
                style={{
                  flex: 1,
                  padding: '9px 6px',
                  borderRadius: 11,
                  border: renewMonths === m ? '1.5px solid #0066CC' : '1px solid #CBD5E1',
                  background: renewMonths === m ? '#EFF6FF' : '#FFFFFF',
                  color: renewMonths === m ? '#0066CC' : '#334155',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                +{m}m
              </button>
            ))}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Add Months (custom)
            </label>
            <input
              type="number"
              min="1"
              max="60"
              required
              value={renewMonths}
              onChange={(e) => setRenewMonths(Math.max(1, parseInt(e.target.value, 10) || 1))}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Renewal Note (optional)
            </label>
            <input
              type="text"
              placeholder="e.g., Renewed Q1 retainer with same package"
              value={renewNote}
              onChange={(e) => setRenewNote(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="submit"
            disabled={renewing}
            style={{
              width: '100%',
              padding: '13px',
              borderRadius: 13,
              border: 'none',
              background: '#059669',
              color: '#FFFFFF',
              fontSize: 14.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {renewing ? 'Saving Renewal...' : `Confirm Renewal (+${renewMonths} Months)`}
          </button>
        </form>
      </MobileBottomSheet>

      {/* Sheet 3: Add +Extra Qty Directly on Existing Package Service */}
      <MobileBottomSheet
        isOpen={Boolean(extraTargetService)}
        onClose={() => setExtraTargetService(null)}
        title={`Add Extra ${extraTargetService?.name || 'Service'}`}
        subtitle={`Adds extra units under "${extraTargetService?.name}" for ${activeCycleMeta?.label || 'this month'} (no new service name needed)`}
      >
        <form onSubmit={handleAddExtraQty} style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 4px 20px' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            {[1, 2, 3, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setExtraQty(n)}
                style={{
                  flex: 1,
                  padding: '9px 6px',
                  borderRadius: 11,
                  border: extraQty === n ? '1.5px solid #EA580C' : '1px solid #CBD5E1',
                  background: extraQty === n ? '#FFF7ED' : '#FFFFFF',
                  color: extraQty === n ? '#EA580C' : '#334155',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                +{n}
              </button>
            ))}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Extra Quantity
            </label>
            <input
              type="number"
              min="1"
              max="50"
              required
              value={extraQty}
              onChange={(e) => setExtraQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 5 }}>
              Reason / Note (optional)
            </label>
            <input
              type="text"
              placeholder="e.g., Urgent promo graphic requested by client"
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #CBD5E1', fontSize: 14, boxSizing: 'border-box' }}
            />
          </div>
          <button
            type="submit"
            disabled={addingExtra}
            style={{
              width: '100%',
              padding: '13px',
              borderRadius: 13,
              border: 'none',
              background: '#EA580C',
              color: '#FFFFFF',
              fontSize: 14.5,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Sparkles size={15} />
            {addingExtra ? 'Adding...' : `Add +${extraQty} Extra ${extraTargetService?.name || ''}`}
          </button>
        </form>
      </MobileBottomSheet>
    </div>
  );
}
