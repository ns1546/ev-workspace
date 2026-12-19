import React, { useState, useEffect, useMemo } from 'react';
import { db } from '../firebase';
import { collection, onSnapshot } from 'firebase/firestore';
import { FileText, Download, Calendar, User, Briefcase, FileSignature, FileSpreadsheet } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useIsMobile } from '../hooks/useIsMobile';
import { showSmartToast } from '../utils/themeManager';
import {
  exportGoogleClientMonthlyPdf,
  exportGoogleCsv,
  exportGoogleOperationsDocx,
  exportGoogleOperationsPdf,
} from '../utils/googleReportEngine';

const ReportsPage = () => {
  const { userData } = useAuth();
  const isAdmin = ['Admin','Administrator','Partner'].includes(userData?.role);
  
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [monthlyReports, setMonthlyReports] = useState([]);
  const [monthlyFilterClient, setMonthlyFilterClient] = useState('all');
  
  // Reporting Engine States
  const [reportType, setReportType] = useState('agency');
  const [reportTargetId, setReportTargetId] = useState('');
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const [generating, setGenerating] = useState(null);

  useEffect(() => {
    const unsubTasks = onSnapshot(collection(db, 'tasks'), s => setTasks(s.docs.map(d => ({ id: d.id, ...d.data() }))));
    const unsubUsers = onSnapshot(collection(db, 'users'), s => setUsers(s.docs.map(d => ({ id: d.id, ...d.data() }))));
    const unsubMonthly = onSnapshot(
      collection(db, 'monthly_service_reports'),
      s => {
        const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
        setMonthlyReports(list);
      },
      () => {}
    );
    return () => { unsubTasks(); unsubUsers(); unsubMonthly(); };
  }, []);

  const monthlyClientNames = useMemo(
    () => Array.from(new Set(monthlyReports.map(r => r.clientName).filter(Boolean))).sort(),
    [monthlyReports]
  );

  const visibleMonthlyReports = useMemo(
    () => monthlyFilterClient === 'all' ? monthlyReports : monthlyReports.filter(r => r.clientName === monthlyFilterClient),
    [monthlyReports, monthlyFilterClient]
  );

  const clients = useMemo(() => {
    const names = new Set(tasks.map(t => t.clientName).filter(Boolean));
    return Array.from(names).sort();
  }, [tasks]);

  const getTaskDisplayTitle = (task) => {
    if (task.customName) return task.customName;
    if (task.type === 'service_task') return `${task.serviceName} #${task.sequence}`;
    if (task.type === 'workflow_task') return `Workflow: ${task.taskName}`;
    return task.title || task.taskName || 'Untitled Task';
  };

  const getReportTasks = () => {
    let filtered = [...tasks];
    if (reportType === 'user' && reportTargetId) {
      filtered = filtered.filter(t => t.assignedTo === reportTargetId || t.assignedUserId === reportTargetId || t.assigneeId === reportTargetId);
    } else if (reportType === 'client' && reportTargetId) {
      filtered = filtered.filter(t => t.clientName === reportTargetId);
    }
    if (dateRange.start) {
      const start = new Date(dateRange.start);
      filtered = filtered.filter(t => {
        const tDate = t.createdAt?.toDate?.() || new Date(t.createdAt || t.timestamp);
        return tDate >= start;
      });
    }
    if (dateRange.end) {
      const end = new Date(dateRange.end);
      end.setHours(23, 59, 59, 999);
      filtered = filtered.filter(t => {
        const tDate = t.createdAt?.toDate?.() || new Date(t.createdAt || t.timestamp);
        return tDate <= end;
      });
    }
    return filtered;
  };

  const previewTasks = useMemo(() => getReportTasks(), [tasks, reportType, reportTargetId, dateRange]);
  const previewCompleted = useMemo(
    () => previewTasks.filter((t) => ['Done', 'Completed', 'published'].includes(t.status)).length,
    [previewTasks]
  );
  const previewPending = Math.max(0, previewTasks.length - previewCompleted);
  const previewRate = previewTasks.length > 0 ? Math.round((previewCompleted / previewTasks.length) * 100) : 0;

  const getReportMeta = () => {
    let subtitle = 'Agency Operations Report';
    if (reportType === 'user') subtitle = `Performance Report — ${users.find((u) => u.id === reportTargetId)?.name || 'Team Member'}`;
    if (reportType === 'client') subtitle = `Client Delivery Report — ${reportTargetId}`;
    const periodLabel = dateRange.start || dateRange.end
      ? `${dateRange.start || 'Start'} to ${dateRange.end || 'Present'}`
      : 'All-Time Workspace History';
    return { subtitle, periodLabel };
  };

  const generatePDF = async () => {
    setGenerating('pdf');
    try {
      const filteredTasks = getReportTasks();
      const { subtitle, periodLabel } = getReportMeta();
      const res = await exportGoogleOperationsPdf({
        subtitle,
        periodLabel,
        preparedBy: userData?.name || 'Admin',
        tasks: filteredTasks,
        getTaskDisplayTitle,
        fileName: `Evorise_Executive_Report_${new Date().toISOString().split('T')[0]}.pdf`,
      });
      showSmartToast(res?.savedPath ? `Saved: ${res.savedPath}` : 'Executive PDF report saved');
    } catch (err) {
      console.error(err);
      showSmartToast('Error generating PDF report');
    } finally {
      setGenerating(null);
    }
  };

  const generateDOCX = async () => {
    setGenerating('docx');
    try {
      const filteredTasks = getReportTasks();
      const { subtitle, periodLabel } = getReportMeta();
      const res = await exportGoogleOperationsDocx({
        subtitle,
        periodLabel,
        preparedBy: userData?.name || 'Admin',
        tasks: filteredTasks,
        getTaskDisplayTitle,
        fileName: `Evorise_Executive_Report_${new Date().toISOString().split('T')[0]}.docx`,
      });
      showSmartToast(res?.savedPath ? `Saved: ${res.savedPath}` : 'Executive Word report saved');
    } catch (err) {
      console.error(err);
      showSmartToast('Error generating Word document');
    } finally {
      setGenerating(null);
    }
  };

  const generateCSV = async () => {
    setGenerating('csv');
    try {
      const filteredTasks = getReportTasks();
      const res = await exportGoogleCsv({
        headers: ['#', 'Task / Deliverable', 'Client', 'Status', 'Owner', 'Created'],
        rows: filteredTasks.map((t, idx) => [
          idx + 1,
          getTaskDisplayTitle(t),
          t.clientName || 'General',
          t.status || 'To Do',
          t.assignedToName || t.assigneeName || 'Unassigned',
          new Date(t.createdAt?.toDate?.() || t.timestamp || Date.now()).toLocaleDateString(),
        ]),
        fileName: `Evorise_Executive_Report_${new Date().toISOString().split('T')[0]}.csv`,
      });
      showSmartToast(res?.savedPath ? `Saved: ${res.savedPath}` : 'CSV spreadsheet saved');
    } catch (err) {
      console.error(err);
      showSmartToast('Error exporting CSV');
    } finally {
      setGenerating(null);
    }
  };

  const handleDownloadSavedMonthlyPdf = async (rep) => {
    setGenerating(`monthly_${rep.id}`);
    try {
      const res = await exportGoogleClientMonthlyPdf({
        clientName: rep.clientName || 'Client',
        report: rep,
        contract: null,
        preparedBy: userData?.name || 'Admin',
      });
      showSmartToast(res?.savedPath ? `Saved: ${res.savedPath}` : 'Monthly PDF saved');
    } catch (err) {
      console.error(err);
      showSmartToast('Could not export monthly PDF');
    } finally {
      setGenerating(null);
    }
  };

  const isMobile = useIsMobile();
  
  if (!isAdmin) {
    return <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-secondary)' }}>You do not have permission to view this module.</div>;
  }

  if (isMobile) {
    const canExport = !generating && (reportType === 'agency' || Boolean(reportTargetId));
    return (
      <div className="mob-page" style={{ backgroundColor: '#F4F7FB', minHeight: '100%', padding: '12px 14px 120px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Live Executive KPI Preview Card (Google Material 3) */}
        <div style={{ background: '#FFFFFF', borderRadius: 20, padding: '15px 15px', border: '1px solid rgba(15,23,42,0.06)', boxShadow: '0 2px 10px rgba(15,23,42,0.04)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#1A73E8', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Executive Report Studio
              </div>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A', marginTop: 2 }}>
                Live Preview Metrics
              </div>
            </div>
            <span style={{ fontSize: 12.5, fontWeight: 800, padding: '4px 10px', borderRadius: 999, background: '#EFF6FF', color: '#1A73E8' }}>
              {previewRate}% Score
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div style={{ background: '#F8FAFC', borderRadius: 14, padding: '10px 10px' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B' }}>In Scope</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#0F172A', marginTop: 2 }}>{previewTasks.length}</div>
            </div>
            <div style={{ background: '#F0FDF4', borderRadius: 14, padding: '10px 10px' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#15803D' }}>Completed</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#137333', marginTop: 2 }}>{previewCompleted}</div>
            </div>
            <div style={{ background: '#FFFBEB', borderRadius: 14, padding: '10px 10px' }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: '#B45309' }}>Pending</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#B06000', marginTop: 2 }}>{previewPending}</div>
            </div>
          </div>

          {/* Scope Pill Selector */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, background: '#EEF2F8', padding: 4, borderRadius: 13 }}>
            {[
              { id: 'agency', label: 'All Agency' },
              { id: 'user', label: 'Employee' },
              { id: 'client', label: 'Client' },
            ].map((opt) => {
              const active = reportType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => { setReportType(opt.id); setReportTargetId(''); }}
                  style={{
                    border: 'none',
                    borderRadius: 9,
                    padding: '8px 4px',
                    fontSize: 12,
                    fontWeight: active ? 800 : 600,
                    background: active ? '#FFFFFF' : 'transparent',
                    color: active ? '#1A73E8' : '#475569',
                    boxShadow: active ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {reportType === 'user' && (
            <select
              value={reportTargetId}
              onChange={(e) => setReportTargetId(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 14, fontWeight: 600, color: '#0F172A' }}
            >
              <option value="">Select Employee...</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}

          {reportType === 'client' && (
            <select
              value={reportTargetId}
              onChange={(e) => setReportTargetId(e.target.value)}
              style={{ width: '100%', padding: '11px 12px', borderRadius: 12, border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 14, fontWeight: 600, color: '#0F172A' }}
            >
              <option value="">Select Client...</option>
              {clients.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 700, color: '#64748B' }}>
              Start Date
              <input type="date" value={dateRange.start} onChange={(e) => setDateRange((p) => ({ ...p, start: e.target.value }))} style={{ padding: '9px 10px', borderRadius: 11, border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 13, color: '#0F172A' }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 700, color: '#64748B' }}>
              End Date
              <input type="date" value={dateRange.end} onChange={(e) => setDateRange((p) => ({ ...p, end: e.target.value }))} style={{ padding: '9px 10px', borderRadius: 11, border: '1px solid #E2E8F0', background: '#F8FAFC', fontSize: 13, color: '#0F172A' }} />
            </label>
          </div>

          {/* 3-Format Native-Safe Export Buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, paddingTop: 2 }}>
            <button
              type="button"
              onClick={generatePDF}
              disabled={!canExport}
              style={{
                border: 'none',
                borderRadius: 13,
                padding: '11px 8px',
                background: '#1A73E8',
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 800,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                cursor: canExport ? 'pointer' : 'not-allowed',
                opacity: canExport ? 1 : 0.45,
                boxShadow: '0 3px 10px rgba(26,115,232,0.24)',
              }}
            >
              <FileText size={17} />
              <span>{generating === 'pdf' ? 'Saving...' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={generateDOCX}
              disabled={!canExport}
              style={{
                border: '1px solid #BFDBFE',
                borderRadius: 13,
                padding: '11px 8px',
                background: '#EFF6FF',
                color: '#1D4ED8',
                fontSize: 12,
                fontWeight: 800,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                cursor: canExport ? 'pointer' : 'not-allowed',
                opacity: canExport ? 1 : 0.45,
              }}
            >
              <Download size={17} />
              <span>{generating === 'docx' ? 'Saving...' : 'Word'}</span>
            </button>
            <button
              type="button"
              onClick={generateCSV}
              disabled={!canExport}
              style={{
                border: '1px solid #BBF7D0',
                borderRadius: 13,
                padding: '11px 8px',
                background: '#F0FDF4',
                color: '#15803D',
                fontSize: 12,
                fontWeight: 800,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 4,
                cursor: canExport ? 'pointer' : 'not-allowed',
                opacity: canExport ? 1 : 0.45,
              }}
            >
              <FileSpreadsheet size={17} />
              <span>{generating === 'csv' ? 'Saving...' : 'Sheets'}</span>
            </button>
          </div>
        </div>

        {/* Saved Monthly Client Service Reports Archive */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
          <div style={{ fontSize: 12, color: '#475569', textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.06em' }}>
            Saved Client Reports ({visibleMonthlyReports.length})
          </div>
          {monthlyClientNames.length > 0 && (
            <select
              value={monthlyFilterClient}
              onChange={(e) => setMonthlyFilterClient(e.target.value)}
              style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '5px 10px', fontSize: 12, fontWeight: 700, background: '#FFFFFF', color: '#0F172A' }}
            >
              <option value="all">All Clients</option>
              {monthlyClientNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visibleMonthlyReports.length === 0 ? (
            <div style={{ background: '#FFFFFF', borderRadius: 18, padding: 20, textAlign: 'center', color: '#64748B', fontSize: 13, border: '1px dashed #CBD5E1' }}>
              No saved monthly service reports yet. Open any Client → <strong>Reports</strong> tab → <strong>Save Month Report</strong>.
            </div>
          ) : (
            visibleMonthlyReports.map((rep) => {
              const s = rep.summary || {};
              const pct = s.completionPct || 0;
              return (
                <div key={rep.id} style={{ background: '#FFFFFF', borderRadius: 18, padding: '14px 15px', border: '1px solid rgba(15,23,42,0.07)', boxShadow: '0 2px 8px rgba(15,23,42,0.04)', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: '#0F172A' }}>{rep.clientName}</div>
                      <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600, marginTop: 2 }}>{rep.cycleLabel || rep.cycleId}</div>
                    </div>
                    <button
                      type="button"
                      disabled={generating === `monthly_${rep.id}`}
                      onClick={() => handleDownloadSavedMonthlyPdf(rep)}
                      style={{ border: 'none', borderRadius: 10, background: '#EFF6FF', color: '#1A73E8', fontSize: 12, fontWeight: 800, padding: '7px 11px', display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', flexShrink: 0 }}
                    >
                      <Download size={13} /> {generating === `monthly_${rep.id}` ? '...' : 'PDF'}
                    </button>
                  </div>

                  <div style={{ height: 5, borderRadius: 999, background: '#EEF2F8', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: pct >= 100 ? '#10B981' : '#1A73E8', borderRadius: 999 }} />
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11.5, fontWeight: 700 }}>
                    <span style={{ background: '#EFF6FF', color: '#1A73E8', padding: '3px 8px', borderRadius: 999 }}>Pkg: {s.totalPackageCommitted || 0}</span>
                    <span style={{ background: '#FFF7ED', color: '#C2410C', padding: '3px 8px', borderRadius: 999 }}>Extra: +{s.totalExtrasAll || 0}</span>
                    <span style={{ background: '#ECFDF5', color: '#137333', padding: '3px 8px', borderRadius: 999 }}>Done: {s.totalDelivered || 0}</span>
                    <span style={{ background: '#FEF2F2', color: '#C5221F', padding: '3px 8px', borderRadius: 999 }}>Pending: {s.totalPending || 0}</span>
                    <span style={{ marginLeft: 'auto', color: pct >= 100 ? '#137333' : '#1A73E8', fontWeight: 800 }}>{pct}%</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '800px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <div style={{ width: '48px', height: '48px', borderRadius: '16px', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 16px rgba(11,87,208,0.3)' }}>
          <FileSignature size={24} color="white"/>
        </div>
        <div>
          <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: 'var(--text-primary)' }}>Report Universe</h1>
          <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)' }}>Generate professional client and user performance reports.</p>
        </div>
      </div>

      <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--glass-border)', borderRadius: '24px', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 10px 30px rgba(0,0,0,0.05)' }}>
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}><Briefcase size={14}/> Report Scope</label>
            <select value={reportType} onChange={e => { setReportType(e.target.value); setReportTargetId(''); }} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.02)', color: 'var(--text-primary)', outline: 'none', fontSize: '14px' }}>
              <option value="agency">Entire Agency (All Operations)</option>
              <option value="user">Specific Employee Performance</option>
              <option value="client">Specific Client Summary</option>
            </select>
          </div>

          {reportType === 'user' && (
            <div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}><User size={14}/> Select Employee</label>
              <select value={reportTargetId} onChange={e => setReportTargetId(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.02)', color: 'var(--text-primary)', outline: 'none', fontSize: '14px' }}>
                <option value="">-- Choose Employee --</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
          )}

          {reportType === 'client' && (
            <div>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}><Briefcase size={14}/> Select Client</label>
              <select value={reportTargetId} onChange={e => setReportTargetId(e.target.value)} style={{ width: '100%', padding: '12px', borderRadius: '12px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.02)', color: 'var(--text-primary)', outline: 'none', fontSize: '14px' }}>
                <option value="">-- Choose Client --</option>
                {clients.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}

          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px' }}><Calendar size={14}/> Custom Date Range (Optional)</label>
            <div style={{ display: 'flex', gap: '12px' }}>
              <input type="date" value={dateRange.start} onChange={e => setDateRange(p => ({ ...p, start: e.target.value }))} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.02)', color: 'var(--text-primary)', outline: 'none' }}/>
              <input type="date" value={dateRange.end} onChange={e => setDateRange(p => ({ ...p, end: e.target.value }))} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: '1px solid var(--glass-border)', background: 'rgba(0,0,0,0.02)', color: 'var(--text-primary)', outline: 'none' }}/>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px', marginTop: '10px' }}>
            <button 
              onClick={generatePDF} 
              disabled={!!generating || (reportType !== 'agency' && !reportTargetId)}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '14px', background: 'linear-gradient(135deg, #ea4335, #c5221f)', color: 'white', border: 'none', borderRadius: '12px', cursor: (!!generating || (reportType !== 'agency' && !reportTargetId)) ? 'not-allowed' : 'pointer', fontWeight: 600, opacity: (!!generating || (reportType !== 'agency' && !reportTargetId)) ? 0.6 : 1 }}
            >
              <FileText size={18}/> {generating === 'pdf' ? 'Building...' : 'Export as PDF'}
            </button>
            <button 
              onClick={generateDOCX} 
              disabled={!!generating || (reportType !== 'agency' && !reportTargetId)}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '14px', background: 'linear-gradient(135deg, #1a73e8, #0b57d0)', color: 'white', border: 'none', borderRadius: '12px', cursor: (!!generating || (reportType !== 'agency' && !reportTargetId)) ? 'not-allowed' : 'pointer', fontWeight: 600, opacity: (!!generating || (reportType !== 'agency' && !reportTargetId)) ? 0.6 : 1 }}
            >
              <Download size={18}/> {generating === 'docx' ? 'Building...' : 'Export as DOCX'}
            </button>
          </div>
        </div>
      </div>

      {/* Agency-wide Saved Monthly Client Service Reports */}
      <div style={{ background: 'var(--bg-panel)', border: '1px solid var(--glass-border)', borderRadius: '24px', padding: '20px', boxShadow: '0 10px 30px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--text-primary)' }}>Saved Monthly Client Delivery Reports</h2>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>Package quantity, extra quantity, delivered &amp; pending across all client cycles.</p>
          </div>
          {monthlyClientNames.length > 0 && (
            <select
              value={monthlyFilterClient}
              onChange={(e) => setMonthlyFilterClient(e.target.value)}
              style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid var(--glass-border)', background: '#fff', fontSize: 13 }}
            >
              <option value="all">All Clients</option>
              {monthlyClientNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
        </div>
        {visibleMonthlyReports.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
            No monthly service reports saved yet. Open any Client → <strong>Reports</strong> tab to start a mid-month cycle or save a snapshot.
          </p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
            {visibleMonthlyReports.map((rep) => {
              const s = rep.summary || {};
              return (
                <div key={rep.id} style={{ background: '#FFFFFF', borderRadius: 16, padding: 14, border: '1px solid rgba(15,23,42,0.08)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14.5, color: '#0F172A' }}>{rep.clientName}</strong>
                    <span style={{ fontSize: 12, fontWeight: 800, color: (s.completionPct || 0) >= 100 ? '#059669' : '#0066CC' }}>{s.completionPct || 0}%</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{rep.cycleLabel || rep.cycleId}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10, fontSize: 11.5, fontWeight: 700 }}>
                    <span style={{ background: '#EFF6FF', color: '#0066CC', padding: '2px 8px', borderRadius: 999 }}>Pkg: {s.totalPackageCommitted || 0}</span>
                    <span style={{ background: '#FFF7ED', color: '#EA580C', padding: '2px 8px', borderRadius: 999 }}>Extra: +{s.totalExtrasAll || 0}</span>
                    <span style={{ background: '#ECFDF5', color: '#059669', padding: '2px 8px', borderRadius: 999 }}>Done: {s.totalDelivered || 0}</span>
                    <span style={{ background: '#FEF2F2', color: '#DC2626', padding: '2px 8px', borderRadius: 999 }}>Pending: {s.totalPending || 0}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default ReportsPage;
