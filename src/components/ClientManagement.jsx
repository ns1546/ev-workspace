import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { db } from '../firebase';
import { collection, query, onSnapshot, doc, updateDoc, deleteDoc, addDoc, writeBatch, getDocs, where } from 'firebase/firestore';
import { Users, Briefcase, Plus, Target, CheckCircle, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Edit, Trash2, Box, PackageOpen, Check, X, Mail, Phone, Globe, Info, Zap, Settings, Search, ExternalLink, RotateCcw, Archive } from 'lucide-react';
import { useActivity } from '../contexts/ActivityContext';
import { useNotifications } from '../contexts/NotificationContext';
import { safeDelete } from '../utils/trashService';
import '../index.css';
import Pagination from './Pagination';
import ConfirmDeleteModal from './ConfirmDeleteModal';
import { useIsMobile } from '../hooks/useIsMobile';
import { useConfirm } from '../contexts/ConfirmContext';
import { formatCycle } from '../delivery/engine';
import { DEFAULT_PIPELINE_TEMPLATES, getTemplateById, inferTemplateId, resolveTemplateForService } from '../delivery/templates';
import {
  cleanupRemovedServiceDeliverables,
  generateMonthlyCycle,
  syncEditedServiceDeliverables,
} from '../delivery/deliveryActions';
import { ServiceStageManagerPanel } from '../delivery/ServiceStageManager';
import { useAgencyServiceWorkflows } from '../delivery/useAgencyServiceWorkflows';
import DeliveryHub from './DeliveryHub';
import ClientAllTasksPanel from '../delivery/ClientAllTasksPanel';
import ClientMonthlyReportPanel from '../delivery/ClientMonthlyReportPanel';
import MobileBottomSheet from './MobileBottomSheet';
import HangingActionMenu from './ui/HangingActionMenu';
import { useLongPressManager } from '../hooks/useLongPress';

const defaultClientForm = { name: '', email: '', phone: '', website: '', details: '', durationMonths: 1, startDate: '', customFields: [] };
const defaultPackageForm = { name: '', details: '', services: [{ name: '', quantity: 1, prioritySeq: 1 }], workflows: [{ taskName: '' }] };

const ClientManagement = () => {
  const { confirm } = useConfirm();
  const isMobile = useIsMobile();
  const [mainTab, setMainTab] = useState('clients');
  const [clientSearch, setClientSearch] = useState('');
  const { workflows: adminWorkflows, agencyServices } = useAgencyServiceWorkflows(true);
  
  // Data States
  const [clients, setClients] = useState([]);
  const [packages, setPackages] = useState([]);
  const [teamUsers, setTeamUsers] = useState([]);
  const [activeClient, setActiveClient] = useState(null);
  const [clientDetailTab, setClientDetailTab] = useState('overview'); // overview | monthly | roadmap
  const { logActivity } = useActivity();
  const { sendNotification } = useNotifications();
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(50);
  
  // Bulk Select & Inline Edit
  const [selectedClientIds, setSelectedClientIds] = useState([]);
  const [lastSelectedIndex, setLastSelectedIndex] = useState(null);
  const [editingField, setEditingField] = useState({ id: null, field: null, value: '' });

  useEffect(() => {
    setCurrentPage(1);
    setLastSelectedIndex(null);
  }, [mainTab]);

  useEffect(() => {
    const handler = () => {
      if (mainTab === 'stages') {
        window.dispatchEvent(new CustomEvent('open-service-stage-manager'));
      } else if (mainTab === 'clients' || mainTab === 'closed') {
        setClientForm(defaultClientForm);
        setEditingClientId(null);
        setIsClientModalOpen(true);
      } else {
        setPackageForm(defaultPackageForm);
        setEditingPackageId(null);
        setIsPackageModalOpen(true);
      }
    };
    window.addEventListener('mobile-fab-clients', handler);
    return () => window.removeEventListener('mobile-fab-clients', handler);
  }, [mainTab]);
  
  const [clientServices, setClientServices] = useState([]);
  const [clientWorkflows, setClientWorkflows] = useState([]);
  const [clientDeliverables, setClientDeliverables] = useState([]);
  const [expandedStageIdx, setExpandedStageIdx] = useState(null);

  // Modal States
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [isPackageModalOpen, setIsPackageModalOpen] = useState(false);
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [isWorkflowModalOpen, setIsWorkflowModalOpen] = useState(false);
  const [isAssignPackageModalOpen, setIsAssignPackageModalOpen] = useState(false);

  // Edit Tracking
  const [editingClientId, setEditingClientId] = useState(null);
  const [editingPackageId, setEditingPackageId] = useState(null);
  const [editingServiceId, setEditingServiceId] = useState(null);
  const [editingWorkflowId, setEditingWorkflowId] = useState(null);

  // Deletion State
  const [clientToDelete, setClientToDelete] = useState(null);
  const [isDeletingClient, setIsDeletingClient] = useState(false);
  const [closeModalClient, setCloseModalClient] = useState(null);
  const [closeReason, setCloseReason] = useState('');
  const [isClosingClient, setIsClosingClient] = useState(false);
  const [longPressClient, setLongPressClient] = useState(null);
  const clientLongPress = useLongPressManager();

  // Form States
  const [clientForm, setClientForm] = useState(defaultClientForm);
  const [packageForm, setPackageForm] = useState(defaultPackageForm);
  
  const [serviceForms, setServiceForms] = useState([{ name: '', quantity: 1, prioritySeq: 1 }]);
  const [workflowForms, setWorkflowForms] = useState([{ taskName: '' }]);
  
  const [selectedPackageToAssign, setSelectedPackageToAssign] = useState(null);
  const [loading, setLoading] = useState(false);

  // Fetch Data
  useEffect(() => {
    const unsubClients = onSnapshot(query(collection(db, 'clients')), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      setClients(data);
    });
    const unsubPackages = onSnapshot(query(collection(db, 'system_packages')), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      setPackages(data);
    });
    const unsubUsers = onSnapshot(query(collection(db, 'users')), (snapshot) => {
      const data = [];
      snapshot.forEach(d => data.push({ id: d.id, ...d.data() }));
      data.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setTeamUsers(data);
    });
    return () => { unsubClients(); unsubPackages(); unsubUsers(); };
  }, []);

  useEffect(() => {
    if (!activeClient) {
      setClientDeliverables([]);
      return;
    }
    const unsubServices = onSnapshot(query(collection(db, `clients/${activeClient.id}/services`)), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      data.sort((a, b) => (a.prioritySeq || 1) - (b.prioritySeq || 1));
      setClientServices(data);
    });
    const unsubWorkflows = onSnapshot(query(collection(db, `clients/${activeClient.id}/workflows`)), (snapshot) => {
      const data = [];
      snapshot.forEach(doc => data.push({ id: doc.id, ...doc.data() }));
      setClientWorkflows(data);
    });
    const currentCycle = formatCycle(new Date());
    const unsubDelivs = onSnapshot(
      query(
        collection(db, 'deliverables'),
        where('clientId', '==', activeClient.id),
        where('cycle', '==', currentCycle)
      ),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setClientDeliverables(list);
      },
      () => {}
    );
    return () => { unsubServices(); unsubWorkflows(); unsubDelivs(); };
  }, [activeClient]);

  const activeClientsList = React.useMemo(
    () => clients.filter(c => c.status !== 'Closed' && c.status !== 'Dead'),
    [clients]
  );
  const closedClientsList = React.useMemo(
    () => clients.filter(c => c.status === 'Closed' || c.status === 'Dead'),
    [clients]
  );

  const paginatedClients = React.useMemo(() => {
    const source = mainTab === 'closed' ? closedClientsList : activeClientsList;
    const q = clientSearch.trim().toLowerCase();
    const filtered = q
      ? source.filter(c => `${c.name || ''} ${c.phone || ''} ${c.email || ''}`.toLowerCase().includes(q))
      : source;
    if (isMobile) return filtered; // Never hide clients #51+ on mobile!
    const start = (currentPage - 1) * itemsPerPage;
    return filtered.slice(start, start + itemsPerPage);
  }, [activeClientsList, closedClientsList, mainTab, clientSearch, isMobile, currentPage, itemsPerPage]);

  const paginatedPackages = React.useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return packages.slice(start, start + itemsPerPage);
  }, [packages, currentPage, itemsPerPage]);

  const toggleSelect = (id, idx, event, dataArray) => {
    if (event && event.shiftKey && lastSelectedIndex !== null) {
      const start = Math.min(lastSelectedIndex, idx);
      const end = Math.max(lastSelectedIndex, idx);
      const rangeIds = dataArray.slice(start, end + 1).map(t => t.id);
      
      const isSelecting = !selectedClientIds.includes(id);
      let newSelections = [...selectedClientIds];
      
      if (isSelecting) newSelections = Array.from(new Set([...newSelections, ...rangeIds]));
      else newSelections = newSelections.filter(cId => !rangeIds.includes(cId));
      
      setSelectedClientIds(newSelections);
    } else {
      if (selectedClientIds.includes(id)) setSelectedClientIds(selectedClientIds.filter(cId => cId !== id));
      else setSelectedClientIds([...selectedClientIds, id]);
    }
    setLastSelectedIndex(idx);
  };

  const handleInlineSave = async () => {
    if (!editingField.id || !editingField.field) return;
    try {
      await updateDoc(doc(db, 'clients', editingField.id), { [editingField.field]: editingField.value });
      logActivity({ action: 'INLINE_EDIT_CLIENT', module: 'clients', detail: `Inline edited ${editingField.field}` });
    } catch (err) {
      console.error(err);
    }
    setEditingField({ id: null, field: null, value: '' });
  };

  const handleInlineKeyDown = (e) => {
    if (e.key === 'Enter') handleInlineSave();
    if (e.key === 'Escape') setEditingField({ id: null, field: null, value: '' });
  };

  // --- CLIENT MANAGEMENT ---
  const handleSaveClient = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const cleanedClient = {
        ...clientForm,
        customFields: (clientForm.customFields || []).filter(f => f.label.trim() !== '' && f.value.trim() !== '')
      };
      if (editingClientId) {
        await updateDoc(doc(db, 'clients', editingClientId), cleanedClient);
        if (activeClient && activeClient.id === editingClientId) setActiveClient({ ...activeClient, ...cleanedClient });
        logActivity({ action: 'UPDATE_CLIENT', module: 'clients', detail: `Updated client: ${cleanedClient.name}` });
      } else {
        await addDoc(collection(db, 'clients'), { ...cleanedClient, status: 'Active', createdAt: new Date().toISOString() });
        logActivity({ action: 'CREATE_CLIENT', module: 'clients', detail: `Created client: ${cleanedClient.name}` });
        sendNotification({
          title: 'New Client Created',
          body: `${cleanedClient.name} was added to the system.`,
          module: 'clients',
          targetUid: 'admin',
          type: 'success'
        });
      }
      setIsClientModalOpen(false);
    } catch (err) {}
    setLoading(false);
  };

  const toggleClientStatus = async (client) => {
    const newStatus = client.status === 'Active' ? 'Dead' : 'Active';
    if (newStatus === 'Dead' && !window.confirm("Archive this client?")) return;
    await updateDoc(doc(db, 'clients', client.id), { status: newStatus });
    if (activeClient && activeClient.id === client.id) setActiveClient({ ...activeClient, status: newStatus });
    logActivity({ action: 'TOGGLE_CLIENT_STATUS', module: 'clients', detail: `Changed status of client ${client.name} to ${newStatus}` });
  };

  const handleDeleteClient = async () => {
    if (!clientToDelete) return;
    setIsDeletingClient(true);
    try {
      const taskQuery = query(collection(db, 'tasks'), where('clientId', '==', clientToDelete.id));
      const taskSnapshot = await getDocs(taskQuery);
      
      const batch = writeBatch(db);
      batch.delete(doc(db, 'clients', clientToDelete.id));
      taskSnapshot.forEach(taskDoc => {
        batch.delete(doc(db, 'tasks', taskDoc.id));
      });
      
      await batch.commit();
      
      setActiveClient(null);
      logActivity({ action: 'DELETE_CLIENT', module: 'clients', detail: `Deleted client and associated tasks: ${clientToDelete.name}` });
    } catch (err) {
      console.error(err);
    } finally {
      setIsDeletingClient(false);
      setClientToDelete(null);
    }
  };

  // --- PACKAGE MANAGEMENT ---
  const handleSavePackage = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const cleanedPackage = {
        ...packageForm,
        services: packageForm.services.filter(s => s.name.trim() !== ''),
        workflows: packageForm.workflows.filter(w => w.taskName.trim() !== '')
      };
      if (editingPackageId) {
        await updateDoc(doc(db, 'system_packages', editingPackageId), cleanedPackage);
        logActivity({ action: 'UPDATE_PACKAGE', module: 'clients', detail: `Updated package: ${cleanedPackage.name}` });
      } else {
        await addDoc(collection(db, 'system_packages'), cleanedPackage);
        logActivity({ action: 'CREATE_PACKAGE', module: 'clients', detail: `Created package: ${cleanedPackage.name}` });
        sendNotification({
          title: 'New Package Created',
          body: `Package "${cleanedPackage.name}" is now available.`,
          module: 'clients',
          targetUid: 'admin',
          type: 'info'
        });
      }
      setIsPackageModalOpen(false);
    } catch (err) {}
    setLoading(false);
  };

  const handleDeletePackage = async (id) => {
    if (await confirm("Delete this agency package?")) await deleteDoc(doc(db, 'system_packages', id));
  };

  const handleApplyPackageToClient = async (e) => {
    e.preventDefault();
    if (!selectedPackageToAssign) return;
    setLoading(true);
    try {
      const batch = writeBatch(db);
      const pkg = packages.find(p => p.id === selectedPackageToAssign);
      if (pkg.services) {
        pkg.services.forEach(svc => {
          const svcRef = doc(collection(db, `clients/${activeClient.id}/services`));
          const cadence = svc.cadence || 'monthly';
          batch.set(svcRef, {
            name: svc.name,
            quantity: svc.quantity,
            prioritySeq: svc.prioritySeq,
            cadence,
            templateId: svc.templateId || inferTemplateId(svc.name),
            isAddOn: false,
          });
          // One-time services keep flat task behavior; monthly services are scheduled by Delivery OS
          if (cadence === 'one_time') {
            for(let i = 0; i < svc.quantity; i++) {
              const taskRef = doc(collection(db, 'tasks'));
              batch.set(taskRef, {
                type: 'service_task',
                clientId: activeClient.id,
                clientName: activeClient.name,
                serviceId: svcRef.id,
                serviceName: svc.name,
                sequence: i + 1,
                status: 'To Do',
                assigneeId: null,
                priority: 'Medium',
                createdAt: Date.now()
              });
            }
          }
        });
      }
      if (pkg.workflows) {
        pkg.workflows.forEach(wf => {
          const wfRef = doc(collection(db, `clients/${activeClient.id}/workflows`));
          batch.set(wfRef, { taskName: wf.taskName, isDone: false });
          // ENGINE MERGE: Add to global tasks as workflow_task
          const taskRef = doc(collection(db, 'tasks'));
          batch.set(taskRef, {
            type: 'workflow_task',
            clientId: activeClient.id,
            clientName: activeClient.name,
            workflowId: wfRef.id,
            taskName: wf.taskName,
            status: 'To Do',
            assigneeId: null,
            priority: 'Low',
            createdAt: Date.now()
          });
        });
      }
      await batch.commit();
      generateMonthlyCycle(formatCycle(new Date())).catch(() => {});

      logActivity({ action: 'APPLY_PACKAGE', module: 'clients', detail: `Applied package ${pkg.name} to client ${activeClient.name}` });
      sendNotification({
        title: 'Package Applied',
        body: `Package "${pkg.name}" was applied to client "${activeClient.name}".`,
        module: 'clients',
        targetUid: 'admin',
        type: 'info'
      });
      
      setIsAssignPackageModalOpen(false);
      setSelectedPackageToAssign(null);
    } catch(err) {}
    setLoading(false);
  };

  // --- CUSTOM SERVICES (BULK & EDIT) ---
  const handleSaveCustomService = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (editingServiceId) {
        const edited = serviceForms[0];
        const cleanStages = Array.isArray(edited.customStages) && edited.customStages.length > 0
          ? edited.customStages.filter((st) => st.label && st.label.trim() !== '')
          : null;
        await updateDoc(doc(db, `clients/${activeClient.id}/services`, editingServiceId), {
          name: edited.name.trim(),
          quantity: edited.quantity,
          cadence: edited.cadence || 'monthly',
          templateId: edited.templateId || inferTemplateId(edited.name, adminWorkflows),
          isAddOn: Boolean(edited.isAddOn),
          ...(cleanStages ? { customStages: cleanStages } : {}),
        });
        const curCycle = formatCycle(new Date());
        syncEditedServiceDeliverables(
          activeClient.id,
          editingServiceId,
          { name: edited.name.trim(), isAddOn: Boolean(edited.isAddOn) },
          curCycle
        ).catch(() => {});
        generateMonthlyCycle(curCycle).catch(() => {});
      } else {
        const batch = writeBatch(db);
        const validServices = serviceForms.filter(s => s.name.trim() !== '');
        validServices.forEach((svc, idx) => {
          const docRef = doc(collection(db, `clients/${activeClient.id}/services`));
          
          const parsedQty = parseInt(svc.quantity, 10);
          const loopCount = isNaN(parsedQty) || parsedQty <= 0 ? 1 : parsedQty;

          const cadence = svc.cadence || 'monthly';
          const customStages = Array.isArray(svc.customStages) && svc.customStages.length > 0
            ? svc.customStages.filter((st) => st.label && st.label.trim() !== '')
            : null;
          batch.set(docRef, {
            name: svc.name.trim(),
            quantity: svc.quantity,
            prioritySeq: clientServices.length + idx + 1,
            cadence,
            templateId: svc.templateId || inferTemplateId(svc.name, adminWorkflows),
            isAddOn: Boolean(svc.isAddOn),
            ...(customStages ? { customStages } : {}),
          });
          if (cadence === 'one_time') {
            for(let i = 0; i < loopCount; i++) {
              const taskRef = doc(collection(db, 'tasks'));
              batch.set(taskRef, {
                type: 'service_task',
                clientId: activeClient.id,
                clientName: activeClient.name,
                serviceId: docRef.id,
                serviceName: svc.name,
                sequence: i + 1,
                status: 'To Do',
                assigneeId: null,
                priority: 'Medium',
                createdAt: Date.now()
              });
            }
          }
        });
        await batch.commit();
        generateMonthlyCycle(formatCycle(new Date())).catch(() => {});
      }
      setIsServiceModalOpen(false);
    } catch (err) {}
    setLoading(false);
  };

  // --- CUSTOM WORKFLOWS (BULK & EDIT) ---
  const handleSaveCustomWorkflow = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (editingWorkflowId) {
        await updateDoc(doc(db, `clients/${activeClient.id}/workflows`, editingWorkflowId), { taskName: workflowForms[0].taskName });
      } else {
        const batch = writeBatch(db);
        const validWorkflows = workflowForms.filter(w => w.taskName.trim() !== '');
        validWorkflows.forEach(wf => {
          const docRef = doc(collection(db, `clients/${activeClient.id}/workflows`));
          batch.set(docRef, { taskName: wf.taskName, isDone: false });
          // ENGINE MERGE: Also send to global tasks
          const taskRef = doc(collection(db, 'tasks'));
          batch.set(taskRef, {
            type: 'workflow_task',
            clientId: activeClient.id,
            clientName: activeClient.name,
            workflowId: docRef.id,
            taskName: wf.taskName,
            status: 'To Do',
            assigneeId: null,
            priority: 'Low',
            createdAt: Date.now()
          });
        });
        await batch.commit();
      }
      setIsWorkflowModalOpen(false);
    } catch (err) {}
    setLoading(false);
  };


  // --- RENDERING VIEWS ---
  if (!isMobile && activeClient) {
    const completedWorkflows = clientWorkflows.filter(w => w.isDone).length;
    const progressPercent = clientWorkflows.length === 0 ? 0 : Math.round((completedWorkflows / clientWorkflows.length) * 100);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '24px', overflowY: 'auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', background: 'var(--bg-matte)', padding: '24px', borderRadius: '16px', border: '1px solid var(--glass-border)' }}>
          <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'stretch' : 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
              <button onClick={() => setActiveClient(null)} style={{ background: 'white', border: 'none', padding: '8px', borderRadius: '12px', cursor: 'pointer', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}><ChevronLeft size={20} /></button>
              <div>
                <h2 style={{ fontSize: '28px', fontWeight: 800, margin: '0 0 8px 0' }}>{activeClient.name}</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Started: {activeClient.startDate}</span>
                  <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>•</span>
                  <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>Duration: {activeClient.durationMonths} Mo.</span>
                  <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>•</span>
                  <span style={{ fontSize: '12px', fontWeight: 600, padding: '2px 8px', borderRadius: '12px', background: activeClient.status === 'Active' ? 'rgba(52,211,153,0.1)' : 'rgba(239,68,68,0.1)', color: activeClient.status === 'Active' ? '#10b981' : '#ef4444' }}>{activeClient.status}</span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', flexDirection: isMobile ? 'column' : 'row', width: isMobile ? '100%' : 'auto', marginTop: isMobile ? '16px' : '0' }}>
              <button onClick={() => { setIsAssignPackageModalOpen(true); setSelectedPackageToAssign(null); }} style={{ background: 'var(--color-ocean-blue)', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'center', boxShadow: '0 8px 16px rgba(0,102,204,0.3)' }}><PackageOpen size={16} /> Import Package</button>
              <button onClick={() => { setClientForm({...defaultClientForm, ...activeClient, customFields: activeClient.customFields || []}); setEditingClientId(activeClient.id); setIsClientModalOpen(true); }} style={{ background: 'transparent', border: '1px solid var(--color-ocean-blue)', color: 'var(--color-ocean-blue)', padding: '10px 16px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', gap: '6px', alignItems: 'center', justifyContent: 'center' }}><Edit size={16} /> Edit Client</button>
            </div>
          </div>
          
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', paddingTop: '16px', borderTop: '1px solid var(--glass-border)' }}>
             {activeClient.email && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}><Mail size={16} color="var(--text-secondary)"/> {activeClient.email}</div>}
             {activeClient.phone && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}><Phone size={16} color="var(--text-secondary)"/> {activeClient.phone}</div>}
             {activeClient.website && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}><Globe size={16} color="var(--text-secondary)"/> <a href={activeClient.website.startsWith('http') ? activeClient.website : `https://${activeClient.website}`} target="_blank" rel="noreferrer" style={{color: 'var(--color-ocean-blue)'}}>{activeClient.website}</a></div>}
             {activeClient.customFields && activeClient.customFields.map((field, idx) => (
               <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}><Info size={16} color="var(--text-secondary)"/> <strong>{field.label}:</strong> {field.value}</div>
             ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '24px', flex: 1, minHeight: isMobile ? 'auto' : 0 }}>
          {/* Services */}
          <div className="matte-3d-inset" style={{ flex: 1, padding: '24px', borderRadius: '24px', display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><Briefcase size={18} color="var(--color-deep-orange)"/> Assigned Services</h3>
              <button onClick={() => { setServiceForms([{name:'', quantity:1, prioritySeq:1}]); setEditingServiceId(null); setIsServiceModalOpen(true); }} style={{ background: 'var(--color-deep-orange)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>+ Custom Service</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {clientServices.map(service => (
                <div key={service.id} className="matte-3d" style={{ padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'white' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '1px' }}>Seq: {service.prioritySeq}</div>
                      <h4 style={{ margin: 0, fontSize: '15px' }}>{service.name}</h4>
                    </div>
                    <div style={{ background: 'rgba(255,87,34,0.1)', color: 'var(--color-deep-orange)', padding: '4px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600 }}>Qty: {service.quantity}</div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', borderTop: '1px solid var(--glass-border)', paddingTop: '10px' }}>
                    <button onClick={() => { setServiceForms([service]); setEditingServiceId(service.id); setIsServiceModalOpen(true); }} style={{ background: 'none', border: 'none', color: 'var(--color-ocean-blue)', fontSize: '12px', cursor: 'pointer' }}>Edit</button>
                    <button onClick={async () => { if(await confirm("Remove service?")) deleteDoc(doc(db, `clients/${activeClient.id}/services`, service.id)) }} style={{ background: 'none', border: 'none', color: 'red', fontSize: '12px', cursor: 'pointer' }}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Workflows */}
          <div className="matte-3d-inset" style={{ flex: 1, padding: '24px', borderRadius: '24px', display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><Target size={18} color="var(--color-ocean-blue)"/> Workflow Tasks</h3>
              <button onClick={() => { setWorkflowForms([{taskName:''}]); setEditingWorkflowId(null); setIsWorkflowModalOpen(true); }} style={{ background: 'transparent', border: '1px solid var(--color-ocean-blue)', color: 'var(--color-ocean-blue)', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>+ Custom Task</button>
            </div>
            <div style={{ background: 'white', borderRadius: '12px', padding: '16px', boxShadow: '0 4px 10px rgba(0,0,0,0.03)' }}>
              <div style={{ width: '100%', height: '8px', background: 'rgba(0,0,0,0.05)', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${progressPercent}%`, height: '100%', background: 'var(--color-ocean-blue)', transition: 'width 0.4s ease' }}></div>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {clientWorkflows.map(task => (
                <div key={task.id} className="matte-3d" style={{ padding: '12px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '12px', background: 'white' }}>
                  <div onClick={() => updateDoc(doc(db, `clients/${activeClient.id}/workflows`, task.id), {isDone: !task.isDone})} style={{ width: '22px', height: '22px', borderRadius: '6px', border: `2px solid ${task.isDone ? 'var(--color-ocean-blue)' : 'var(--text-secondary)'}`, background: task.isDone ? 'var(--color-ocean-blue)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                    {task.isDone && <Check size={14} color="white" />}
                  </div>
                  <span style={{ fontSize: '14px', flex: 1, textDecoration: task.isDone ? 'line-through' : 'none', color: task.isDone ? 'var(--text-secondary)' : 'var(--text-primary)' }}>{task.taskName}</span>
                  <div style={{ display: 'flex', gap: '8px', opacity: 0.5 }}>
                    <Edit size={14} style={{ cursor: 'pointer' }} onClick={() => { setWorkflowForms([{taskName: task.taskName}]); setEditingWorkflowId(task.id); setIsWorkflowModalOpen(true); }} />
                    <Trash2 size={14} style={{ cursor: 'pointer', color: 'red' }} onClick={() => deleteDoc(doc(db, `clients/${activeClient.id}/workflows`, task.id))} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* MODALS IN ACTIVE CLIENT VIEW */}
        {isAssignPackageModalOpen && (
          <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
            <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '450px', background: 'white', padding: '30px', borderRadius: isMobile ? '24px 24px 0 0' : '24px' }}>
              <h3 style={{ margin: '0 0 24px 0', fontSize: '20px' }}>Apply Full Package</h3>
              <form onSubmit={handleApplyPackageToClient} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <select required onChange={(e) => setSelectedPackageToAssign(e.target.value)} className="matte-3d-inset" style={{ padding: '12px', border: 'none', borderRadius: '12px', width: '100%' }}>
                  <option value="">-- Select Agency Package --</option>
                  {packages.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <div style={{ display: 'flex', gap: '12px', marginTop: '16px' }}>
                  <button type="submit" disabled={loading || !selectedPackageToAssign} style={{ flex: 1, padding: '12px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Apply Package</button>
                  <button type="button" onClick={() => setIsAssignPackageModalOpen(false)} style={{ flex: 1, background: 'transparent', border: '1px solid var(--glass-border)', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}
        
        {/* Bulk Custom Service Modal (Fixed Height Layout) */}
        {isServiceModalOpen && (
          <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
            <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '550px', height: isMobile ? '85vh' : '65vh', display: 'flex', flexDirection: 'column', background: 'white', padding: '30px', borderRadius: isMobile ? '24px 24px 0 0' : '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h3 style={{ margin: 0, fontSize: '20px' }}>{editingServiceId ? 'Edit Service' : 'Add Custom Services'}</h3>
                {!editingServiceId && <button type="button" onClick={() => setServiceForms([...serviceForms, {name:'', quantity:'1', prioritySeq:1}])} style={{ background: 'var(--color-ocean-blue)', border: 'none', color: 'white', padding: '8px 16px', borderRadius: '8px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}><Plus size={14}/> Add Row</button>}
              </div>
              <form onSubmit={handleSaveCustomService} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', paddingRight: '8px' }}>
                  {serviceForms.map((svc, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <input type="text" placeholder="Service Name" required value={svc.name} onChange={e => { const newArr = serviceForms.map((item, i) => i === idx ? {...item, name: e.target.value} : item); setServiceForms(newArr); }} className="matte-3d-inset" style={{ flex: 2, padding: '12px', border: 'none', borderRadius: '12px', fontSize: '14px' }} />
                      <input type="text" placeholder="Qty (e.g. 5, Fixed, N/A)" required value={svc.quantity} onChange={e => { const newArr = serviceForms.map((item, i) => i === idx ? {...item, quantity: e.target.value} : item); setServiceForms(newArr); }} className="matte-3d-inset" style={{ width: '160px', padding: '12px', border: 'none', borderRadius: '12px', fontSize: '14px' }} />
                      {!editingServiceId && <button type="button" onClick={() => { setServiceForms(serviceForms.filter((_, i) => i !== idx)); }} style={{ background: 'rgba(239,68,68,0.1)', border: 'none', padding: '10px', borderRadius: '10px', color: '#ef4444', cursor: 'pointer' }}><X size={18}/></button>}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '12px', paddingTop: '20px', borderTop: '1px solid var(--glass-border)' }}>
                  <button type="submit" disabled={loading} style={{ flex: 1, padding: '14px', background: 'var(--color-deep-orange)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>{loading ? 'Saving...' : 'Save Services'}</button>
                  <button type="button" onClick={() => setIsServiceModalOpen(false)} style={{ flex: 1, background: 'transparent', border: '1px solid var(--glass-border)', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Bulk Custom Workflow Modal (Fixed Height Layout) */}
        {isWorkflowModalOpen && (
          <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
            <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '550px', height: isMobile ? '85vh' : '65vh', display: 'flex', flexDirection: 'column', background: 'white', padding: '30px', borderRadius: isMobile ? '24px 24px 0 0' : '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h3 style={{ margin: 0, fontSize: '20px' }}>{editingWorkflowId ? 'Edit Task' : 'Add Workflow Tasks'}</h3>
                {!editingWorkflowId && <button type="button" onClick={() => setWorkflowForms([...workflowForms, {taskName:''}])} style={{ background: 'var(--color-ocean-blue)', border: 'none', color: 'white', padding: '8px 16px', borderRadius: '8px', fontWeight: 600, fontSize: '13px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}><Plus size={14}/> Add Row</button>}
              </div>
              <form onSubmit={handleSaveCustomWorkflow} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', paddingRight: '8px' }}>
                  {workflowForms.map((wf, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      <input type="text" placeholder="Task description..." required value={wf.taskName} onChange={e => { const newArr = workflowForms.map((item, i) => i === idx ? {...item, taskName: e.target.value} : item); setWorkflowForms(newArr); }} className="matte-3d-inset" style={{ flex: 1, padding: '12px', border: 'none', borderRadius: '12px', fontSize: '14px' }} />
                      {!editingWorkflowId && <button type="button" onClick={() => { setWorkflowForms(workflowForms.filter((_, i) => i !== idx)); }} style={{ background: 'rgba(239,68,68,0.1)', border: 'none', padding: '10px', borderRadius: '10px', color: '#ef4444', cursor: 'pointer' }}><X size={18}/></button>}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '12px', paddingTop: '20px', borderTop: '1px solid var(--glass-border)' }}>
                  <button type="submit" disabled={loading} style={{ flex: 1, padding: '14px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>{loading ? 'Saving...' : 'Save Tasks'}</button>
                  <button type="button" onClick={() => setIsWorkflowModalOpen(false)} style={{ flex: 1, background: 'transparent', border: '1px solid var(--glass-border)', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── MOBILE RENDER ──────────────────────────────────────────────
  if (isMobile) {
    // Active client detail view — Google Material 3 Intelligent UI
    if (activeClient) {
      const initials = String(activeClient.name || 'CL')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'CL';
      const isClosedClient = activeClient.status === 'Closed' || activeClient.status === 'Dead';
      const durationNum = parseInt(activeClient.durationMonths, 10) || 0;
      const durationLabel = durationNum > 0 ? `${durationNum} ${durationNum === 1 ? 'month' : 'months'}` : 'Flexible';
      const cleanWebsiteHost = (() => {
        if (!activeClient.website) return '';
        try {
          const u = new URL(activeClient.website.startsWith('http') ? activeClient.website : `https://${activeClient.website}`);
          return u.hostname.replace(/^www\./, '');
        } catch {
          return String(activeClient.website).replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        }
      })();
      const websiteHref = activeClient.website
        ? (activeClient.website.startsWith('http') ? activeClient.website : `https://${activeClient.website}`)
        : '';

      // Live delivery intelligence across all services for current cycle
      const totalPlannedQty = clientServices.reduce((acc, s) => {
        const qtyNum = Math.max(1, parseInt(s.quantity, 10) || 1);
        const matching = clientDeliverables.filter(
          (d) => d.serviceId === s.id || String(d.serviceName || '').toLowerCase() === String(s.name || '').toLowerCase()
        );
        return acc + Math.max(qtyNum, matching.length);
      }, 0);
      const totalDeliveredQty = clientServices.reduce((acc, s) => {
        const matching = clientDeliverables.filter(
          (d) => d.serviceId === s.id || String(d.serviceName || '').toLowerCase() === String(s.name || '').toLowerCase()
        );
        return acc + matching.filter((d) => d.status === 'published').length;
      }, 0);
      const overallPct = totalPlannedQty > 0 ? Math.min(100, Math.round((totalDeliveredQty / totalPlannedQty) * 100)) : 0;
      const packageCount = clientServices.filter((s) => !s.isAddOn).length;
      const extraCount = clientServices.filter((s) => Boolean(s.isAddOn)).length;

      const clientActionItems = [
        {
          id: 'import-pkg',
          label: 'Import Package',
          icon: <PackageOpen size={17} />,
          color: '#1A73E8',
          onClick: () => { setIsAssignPackageModalOpen(true); setSelectedPackageToAssign(null); },
        },
        {
          id: 'edit-client',
          label: 'Edit Client',
          icon: <Edit size={17} />,
          color: '#0F172A',
          onClick: () => {
            setClientForm({ ...defaultClientForm, ...activeClient, customFields: activeClient.customFields || [] });
            setEditingClientId(activeClient.id);
            setIsClientModalOpen(true);
          },
        },
        isClosedClient
          ? {
              id: 'reopen-client',
              label: 'Reopen Client',
              icon: <RotateCcw size={17} />,
              color: '#059669',
              onClick: async () => {
                await updateDoc(doc(db, 'clients', activeClient.id), { status: 'Active', reopenedAt: Date.now() });
                setActiveClient({ ...activeClient, status: 'Active' });
              },
            }
          : {
              id: 'close-client',
              label: 'Close Client',
              icon: <Archive size={17} />,
              color: '#D97706',
              onClick: () => { setCloseReason(''); setCloseModalClient(activeClient); },
            },
        {
          id: 'delete-client',
          label: 'Delete Client',
          icon: <Trash2 size={17} />,
          color: '#DC2626',
          onClick: () => setClientToDelete(activeClient),
        },
      ];

      return (
        <div
          className="mob-page mob-page--flex-shell"
          style={{
            background: '#F4F7FB',
            paddingBottom: 0,
            height: 'calc(100dvh - 118px)',
            minHeight: 'calc(100dvh - 118px)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            margin: '-8px -8px 0',
          }}
        >
          {/* Compact Google M3 Top Context Bar */}
          <div style={{
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: '#FFFFFF',
            flexShrink: 0,
            borderBottom: '1px solid rgba(15,23,42,0.06)',
          }}>
            <button
              type="button"
              onClick={() => { setActiveClient(null); setClientDetailTab('overview'); }}
              aria-label="Back to Clients"
              style={{
                width: 34,
                height: 34,
                borderRadius: 11,
                border: 'none',
                background: '#F1F5F9',
                color: '#0F172A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <ChevronLeft size={19} />
            </button>
            <div style={{
              width: 36,
              height: 36,
              borderRadius: 12,
              background: isClosedClient
                ? 'linear-gradient(135deg, #94A3B8, #64748B)'
                : 'linear-gradient(135deg, #1A73E8, #4285F4)',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13.5,
              fontWeight: 800,
              letterSpacing: '0.02em',
              flexShrink: 0,
              boxShadow: '0 2px 8px rgba(26,115,232,0.22)',
            }}>
              {initials}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15.5, fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: '-0.01em' }}>
                {activeClient.name}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 1 }}>
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontSize: 11,
                  fontWeight: 700,
                  color: isClosedClient ? '#DC2626' : '#059669',
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: isClosedClient ? '#DC2626' : '#10B981' }} />
                  {activeClient.status || 'Active'}
                </span>
                {activeClient.startDate && (
                  <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>
                    · {activeClient.startDate}
                  </span>
                )}
              </div>
            </div>
            <HangingActionMenu items={clientActionItems} />
          </div>

          {/* Google M3 Pill Tab Bar: Services | Reports | Work | Roadmap */}
          <div style={{ padding: '8px 14px 10px', background: '#FFFFFF', borderBottom: '1px solid rgba(15,23,42,0.06)', flexShrink: 0 }}>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 4,
              background: '#EEF2F8',
              padding: 4,
              borderRadius: 14,
            }}>
              {[
                { key: 'overview', label: `Services`, count: clientServices.length },
                { key: 'reports', label: 'Reports' },
                { key: 'tasks', label: 'Work' },
                { key: 'roadmap', label: 'Roadmap' },
              ].map((t) => {
                const isActive = clientDetailTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setClientDetailTab(t.key)}
                    style={{
                      border: 'none',
                      borderRadius: 10,
                      padding: '7px 4px',
                      fontSize: 12,
                      fontWeight: isActive ? 800 : 600,
                      background: isActive ? '#FFFFFF' : 'transparent',
                      color: isActive ? '#1A73E8' : '#475569',
                      boxShadow: isActive ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                  >
                    <span>{t.label}</span>
                    {typeof t.count === 'number' && t.count > 0 && (
                      <span style={{
                        fontSize: 10,
                        fontWeight: 800,
                        padding: '1px 5px',
                        borderRadius: 999,
                        background: isActive ? 'rgba(26,115,232,0.12)' : 'rgba(15,23,42,0.08)',
                        color: isActive ? '#1A73E8' : '#475569',
                      }}>
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {clientDetailTab === 'reports' ? (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: 'calc(92px + env(safe-area-inset-bottom, 0px))' }}>
              <ClientMonthlyReportPanel
                client={activeClient}
                services={clientServices}
                onClientUpdated={(updated) => setActiveClient(updated)}
              />
            </div>
          ) : clientDetailTab === 'tasks' ? (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', paddingBottom: 'calc(92px + env(safe-area-inset-bottom, 0px))' }}>
              <ClientAllTasksPanel client={activeClient} users={teamUsers} />
            </div>
          ) : clientDetailTab === 'roadmap' ? (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '10px 10px calc(92px + env(safe-area-inset-bottom, 0px))' }}>
              <DeliveryHub embedded initialTab="roadmaps" lockedClientId={activeClient.id} />
            </div>
          ) : (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: '12px 12px calc(92px + env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {isClosedClient && (
              <div style={{ padding: '12px 14px', borderRadius: 16, background: '#FEF2F2', border: '1px solid #FECACA', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#DC2626', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Closed Client Record
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: '#7F1D1D', marginTop: 2 }}>
                    {activeClient.closedAt ? new Date(activeClient.closedAt).toLocaleDateString() : 'Archived'}
                    {activeClient.closedReason ? ` · ${activeClient.closedReason}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await updateDoc(doc(db, 'clients', activeClient.id), { status: 'Active', reopenedAt: Date.now() });
                    setActiveClient({ ...activeClient, status: 'Active' });
                  }}
                  style={{ border: 'none', borderRadius: 10, background: '#059669', color: '#FFFFFF', fontSize: 12, fontWeight: 700, padding: '7px 12px', cursor: 'pointer', flexShrink: 0 }}
                >
                  Reopen
                </button>
              </div>
            )}

            {/* Intelligent Client Health & Context Card (Google M3 Tonal Surface) */}
            <div style={{
              background: '#FFFFFF',
              borderRadius: 20,
              padding: '14px 15px',
              border: '1px solid rgba(15,23,42,0.06)',
              boxShadow: '0 2px 10px rgba(15,23,42,0.04)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}>
              {/* 3-Metric Intelligence Strip */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                <div
                  onClick={() => setClientDetailTab('reports')}
                  style={{ background: '#F0F6FF', borderRadius: 14, padding: '10px 10px', cursor: 'pointer' }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>This Month</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: '#1A73E8', marginTop: 2, letterSpacing: '-0.02em' }}>
                    {totalDeliveredQty}<span style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>/{totalPlannedQty}</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 999, background: 'rgba(26,115,232,0.16)', marginTop: 6, overflow: 'hidden' }}>
                    <div style={{ width: `${overallPct}%`, height: '100%', background: '#1A73E8', borderRadius: 999 }} />
                  </div>
                </div>

                <div style={{ background: '#F8FAFC', borderRadius: 14, padding: '10px 10px' }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>Services</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', marginTop: 2, letterSpacing: '-0.02em' }}>
                    {clientServices.length}
                  </div>
                  <div style={{ fontSize: 10.5, fontWeight: 600, color: '#64748B', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {packageCount} pkg · {extraCount} extra
                  </div>
                </div>

                <div
                  onClick={() => setClientDetailTab('reports')}
                  style={{ background: '#F0FDF4', borderRadius: 14, padding: '10px 10px', cursor: 'pointer' }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569' }}>Contract</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#059669', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {durationLabel}
                  </div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#059669', marginTop: 3 }}>
                    Cycle &amp; Renew →
                  </div>
                </div>
              </div>

              {/* Clean Quick-Contact Chips (No Raw Overflowing URLs!) */}
              {(cleanWebsiteHost || activeClient.phone || activeClient.email) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                  {cleanWebsiteHost && (
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 11px',
                        borderRadius: 999,
                        background: '#F1F5F9',
                        color: '#1A73E8',
                        fontSize: 12,
                        fontWeight: 700,
                        textDecoration: 'none',
                        maxWidth: '100%',
                      }}
                    >
                      <Globe size={13} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cleanWebsiteHost}</span>
                      <ExternalLink size={11} style={{ flexShrink: 0, opacity: 0.7 }} />
                    </a>
                  )}
                  {activeClient.phone && (
                    <a
                      href={`tel:${activeClient.phone}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 11px',
                        borderRadius: 999,
                        background: '#ECFDF5',
                        color: '#047857',
                        fontSize: 12,
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      <Phone size={13} />
                      <span>{activeClient.phone}</span>
                    </a>
                  )}
                  {activeClient.email && (
                    <a
                      href={`mailto:${activeClient.email}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '7px 11px',
                        borderRadius: 999,
                        background: '#EFF6FF',
                        color: '#1D4ED8',
                        fontSize: 12,
                        fontWeight: 700,
                        textDecoration: 'none',
                        maxWidth: '100%',
                      }}
                    >
                      <Mail size={13} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{activeClient.email}</span>
                    </a>
                  )}
                </div>
              )}

              {activeClient.details && (
                <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.45, background: '#F8FAFC', padding: '9px 11px', borderRadius: 12 }}>
                  {activeClient.details}
                </div>
              )}
            </div>

            {/* Services Section Header + Clean Pill Actions */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '2px 2px 0', gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Active Services ({clientServices.length})
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => {
                    setServiceForms([{ name: '', quantity: 1, prioritySeq: clientServices.length + 1, cadence: 'monthly', isAddOn: false }]);
                    setEditingServiceId(null);
                    setExpandedStageIdx(null);
                    setIsServiceModalOpen(true);
                  }}
                  style={{
                    background: '#1A73E8',
                    border: 'none',
                    color: '#FFFFFF',
                    fontSize: 12,
                    fontWeight: 700,
                    padding: '7px 11px',
                    borderRadius: 999,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    boxShadow: '0 2px 6px rgba(26,115,232,0.22)',
                  }}
                >
                  <Plus size={13} /> Package
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setServiceForms([{ name: '', quantity: 1, prioritySeq: clientServices.length + 1, cadence: 'one_time', isAddOn: true }]);
                    setEditingServiceId(null);
                    setExpandedStageIdx(null);
                    setIsServiceModalOpen(true);
                  }}
                  style={{
                    background: '#FFF7ED',
                    border: '1px solid #FDBA74',
                    color: '#C2410C',
                    fontSize: 12,
                    fontWeight: 700,
                    padding: '7px 11px',
                    borderRadius: 999,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Zap size={13} /> Extra
                </button>
              </div>
            </div>

            {clientServices.length === 0 ? (
              <div style={{ padding: '24px 16px', borderRadius: 20, background: '#FFFFFF', textAlign: 'center', color: '#64748B', fontSize: 13.5, border: '1px dashed #CBD5E1' }}>
                No services assigned yet. Tap <strong>+ Package</strong>, <strong>+ Extra</strong>, or <strong>Import Package</strong> below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {clientServices.map((svc) => {
                  const isExtra = Boolean(svc.isAddOn);
                  const qtyNum = Math.max(1, parseInt(svc.quantity, 10) || 1);
                  const matchingDelivs = clientDeliverables.filter(
                    (d) => d.serviceId === svc.id || String(d.serviceName || '').toLowerCase() === String(svc.name || '').toLowerCase()
                  );
                  const doneCount = matchingDelivs.filter((d) => d.status === 'published').length;
                  const totalTracked = Math.max(qtyNum, matchingDelivs.length);
                  const pct = Math.min(100, Math.round((doneCount / totalTracked) * 100));
                  const resolvedWf = resolveTemplateForService({
                    serviceName: svc.name,
                    templateId: svc.templateId,
                    customWorkflows: adminWorkflows,
                  });
                  const stageCount = Array.isArray(svc.customStages) && svc.customStages.length > 0
                    ? svc.customStages.length
                    : (resolvedWf?.stages?.length || 0);
                  const isComplete = doneCount >= totalTracked;

                  return (
                    <div
                      key={svc.id}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: 18,
                        padding: '14px 15px',
                        border: isExtra ? '1px solid #FDBA74' : '1px solid rgba(15,23,42,0.07)',
                        boxShadow: '0 2px 8px rgba(15,23,42,0.04)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {/* Top row: Service name + Qty pill */}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 15.5, fontWeight: 800, color: '#0F172A', letterSpacing: '-0.01em' }}>
                            {svc.name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: isExtra ? '#FFF7ED' : '#EFF6FF',
                              color: isExtra ? '#C2410C' : '#1A73E8',
                            }}>
                              {isExtra ? <Zap size={10} /> : <Box size={10} />}
                              {isExtra ? 'Extra' : 'Package'}
                            </span>
                            <span style={{ fontSize: 11, fontWeight: 600, color: '#64748B' }}>
                              {svc.cadence === 'one_time' ? 'One-Time' : 'Monthly'} · {stageCount} {stageCount === 1 ? 'step' : 'steps'}
                            </span>
                          </div>
                        </div>

                        <div style={{
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: isComplete ? '#ECFDF5' : '#F1F5F9',
                          color: isComplete ? '#059669' : '#0F172A',
                          fontSize: 12,
                          fontWeight: 800,
                          flexShrink: 0,
                        }}>
                          {doneCount}/{totalTracked}
                        </div>
                      </div>

                      {/* Clean Google M3 Progress Track */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ height: 6, borderRadius: 999, background: '#EEF2F8', overflow: 'hidden' }}>
                          <div style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: isComplete ? '#10B981' : isExtra ? '#F97316' : '#1A73E8',
                            borderRadius: 999,
                            transition: 'width 0.3s ease',
                          }} />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: '#64748B', fontWeight: 600 }}>
                          <span>{isComplete ? 'All delivered this month' : `${totalTracked - doneCount} remaining this month`}</span>
                          <span>{pct}%</span>
                        </div>
                      </div>

                      {/* Clean Bottom Action Strip inside card */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: 6, borderTop: '1px solid #F1F5F9' }}>
                        {!isExtra && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setClientDetailTab('reports');
                            }}
                            style={{
                              background: '#FFF7ED',
                              border: 'none',
                              color: '#C2410C',
                              cursor: 'pointer',
                              fontSize: 12,
                              fontWeight: 700,
                              padding: '6px 10px',
                              borderRadius: 10,
                              marginRight: 'auto',
                            }}
                          >
                            + Extra Qty
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setServiceForms([{ ...svc, isAddOn: Boolean(svc.isAddOn), cadence: svc.cadence || 'monthly' }]);
                            setEditingServiceId(svc.id);
                            setExpandedStageIdx(null);
                            setIsServiceModalOpen(true);
                          }}
                          style={{ background: '#F1F5F9', border: 'none', color: '#0F172A', cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '6px 12px', borderRadius: 10 }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (await confirm(`Remove "${svc.name}"?`)) {
                              await deleteDoc(doc(db, `clients/${activeClient.id}/services`, svc.id));
                              cleanupRemovedServiceDeliverables(activeClient.id, svc.id, formatCycle(new Date())).catch(() => {});
                            }
                          }}
                          style={{ background: '#FEF2F2', border: 'none', color: '#DC2626', cursor: 'pointer', fontSize: 12, fontWeight: 700, padding: '6px 10px', borderRadius: 10 }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Inline Quick Action Card (Inside Scroll Flow — Never Overlaps Content!) */}
            <button
              type="button"
              onClick={() => { setIsAssignPackageModalOpen(true); setSelectedPackageToAssign(null); }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                padding: '13px 16px',
                borderRadius: 16,
                border: '1.5px dashed rgba(26,115,232,0.35)',
                background: 'rgba(26,115,232,0.06)',
                color: '#1A73E8',
                fontSize: 13.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              <PackageOpen size={17} /> Import Package Template
            </button>
          </div>
          )}

          {/* Close Client Sheet (Native Drag-to-Close, No × Button) */}
          <MobileBottomSheet
            open={Boolean(closeModalClient)}
            onClose={() => setCloseModalClient(null)}
            disabled={isClosingClient}
            maxWidth="500px"
            background="#FFFFFF"
            header={<div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>Close Client</div>}
          >
            {closeModalClient && (
              <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))' }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#0F172A', marginBottom: 6 }}>
                  Move "{closeModalClient.name}" to Closed Clients?
                </div>
                <div style={{ fontSize: 13, color: '#64748B', marginBottom: 12 }}>
                  All contact details, notes, and service history will stay saved safely in the Closed tab.
                </div>
                <textarea
                  value={closeReason}
                  onChange={e => setCloseReason(e.target.value)}
                  placeholder="Reason or final handover note (optional)…"
                  rows={3}
                  style={{ width: '100%', boxSizing: 'border-box', borderRadius: 12, border: '1px solid rgba(15,23,42,0.12)', background: '#F8FAFC', padding: '10px 12px', fontSize: 14, outline: 'none', marginBottom: 14 }}
                />
                <button
                  type="button"
                  disabled={isClosingClient}
                  className="mob-btn"
                  style={{ background: '#D97706', color: '#FFFFFF', width: '100%' }}
                  onClick={async () => {
                    setIsClosingClient(true);
                    try {
                      const closedAt = Date.now();
                      await updateDoc(doc(db, 'clients', closeModalClient.id), {
                        status: 'Closed',
                        closedAt,
                        closedReason: closeReason.trim(),
                      });
                      setActiveClient({ ...closeModalClient, status: 'Closed', closedAt, closedReason: closeReason.trim() });
                      logActivity({ action: 'CLOSE_CLIENT', module: 'clients', detail: `Closed client ${closeModalClient.name}` });
                      setCloseModalClient(null);
                    } finally {
                      setIsClosingClient(false);
                    }
                  }}
                >
                  {isClosingClient ? 'Closing…' : 'Confirm & Save to Closed Clients'}
                </button>
              </div>
            )}
          </MobileBottomSheet>

          {/* Import Package Sheet (Native Drag-to-Close, No × Button) */}
          <MobileBottomSheet
            open={isAssignPackageModalOpen}
            onClose={() => setIsAssignPackageModalOpen(false)}
            disabled={loading}
            maxWidth="500px"
            header={<div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>Import Master Package</div>}
          >
            <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px', border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>Select Package</div>
                <select value={selectedPackageToAssign || ''} onChange={e => setSelectedPackageToAssign(e.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '11px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14.5px', fontWeight: 700 }}>
                  <option value="">— Choose Master Package —</option>
                  {packages.map(p => <option key={p.id} value={p.id}>{p.name} ({p.services?.length || 0} services)</option>)}
                </select>
              </div>
              <button
                type="button"
                onClick={handleApplyPackageToClient}
                disabled={loading || !selectedPackageToAssign}
                style={{ width: '100%', padding: '14px', borderRadius: '13px', border: 'none', background: !selectedPackageToAssign ? '#94A3B8' : '#0066CC', color: '#FFFFFF', fontSize: '15px', fontWeight: 800, cursor: 'pointer' }}
              >
                {loading ? 'Applying...' : 'Apply Package to Client'}
              </button>
            </div>
          </MobileBottomSheet>

          {/* Edit Client Sheet (Native Drag-to-Close, No × Button) */}
          <MobileBottomSheet
            open={isClientModalOpen}
            onClose={() => setIsClientModalOpen(false)}
            disabled={loading}
            maxWidth="520px"
            maxHeight="88dvh"
            header={<div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>{editingClientId ? 'Edit Client' : 'New Client'}</div>}
          >
            <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', border: '1px solid #E2E8F0' }}>
                {[['name', 'Company / Client Name *'], ['phone', 'Phone Number'], ['email', 'Email Address'], ['website', 'Website / Facebook Page']].map(([field, label]) => (
                  <div key={field}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>{label}</div>
                    <input
                      type="text"
                      placeholder={label}
                      value={clientForm[field] || ''}
                      onChange={e => setClientForm({ ...clientForm, [field]: e.target.value })}
                      style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14.5px', fontWeight: 600 }}
                    />
                  </div>
                ))}
                <div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Start Date</div>
                  <input
                    type="date"
                    value={clientForm.startDate || ''}
                    onChange={e => setClientForm({ ...clientForm, startDate: e.target.value })}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14px', fontWeight: 600 }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveClient}
                disabled={loading || !String(clientForm.name || '').trim()}
                style={{ width: '100%', padding: '14px', borderRadius: '13px', border: 'none', background: !String(clientForm.name || '').trim() ? '#94A3B8' : '#0066CC', color: '#FFFFFF', fontSize: '15px', fontWeight: 800, cursor: 'pointer' }}
              >
                {loading ? 'Saving…' : 'Save Client'}
              </button>
            </div>
          </MobileBottomSheet>

          <MobileBottomSheet
            open={isServiceModalOpen}
            onClose={() => setIsServiceModalOpen(false)}
            disabled={loading}
            maxWidth="540px"
            maxHeight="90dvh"
            header={
              <div>
                <div style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>
                  {editingServiceId ? 'Edit Client Service' : 'Add Client Service'}
                </div>
                <div style={{ fontSize: '12px', fontWeight: 500, color: '#64748B' }}>
                  {activeClient?.name} · Package or Extra Service
                </div>
              </div>
            }
          >
            {/* Scrollable Body */}
            <div style={{ padding: '14px 14px calc(32px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {serviceForms.map((svc, idx) => {
                    const resolvedWf = resolveTemplateForService({
                      serviceName: svc.name,
                      templateId: svc.templateId,
                      customWorkflows: adminWorkflows,
                    });
                    const tplId = resolvedWf.id;
                    const stages = Array.isArray(svc.customStages) && svc.customStages.length > 0
                      ? svc.customStages
                      : (resolvedWf.stages || getTemplateById(tplId, adminWorkflows).stages).map((s, si) => ({
                          key: s.key || `stage_${si + 1}`,
                          label: s.label,
                          durationDays: s.durationDays || 1,
                          ownerId: s.defaultOwnerId || s.ownerId || '',
                          needsVerify: Boolean(s.needsVerify),
                        }));
                    const isStageExpanded = expandedStageIdx === idx;
                    const qtyVal = Math.max(1, parseInt(svc.quantity, 10) || 1);

                    const updateSvc = (patch) => {
                      const next = [...serviceForms];
                      next[idx] = { ...next[idx], ...patch };
                      setServiceForms(next);
                    };

                    const pickExistingAgencyService = (svcItem) => {
                      const wf = resolveTemplateForService({
                        serviceName: svcItem.name,
                        customWorkflows: adminWorkflows,
                      });
                      updateSvc({
                        name: svcItem.name,
                        templateId: wf.id,
                        customStages: (wf.stages || []).map((s, si) => ({
                          key: s.key || `stage_${si + 1}`,
                          label: s.label,
                          durationDays: s.durationDays || 1,
                          ownerId: s.defaultOwnerId || s.ownerId || '',
                          needsVerify: Boolean(s.needsVerify),
                        })),
                      });
                    };

                    return (
                      <div key={idx} style={{ background: '#FFFFFF', borderRadius: '18px', padding: '14px', border: '1px solid rgba(15,23,42,0.07)', boxShadow: '0 2px 8px rgba(15,23,42,0.04)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {/* Row header when adding multiple */}
                        {serviceForms.length > 1 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0066CC' }}>Service #{idx + 1}</span>
                            <button
                              type="button"
                              onClick={() => setServiceForms(serviceForms.filter((_, i) => i !== idx))}
                              style={{ border: 'none', background: '#FEF2F2', color: '#DC2626', borderRadius: '8px', padding: '4px 8px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Remove
                            </button>
                          </div>
                        )}

                        {/* 1. Package vs Extra Service Highlight Switcher */}
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>
                            1. Service Type
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: '#F1F5F9', padding: '4px', borderRadius: '12px' }}>
                            <button
                              type="button"
                              onClick={() => updateSvc({ isAddOn: false })}
                              style={{
                                padding: '9px 8px',
                                borderRadius: '9px',
                                border: 'none',
                                background: !svc.isAddOn ? '#FFFFFF' : 'transparent',
                                color: !svc.isAddOn ? '#0066CC' : '#64748B',
                                boxShadow: !svc.isAddOn ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                                fontSize: '12.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              📦 Package Service
                            </button>
                            <button
                              type="button"
                              onClick={() => updateSvc({ isAddOn: true })}
                              style={{
                                padding: '9px 8px',
                                borderRadius: '9px',
                                border: 'none',
                                background: svc.isAddOn ? '#FFFFFF' : 'transparent',
                                color: svc.isAddOn ? '#EA580C' : '#64748B',
                                boxShadow: svc.isAddOn ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
                                fontSize: '12.5px',
                                fontWeight: 800,
                                cursor: 'pointer',
                              }}
                            >
                              ⚡ Extra / Add-On
                            </button>
                          </div>
                        </div>

                        {/* 2. Service Name (Full-Width Free Typing + Quick-Pick Chips) */}
                        <div>
                          <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>
                            2. Service Name (Type Custom or Tap Quick-Pick)
                          </div>
                          <input
                            type="text"
                            placeholder="Type any service name (e.g. Facebook Reels, Logo, SEO)..."
                            value={svc.name || ''}
                            onChange={(e) => {
                              const nextName = e.target.value;
                              const wf = resolveTemplateForService({
                                serviceName: nextName,
                                customWorkflows: adminWorkflows,
                              });
                              updateSvc({
                                name: nextName,
                                templateId: wf.id,
                                customStages: (wf.stages || []).map((s, si) => ({
                                  key: s.key || `stage_${si + 1}`,
                                  label: s.label,
                                  durationDays: s.durationDays || 1,
                                  ownerId: s.defaultOwnerId || s.ownerId || '',
                                  needsVerify: Boolean(s.needsVerify),
                                })),
                              });
                            }}
                            style={{
                              width: '100%',
                              boxSizing: 'border-box',
                              padding: '11px 13px',
                              borderRadius: '11px',
                              border: '1.5px solid #CBD5E1',
                              background: '#F8FAFC',
                              fontSize: '15px',
                              fontWeight: 700,
                              color: '#0F172A',
                              outline: 'none',
                            }}
                          />
                          {agencyServices.length > 0 && (
                            <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', WebkitOverflowScrolling: 'touch', marginTop: '8px', paddingBottom: '2px', scrollbarWidth: 'none' }}>
                              {agencyServices.slice(0, 18).map((agSvc) => {
                                const selected = String(svc.name || '').trim().toLowerCase() === agSvc.key;
                                return (
                                  <button
                                    key={agSvc.key}
                                    type="button"
                                    onClick={() => pickExistingAgencyService(agSvc)}
                                    style={{
                                      flexShrink: 0,
                                      padding: '5px 10px',
                                      borderRadius: '999px',
                                      border: selected ? '1.5px solid #0066CC' : '1px solid #E2E8F0',
                                      background: selected ? '#0066CC' : '#F8FAFC',
                                      color: selected ? '#FFFFFF' : '#334155',
                                      fontSize: '11.5px',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    {agSvc.name}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {/* 3. Quantity Stepper + Frequency Toggle (Zero Truncation!) */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '10px' }}>
                          <div>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>
                              3. Quantity
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #CBD5E1', borderRadius: '11px', background: '#F8FAFC', overflow: 'hidden', height: '42px' }}>
                              <button
                                type="button"
                                onClick={() => updateSvc({ quantity: Math.max(1, qtyVal - 1) })}
                                style={{ width: '38px', height: '100%', border: 'none', background: '#FFFFFF', color: '#0F172A', fontSize: '18px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min="1"
                                value={svc.quantity}
                                onChange={(e) => updateSvc({ quantity: e.target.value })}
                                style={{ flex: 1, minWidth: 0, width: '100%', height: '100%', border: 'none', background: 'transparent', textAlign: 'center', fontSize: '15px', fontWeight: 800, color: '#0F172A', outline: 'none' }}
                              />
                              <button
                                type="button"
                                onClick={() => updateSvc({ quantity: qtyVal + 1 })}
                                style={{ width: '38px', height: '100%', border: 'none', background: '#FFFFFF', color: '#0066CC', fontSize: '18px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                +
                              </button>
                            </div>
                          </div>

                          <div>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '6px' }}>
                              4. Frequency
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', background: '#F1F5F9', padding: '4px', borderRadius: '11px', height: '42px', boxSizing: 'border-box' }}>
                              <button
                                type="button"
                                onClick={() => updateSvc({ cadence: 'monthly' })}
                                style={{
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: (svc.cadence || 'monthly') === 'monthly' ? '#FFFFFF' : 'transparent',
                                  color: (svc.cadence || 'monthly') === 'monthly' ? '#0066CC' : '#64748B',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                Monthly
                              </button>
                              <button
                                type="button"
                                onClick={() => updateSvc({ cadence: 'one_time' })}
                                style={{
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: svc.cadence === 'one_time' ? '#FFFFFF' : 'transparent',
                                  color: svc.cadence === 'one_time' ? '#0066CC' : '#64748B',
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                }}
                              >
                                One-Time
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* 4. Common Stage Flow Selector */}
                        <div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                            <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>
                              5. Step-by-Step Workflow
                            </span>
                            <button
                              type="button"
                              onClick={() => window.dispatchEvent(new CustomEvent('open-service-stage-manager'))}
                              style={{ border: 'none', background: '#F5F3FF', color: '#6D28D9', borderRadius: '7px', padding: '4px 8px', fontSize: '11px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                            >
                              <Settings size={11} /> Edit Flows
                            </button>
                          </div>
                          <select
                            value={tplId}
                            onChange={(e) => {
                              const nextTpl = getTemplateById(e.target.value, adminWorkflows);
                              updateSvc({
                                templateId: e.target.value,
                                customStages: nextTpl.stages.map((s, si) => ({
                                  key: s.key || `stage_${si + 1}`,
                                  label: s.label,
                                  durationDays: s.durationDays || 1,
                                  ownerId: s.defaultOwnerId || s.ownerId || '',
                                  needsVerify: Boolean(s.needsVerify),
                                })),
                              });
                            }}
                            style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: '11px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14px', fontWeight: 700, color: '#0F172A' }}
                          >
                            {(adminWorkflows.length > 0 ? adminWorkflows : DEFAULT_PIPELINE_TEMPLATES).map((t) => (
                              <option key={t.id} value={t.id}>{t.name} ({t.stages?.length || 0} steps)</option>
                            ))}
                          </select>

                          {/* Clean Visual Preview of Steps */}
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '5px', marginTop: '8px' }}>
                            {stages.map((st, sIdx) => (
                              <React.Fragment key={st.key || sIdx}>
                                <span style={{ padding: '4px 8px', borderRadius: '8px', background: '#F1F5F9', color: '#1E293B', fontSize: '11.5px', fontWeight: 700 }}>
                                  {sIdx + 1}. {st.label}
                                </span>
                                {sIdx < stages.length - 1 && <span style={{ color: '#94A3B8', fontSize: '11px', fontWeight: 800 }}>→</span>}
                              </React.Fragment>
                            ))}
                          </div>
                        </div>

                        {/* Collapsible Customize Steps & Team (Clean Stacked Cards — Zero Squish!) */}
                        <div style={{ borderTop: '1px solid #F1F5F9', paddingTop: '8px' }}>
                          <button
                            type="button"
                            onClick={() => setExpandedStageIdx(isStageExpanded ? null : idx)}
                            style={{
                              width: '100%',
                              padding: '8px 10px',
                              borderRadius: '10px',
                              border: '1px solid #E2E8F0',
                              background: '#F8FAFC',
                              color: '#334155',
                              fontSize: '12.5px',
                              fontWeight: 800,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <span>Customize Steps &amp; Assign Team ({stages.length} steps)</span>
                            {isStageExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                          </button>

                          {isStageExpanded && (
                            <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              {stages.map((st, sIdx) => (
                                <div key={st.key || sIdx} style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '12px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                    <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#EFF6FF', color: '#0066CC', fontSize: '11.5px', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                      {sIdx + 1}
                                    </span>
                                    <input
                                      type="text"
                                      value={st.label}
                                      placeholder="Step name (e.g. Video Shoot)"
                                      onChange={(e) => {
                                        const nextSt = stages.map((x, xi) => (xi === sIdx ? { ...x, label: e.target.value } : x));
                                        updateSvc({ customStages: nextSt });
                                      }}
                                      style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}
                                    />
                                    {stages.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => updateSvc({ customStages: stages.filter((_, xi) => xi !== sIdx) })}
                                        style={{ border: 'none', background: '#FEF2F2', color: '#DC2626', borderRadius: '8px', padding: '7px', cursor: 'pointer', display: 'flex' }}
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    )}
                                  </div>

                                  <select
                                    value={st.ownerId || ''}
                                    onChange={(e) => {
                                      const nextSt = stages.map((x, xi) => (xi === sIdx ? { ...x, ownerId: e.target.value } : x));
                                      updateSvc({ customStages: nextSt });
                                    }}
                                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '9px', border: '1px solid #CBD5E1', background: '#FFFFFF', fontSize: '13px', fontWeight: 600, color: st.ownerId ? '#0066CC' : '#64748B' }}
                                  >
                                    <option value="">Assign Teammate: Anyone (optional)</option>
                                    {teamUsers.map((u) => (
                                      <option key={u.id} value={u.id}>{u.name || u.email}</option>
                                    ))}
                                  </select>
                                </div>
                              ))}

                              <button
                                type="button"
                                onClick={() =>
                                  updateSvc({
                                    customStages: [
                                      ...stages,
                                      { key: `stage_${Date.now()}`, label: `Step ${stages.length + 1}`, durationDays: 1, ownerId: '', needsVerify: false },
                                    ],
                                  })
                                }
                                style={{ padding: '9px', borderRadius: '10px', border: '1px dashed #93C5FD', background: '#EFF6FF', color: '#0066CC', fontSize: '12.5px', fontWeight: 800, cursor: 'pointer' }}
                              >
                                + Add Another Step
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {!editingServiceId && (
                    <button
                      type="button"
                      onClick={() =>
                        setServiceForms([
                          ...serviceForms,
                          { name: '', quantity: 1, prioritySeq: clientServices.length + serviceForms.length + 1, cadence: 'monthly', isAddOn: false },
                        ])
                      }
                      style={{
                        width: '100%',
                        padding: '11px',
                        borderRadius: '12px',
                        border: '1.5px dashed #CBD5E1',
                        background: '#FFFFFF',
                        color: '#0066CC',
                        fontSize: '13.5px',
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      + Add Another Service Row
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={loading || !serviceForms.some((s) => String(s.name || '').trim())}
                    onClick={handleSaveCustomService}
                    style={{
                      width: '100%',
                      padding: '14px',
                      borderRadius: '14px',
                      border: 'none',
                      background: !serviceForms.some((s) => String(s.name || '').trim())
                        ? '#94A3B8'
                        : 'linear-gradient(135deg, #0066CC, #0052A3)',
                      color: '#FFFFFF',
                      fontSize: '15px',
                      fontWeight: 800,
                      cursor: loading ? 'not-allowed' : 'pointer',
                      boxShadow: '0 6px 18px rgba(0,102,204,0.25)',
                    }}
                  >
                    {loading ? 'Saving...' : editingServiceId ? 'Save Changes' : 'Save Service'}
                  </button>
                </div>
          </MobileBottomSheet>

          {isWorkflowModalOpen && (
            <>
              <div className="mob-overlay" onClick={() => setIsWorkflowModalOpen(false)} />
              <div className="mob-sheet">
                <div className="mob-sheet__nav">
                  <button className="mob-sheet__cancel" onClick={() => setIsWorkflowModalOpen(false)}>Cancel</button>
                  <span className="mob-sheet__title">{editingWorkflowId ? 'Edit Task' : 'Add Tasks'}</span>
                  <button className="mob-sheet__confirm" onClick={handleSaveCustomWorkflow} disabled={loading}>{loading?'…':'Save'}</button>
                </div>
                <div className="mob-sheet__body">
                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 12, paddingRight: 16 }}>
                    {!editingWorkflowId && <button onClick={() => setWorkflowForms([...workflowForms, {taskName:''}])} style={{ color: '#007AFF', background: 'none', border: 'none', fontWeight: 600, fontSize: 14 }}>+ Add Row</button>}
                  </div>
                  <div className="mob-form-group">
                    {workflowForms.map((wf, idx) => (
                      <div key={idx} className="mob-form-row" style={{ display: 'flex', gap: 8, padding: '8px 16px', alignItems: 'center', borderBottom: idx < workflowForms.length - 1 ? '1px solid #E5E5EA' : 'none' }}>
                        <input className="mob-form-input" placeholder="Task Description" value={wf.taskName} onChange={e => { const newArr = [...workflowForms]; newArr[idx].taskName = e.target.value; setWorkflowForms(newArr); }} style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 16 }} />
                        {!editingWorkflowId && <button onClick={() => setWorkflowForms(workflowForms.filter((_, i) => i !== idx))} style={{ color: '#FF3B30', background: 'none', border: 'none', padding: 4 }}><X size={18}/></button>}
                      </div>
                    ))}
                  </div>
                  <div className="mob-spacer-lg" />
                </div>
              </div>
            </>
          )}
          {clientToDelete && (
            <ConfirmDeleteModal
              isOpen={!!clientToDelete}
              title="Delete Client"
              message={`Are you sure you want to delete "${clientToDelete?.name}"?`}
              onConfirm={handleDeleteClient}
              onCancel={() => setClientToDelete(null)}
              isDeleting={isDeletingClient}
            />
          )}
        </div>
      );
    }

    // ── Client/Package List view ──────────────────────────
    return (
      <div className="mob-page" style={{ background:'#F2F2F7', paddingBottom:0 }}>
        {/* Segmented Tabs */}
        <div className="evo-seg-bar" style={{ marginBottom: 10 }}>
          {['clients', 'closed', 'packages', 'stages'].map(tab => (
            <button key={tab} type="button" className={`evo-seg-btn ${mainTab === tab ? 'active' : ''}`}
              onClick={() => { setMainTab(tab); setCurrentPage(1); }}>
              {tab === 'clients'
                ? `Active (${activeClientsList.length})`
                : tab === 'closed'
                  ? `Closed (${closedClientsList.length})`
                  : tab === 'packages'
                    ? `Packages (${packages.length})`
                    : `Stages (${adminWorkflows.length})`}
            </button>
          ))}
        </div>

        {/* Common Service Stages Manager */}
        {mainTab === 'stages' && (
          <div style={{ flex: 1, overflowY: 'auto' }}>
            <ServiceStageManagerPanel />
          </div>
        )}

        {/* Client list (Active or Closed) */}
        {(mainTab === 'clients' || mainTab === 'closed') && (
          <div style={{ flex:1, overflowY:'auto', paddingBottom:120 }}>
            <div style={{ padding: '0 14px 8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--evo-surface, #FFFFFF)', borderRadius: 12, padding: '0 12px', height: 38, border: '1px solid var(--evo-border, rgba(15,23,42,0.08))' }}>
                <Search size={15} color="#94A3B8" />
                <input
                  type="text"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="Search clients by name, phone, email..."
                  className="mob-search__input"
                  style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 13.5 }}
                />
                {clientSearch && (
                  <button type="button" onClick={() => setClientSearch('')} style={{ border: 'none', background: '#E2E8F0', color: '#475569', width: 20, height: 20, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, cursor: 'pointer' }}>
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>
            {paginatedClients.length === 0 ? (
              <div className="mob-empty">
                <div className="mob-empty__icon"><Users size={36} color="#8E8E93" /></div>
                <p className="mob-empty__title">{mainTab === 'closed' ? 'No Closed Clients' : 'No Active Clients'}</p>
                <p className="mob-empty__sub">{mainTab === 'closed' ? 'Closed clients and their saved details appear here.' : 'Add your first client.'}</p>
              </div>
            ) : (
              <>
                <p className="mob-sec-hdr" style={{ paddingTop:12 }}>
                  {mainTab === 'closed' ? 'Closed Clients (Saved Archive)' : 'Active Clients'}
                </p>
                <div className="mob-group">
                  {paginatedClients.map(client => (
                    <div
                      key={client.id}
                      className="mob-task-row"
                      {...clientLongPress.bind(() => setLongPressClient(client))}
                      onClick={clientLongPress.guardClick(() => setActiveClient(client))}
                      style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
                    >
                      <div style={{ width:44, height:44, borderRadius:22, background: mainTab === 'closed' ? '#64748B' : 'linear-gradient(135deg,#0b57d0,#1a73e8)', color:'white', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, fontWeight:700, flexShrink:0 }}>
                        {client.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="mob-task-row__body">
                        <div className="mob-task-row__name">{client.name}</div>
                        <div className="mob-task-row__meta">
                          {client.phone||client.email||'No contact info'}
                          {mainTab === 'closed' && client.closedReason ? ` · ${client.closedReason}` : ''}
                        </div>
                      </div>
                      <div className="mob-task-row__trailing">
                        <span className={`mob-pill ${client.status==='Active'?'mob-pill--green':'mob-pill--red'}`} style={{ fontSize:11 }}>
                          {client.status === 'Dead' ? 'Closed' : (client.status || 'Active')}
                        </span>
                        <span style={{ color:'#C7C7CC', fontSize:20, marginLeft:4 }}>›</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Package list */}
        {mainTab === 'packages' && (
          <div style={{ flex:1, overflowY:'auto', paddingBottom:120 }}>
            {paginatedPackages.length === 0 ? (
              <div className="mob-empty">
                <div className="mob-empty__icon"><PackageOpen size={36} color="#8E8E93" /></div>
                <p className="mob-empty__title">No Packages</p>
                <p className="mob-empty__sub">Create a master package.</p>
              </div>
            ) : (
              <>
                <p className="mob-sec-hdr" style={{ paddingTop:12 }}>Master Packages</p>
                <div className="mob-group">
                  {paginatedPackages.map(pkg => (
                    <div key={pkg.id} className="mob-task-row"
                      onClick={() => { setPackageForm({...defaultPackageForm,...pkg}); setEditingPackageId(pkg.id); setIsPackageModalOpen(true); }}>
                      <div style={{ width:44, height:44, borderRadius:22, background:'linear-gradient(135deg,#8b5cf6,#7c3aed)', color:'white', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                        <PackageOpen size={22} />
                      </div>
                      <div className="mob-task-row__body">
                        <div className="mob-task-row__name">{pkg.name}</div>
                        <div className="mob-task-row__meta">{pkg.services?.length||0} Services · {pkg.workflows?.length||0} Tasks</div>
                      </div>
                      <div className="mob-task-row__trailing" style={{ gap: 8 }}>
                        <span style={{ color:'#C7C7CC', fontSize:20 }}>›</span>
                        <button onClick={(e) => { e.stopPropagation(); handleDeletePackage(pkg.id); }} style={{ background:'rgba(255,59,48,0.1)', border:'none', color:'#FF3B30', borderRadius:8, padding:'4px 8px', cursor:'pointer', fontSize:13, fontWeight:600 }}>Del</button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}



        {/* Add/Edit Client Sheet (Native Drag-to-Close, No × Button) */}
        <MobileBottomSheet
          open={isClientModalOpen}
          onClose={() => setIsClientModalOpen(false)}
          disabled={loading}
          maxWidth="520px"
          maxHeight="88dvh"
          header={<div style={{ fontSize: '16.5px', fontWeight: 800, color: '#0F172A' }}>{editingClientId ? 'Edit Client' : 'New Client'}</div>}
        >
          <div style={{ padding: '14px 16px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', border: '1px solid #E2E8F0' }}>
              {[['name', 'Company / Client Name *'], ['phone', 'Phone Number'], ['email', 'Email Address'], ['website', 'Website / Facebook Page']].map(([field, label]) => (
                <div key={field}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>{label}</div>
                  <input
                    type="text"
                    placeholder={label}
                    value={clientForm[field] || ''}
                    onChange={e => setClientForm({ ...clientForm, [field]: e.target.value })}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14.5px', fontWeight: 600 }}
                  />
                </div>
              ))}
              <div>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748B', marginBottom: '4px' }}>Start Date</div>
                <input
                  type="date"
                  value={clientForm.startDate || ''}
                  onChange={e => setClientForm({ ...clientForm, startDate: e.target.value })}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14px', fontWeight: 600 }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveClient}
              disabled={loading || !String(clientForm.name || '').trim()}
              style={{ width: '100%', padding: '14px', borderRadius: '13px', border: 'none', background: !String(clientForm.name || '').trim() ? '#94A3B8' : '#0066CC', color: '#FFFFFF', fontSize: '15px', fontWeight: 800, cursor: 'pointer' }}
            >
              {loading ? 'Saving…' : editingClientId ? 'Save Client' : 'Create Client'}
            </button>
          </div>
        </MobileBottomSheet>

        {/* Create / Edit Master Package Sheet (Native Drag-to-Close, No × Button) */}
        <MobileBottomSheet
          open={isPackageModalOpen}
          onClose={() => setIsPackageModalOpen(false)}
          disabled={loading}
          maxWidth="540px"
          maxHeight="90dvh"
          header={
            <div>
              <div style={{ fontSize: '17px', fontWeight: 800, color: '#0F172A' }}>{editingPackageId ? 'Edit Master Package' : 'New Master Package'}</div>
              <div style={{ fontSize: '12px', color: '#64748B' }}>Reusable bundle of monthly or one-time services</div>
            </div>
          }
        >
          <div style={{ padding: '14px 16px calc(32px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '13px', border: '1px solid #E2E8F0' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748B', textTransform: 'uppercase', marginBottom: '5px' }}>Package Name *</div>
              <input
                type="text"
                placeholder="e.g. Growth Retainer, Gold Social Pack..."
                value={packageForm.name || ''}
                onChange={e => setPackageForm({ ...packageForm, name: e.target.value })}
                style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: '10px', border: '1.5px solid #CBD5E1', background: '#F8FAFC', fontSize: '15px', fontWeight: 700 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px' }}>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>Included Services ({packageForm.services.length})</span>
              <button
                type="button"
                onClick={() => setPackageForm({ ...packageForm, services: [...packageForm.services, { name: '', quantity: 1, cadence: 'monthly', prioritySeq: packageForm.services.length + 1 }] })}
                style={{ padding: '5px 10px', borderRadius: '8px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
              >
                + Add Service
              </button>
            </div>

            {packageForm.services.map((svc, idx) => {
              const qtyNum = Math.max(1, parseInt(svc.quantity, 10) || 1);
              const updateRow = (patch) => {
                const next = packageForm.services.map((item, i) => (i === idx ? { ...item, ...patch } : item));
                setPackageForm({ ...packageForm, services: next });
              };
              return (
                <div key={idx} style={{ background: '#FFFFFF', borderRadius: '15px', padding: '12px', border: '1px solid #E2E8F0', display: 'flex', flexDirection: 'column', gap: '9px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="text"
                      placeholder="Service name (e.g. Graphics, Reels, SEO)..."
                      value={svc.name || ''}
                      onChange={e => updateRow({ name: e.target.value })}
                      style={{ flex: 1, minWidth: 0, boxSizing: 'border-box', padding: '10px 11px', borderRadius: '10px', border: '1px solid #CBD5E1', background: '#F8FAFC', fontSize: '14px', fontWeight: 700 }}
                    />
                    <button
                      type="button"
                      onClick={() => setPackageForm({ ...packageForm, services: packageForm.services.filter((_, i) => i !== idx) })}
                      style={{ border: 'none', background: '#FEF2F2', color: '#DC2626', borderRadius: '9px', padding: '9px', cursor: 'pointer', display: 'flex' }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  {agencyServices.length > 0 && (
                    <div style={{ display: 'flex', gap: '5px', overflowX: 'auto', scrollbarWidth: 'none' }}>
                      {agencyServices.slice(0, 12).map((ag) => (
                        <button
                          key={ag.key}
                          type="button"
                          onClick={() => updateRow({ name: ag.name })}
                          style={{ flexShrink: 0, padding: '4px 9px', borderRadius: '999px', border: '1px solid #E2E8F0', background: String(svc.name || '').trim().toLowerCase() === ag.key ? '#0066CC' : '#F8FAFC', color: String(svc.name || '').trim().toLowerCase() === ag.key ? '#FFFFFF' : '#334155', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          {ag.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', border: '1px solid #CBD5E1', borderRadius: '10px', background: '#F8FAFC', overflow: 'hidden', height: '38px' }}>
                      <button type="button" onClick={() => updateRow({ quantity: Math.max(1, qtyNum - 1) })} style={{ width: '34px', height: '100%', border: 'none', background: '#FFFFFF', fontSize: '17px', fontWeight: 800, cursor: 'pointer' }}>−</button>
                      <input type="number" min="1" value={svc.quantity} onChange={e => updateRow({ quantity: parseInt(e.target.value, 10) || 1 })} style={{ flex: 1, minWidth: 0, width: '100%', height: '100%', border: 'none', background: 'transparent', textAlign: 'center', fontSize: '14px', fontWeight: 800, outline: 'none' }} />
                      <button type="button" onClick={() => updateRow({ quantity: qtyNum + 1 })} style={{ width: '34px', height: '100%', border: 'none', background: '#FFFFFF', color: '#0066CC', fontSize: '17px', fontWeight: 800, cursor: 'pointer' }}>+</button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', background: '#F1F5F9', padding: '3px', borderRadius: '10px', height: '38px', boxSizing: 'border-box' }}>
                      <button type="button" onClick={() => updateRow({ cadence: 'monthly' })} style={{ borderRadius: '7px', border: 'none', background: (svc.cadence || 'monthly') === 'monthly' ? '#FFFFFF' : 'transparent', color: (svc.cadence || 'monthly') === 'monthly' ? '#0066CC' : '#64748B', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>Monthly</button>
                      <button type="button" onClick={() => updateRow({ cadence: 'one_time' })} style={{ borderRadius: '7px', border: 'none', background: svc.cadence === 'one_time' ? '#FFFFFF' : 'transparent', color: svc.cadence === 'one_time' ? '#0066CC' : '#64748B', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}>One-Time</button>
                    </div>
                  </div>
                </div>
              );
            })}

            <button
              type="button"
              disabled={loading || !String(packageForm.name || '').trim()}
              onClick={handleSavePackage}
              style={{ width: '100%', padding: '14px', borderRadius: '13px', border: 'none', background: !String(packageForm.name || '').trim() ? '#94A3B8' : '#0066CC', color: '#FFFFFF', fontSize: '15px', fontWeight: 800, cursor: 'pointer', marginTop: '4px' }}
            >
              {loading ? 'Saving...' : editingPackageId ? 'Save Package Changes' : 'Create Master Package'}
            </button>
          </div>
        </MobileBottomSheet>

        {/* Long-Press Client Quick Actions Sheet */}
        <MobileBottomSheet
          open={Boolean(longPressClient)}
          onClose={() => setLongPressClient(null)}
          maxWidth="480px"
          header={
            longPressClient && (
              <div>
                <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F172A' }}>{longPressClient.name}</div>
                <div style={{ fontSize: '12px', color: '#64748B' }}>{longPressClient.phone || longPressClient.email || 'Client Quick Actions'}</div>
              </div>
            )
          }
        >
          {longPressClient && (
            <div style={{ padding: '12px 14px calc(30px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  const c = longPressClient;
                  setLongPressClient(null);
                  window.dispatchEvent(new CustomEvent('open-give-work', { detail: { clientId: c.id, mode: 'single' } }));
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#EFF6FF', color: '#0066CC', fontSize: '14.5px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Plus size={18} /> Give Work for {longPressClient.name}
              </button>
              <button
                type="button"
                onClick={() => {
                  const c = longPressClient;
                  setLongPressClient(null);
                  setActiveClient(c);
                  setClientDetailTab('overview');
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#0F172A', fontSize: '14.5px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Briefcase size={18} /> Open Services &amp; Work
              </button>
              <button
                type="button"
                onClick={() => {
                  const c = longPressClient;
                  setLongPressClient(null);
                  setClientForm({ ...defaultClientForm, ...c, customFields: c.customFields || [] });
                  setEditingClientId(c.id);
                  setIsClientModalOpen(true);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: '1px solid #E2E8F0', background: '#FFFFFF', color: '#334155', fontSize: '14px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Edit size={18} /> Edit Client Info
              </button>
              <button
                type="button"
                onClick={() => {
                  const c = longPressClient;
                  setLongPressClient(null);
                  setClientToDelete(c);
                }}
                style={{ width: '100%', padding: '13px 14px', borderRadius: '14px', border: 'none', background: '#FEF2F2', color: '#DC2626', fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}
              >
                <Trash2 size={18} /> Delete Client
              </button>
            </div>
          )}
        </MobileBottomSheet>

        {/* Delete confirm */}
        {clientToDelete && (
          <ConfirmDeleteModal title={`Delete ${clientToDelete.name}?`} message="This removes the client and all related tasks."
            onConfirm={handleDeleteClient} onCancel={() => setClientToDelete(null)} isDeleting={isDeletingClient} />
        )}
      </div>
    );
  }

  // ── DESKTOP RENDER ─────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {!isMobile && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div><h2 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>Agency Operations</h2></div>
          <div style={{ display: 'flex', gap: '12px' }}>
            {mainTab === 'clients' ? (
              <button onClick={() => { setClientForm(defaultClientForm); setEditingClientId(null); setIsClientModalOpen(true); }} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 20px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}><Plus size={18} /> Add Client</button>
            ) : (
              <button onClick={() => { setPackageForm(defaultPackageForm); setEditingPackageId(null); setIsPackageModalOpen(true); }} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 20px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}><Plus size={18} /> Create Master Package</button>
            )}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px', borderBottom: '1px solid var(--glass-border)', paddingBottom: '12px', flexWrap: 'wrap' }}>
        <button onClick={() => setMainTab('clients')} style={{ background: mainTab === 'clients' ? 'var(--color-ocean-blue)' : 'transparent', color: mainTab === 'clients' ? 'white' : 'var(--text-primary)', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Active Clients</button>
        <button onClick={() => setMainTab('packages')} style={{ background: mainTab === 'packages' ? 'var(--color-ocean-blue)' : 'transparent', color: mainTab === 'packages' ? 'white' : 'var(--text-primary)', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Master Packages</button>
        <button onClick={() => setMainTab('stages')} style={{ background: mainTab === 'stages' ? 'var(--color-ocean-blue)' : 'transparent', color: mainTab === 'stages' ? 'white' : 'var(--text-primary)', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Services &amp; Common Stages</button>
      </div>

      {mainTab === 'stages' && <ServiceStageManagerPanel />}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {mainTab === 'clients' && (
          isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', padding: '0', background: 'white', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
              {paginatedClients.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No clients found.</div>
              ) : paginatedClients.map((client, index) => (
                <div key={client.id} onClick={() => setActiveClient(client)} style={{ background: 'white', padding: '16px', display: 'flex', alignItems: 'center', gap: '16px', borderBottom: index < paginatedClients.length - 1 ? '1px solid var(--border-light)' : 'none', cursor: 'pointer', position: 'relative' }}>
                  <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'linear-gradient(135deg, #0b57d0, #1a73e8)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 800, flexShrink: 0 }}>
                    {client.name.charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{client.name}</div>
                    <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {client.phone ? client.phone : client.email ? client.email : 'No contact info'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: client.status === 'Active' ? '#10b981' : '#ef4444' }}>
                      {client.status || 'Active'}
                    </span>
                    <ChevronRight size={18} color="rgba(0,0,0,0.2)"/>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="evo-table">
                <thead>
                  <tr>
                    <th style={{ width: '40px' }}><input type="checkbox" onChange={(e) => setSelectedClientIds(e.target.checked ? paginatedClients.map(c=>c.id) : [])} checked={paginatedClients.length > 0 && selectedClientIds.length === paginatedClients.length} style={{cursor:'pointer'}} /></th>
                    <th>Client Name</th>
                    <th>Contact Info</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedClients.length === 0 ? (
                    <tr><td colSpan="6" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No clients found.</td></tr>
                  ) : paginatedClients.map((client, idx) => (
                    <tr key={client.id} onClick={() => setActiveClient(client)} style={{ cursor: 'pointer', background: selectedClientIds.includes(client.id) ? 'rgba(0,102,204,0.03)' : 'transparent', transition: 'background 0.2s' }}>
                      <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selectedClientIds.includes(client.id)} onClick={(e) => toggleSelect(client.id, idx, e, paginatedClients)} onChange={()=>{}} style={{cursor:'pointer'}}/></td>
                      <td data-label="Client Name" onClick={(e) => e.stopPropagation()}>
                        {editingField.id === client.id && editingField.field === 'name' ? (
                          <input type="text" autoFocus value={editingField.value} onChange={e => setEditingField({...editingField, value: e.target.value})} onBlur={handleInlineSave} onKeyDown={handleInlineKeyDown} style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--color-ocean-blue)', outline: 'none', fontSize: '14px', fontWeight: 700 }} />
                        ) : (
                          <div onClick={() => setEditingField({id: client.id, field: 'name', value: client.name})} style={{ fontWeight: 700, color: 'var(--color-ocean-blue)', cursor: 'text', borderBottom: '1px dashed transparent', display: 'inline-block' }} onMouseOver={e=>e.currentTarget.style.borderBottom='1px dashed var(--glass-border)'} onMouseOut={e=>e.currentTarget.style.borderBottom='1px dashed transparent'} title="Click to edit name">{client.name}</div>
                        )}
                      </td>
                      <td data-label="Contact Info">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {client.email && <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}><Mail size={12}/>{client.email}</div>}
                          {client.phone && <div style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '4px' }}><Phone size={12}/>{client.phone}</div>}
                        </div>
                      </td>
                      <td data-label="Status" onClick={(e) => e.stopPropagation()}>
                        {editingField.id === client.id && editingField.field === 'status' ? (
                          <select autoFocus value={editingField.value} onChange={e => setEditingField({...editingField, value: e.target.value})} onBlur={handleInlineSave} onKeyDown={handleInlineKeyDown} style={{ padding: '4px', borderRadius: '6px', border: '1px solid var(--color-ocean-blue)', outline: 'none', fontSize: '12px' }}>
                            <option value="Active">Active</option>
                            <option value="Dead">Dead</option>
                          </select>
                        ) : (
                          <span onClick={() => setEditingField({id: client.id, field: 'status', value: client.status || 'Active'})} style={{ fontSize: '12px', fontWeight: 600, padding: '4px 10px', borderRadius: '12px', background: client.status === 'Active' ? 'rgba(52,211,153,0.1)' : 'rgba(239,68,68,0.1)', color: client.status === 'Active' ? '#10b981' : '#ef4444', cursor: 'pointer', border: '1px dashed transparent' }} onMouseOver={e=>e.currentTarget.style.border='1px dashed var(--glass-border)'} onMouseOut={e=>e.currentTarget.style.border='1px dashed transparent'} title="Click to edit status">
                            {client.status || 'Active'}
                          </span>
                        )}
                      </td>
                      <td data-label="Joined">
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 500 }}>{client.startDate || 'N/A'}</span>
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <button onClick={(e) => { e.stopPropagation(); setActiveClient(client); }} style={{ padding: '6px 12px', background: 'var(--bg-matte)', border: 'none', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>Manage</button>
                          <button onClick={(e) => { e.stopPropagation(); setClientForm({...defaultClientForm, ...client, customFields: client.customFields || []}); setEditingClientId(client.id); setIsClientModalOpen(true); }} style={{ padding: '6px', background: 'rgba(0,102,204,0.1)', border: 'none', color: 'var(--color-ocean-blue)', borderRadius: '6px', cursor: 'pointer' }}><Edit size={14}/></button>
                          <button onClick={(e) => { e.stopPropagation(); setClientToDelete(client); }} style={{ padding: '6px', background: 'rgba(239,68,68,0.1)', border: 'none', color: '#ef4444', borderRadius: '6px', cursor: 'pointer' }}><Trash2 size={14}/></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {mainTab === 'packages' && (
          isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', padding: '0', background: 'white', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
              {paginatedPackages.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No master packages found.</div>
              ) : paginatedPackages.map((pkg, index) => (
                <div key={pkg.id} onClick={() => { setPackageForm({...defaultPackageForm, ...pkg}); setEditingPackageId(pkg.id); setIsPackageModalOpen(true); }} style={{ background: 'white', padding: '16px', display: 'flex', alignItems: 'center', gap: '16px', borderBottom: index < paginatedPackages.length - 1 ? '1px solid var(--border-light)' : 'none', cursor: 'pointer', position: 'relative' }}>
                  <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'linear-gradient(135deg, #8b5cf6, #7c3aed)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <PackageOpen size={24} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pkg.name}</div>
                    <div style={{ fontSize: '13px', color: 'var(--text-secondary)', marginTop: '2px', display: 'flex', gap: '8px' }}>
                      <span>{pkg.services?.length || 0} Services</span>
                      <span>•</span>
                      <span>{pkg.workflows?.length || 0} Tasks</span>
                    </div>
                  </div>
                  <ChevronRight size={18} color="rgba(0,0,0,0.2)"/>
                </div>
              ))}
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="evo-table">
                <thead>
                  <tr>
                    <th>Package Name</th>
                    <th>Services Overview</th>
                    <th>Tasks Overview</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedPackages.length === 0 ? (
                    <tr><td colSpan="4" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-secondary)' }}>No master packages found.</td></tr>
                  ) : paginatedPackages.map(pkg => (
                    <tr key={pkg.id}>
                      <td data-label="Package Name">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <PackageOpen size={16} color="var(--color-ocean-blue)"/>
                          <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{pkg.name}</span>
                        </div>
                      </td>
                      <td data-label="Services Overview">
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'block' }}>{pkg.services?.length || 0} Services</span>
                          {pkg.services?.slice(0,3).map(s => s.name).join(', ')}{pkg.services?.length > 3 ? '...' : ''}
                        </div>
                      </td>
                      <td data-label="Tasks Overview">
                        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          <span style={{ fontWeight: 600, color: 'var(--text-primary)', display: 'block' }}>{pkg.workflows?.length || 0} Tasks</span>
                          {pkg.workflows?.slice(0,3).map(w => w.taskName).join(', ')}{pkg.workflows?.length > 3 ? '...' : ''}
                        </div>
                      </td>
                      <td data-label="Actions">
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <button onClick={() => { setPackageForm({...defaultPackageForm, ...pkg}); setEditingPackageId(pkg.id); setIsPackageModalOpen(true); }} style={{ padding: '6px', background: 'rgba(0,102,204,0.1)', border: 'none', color: 'var(--color-ocean-blue)', borderRadius: '6px', cursor: 'pointer' }}><Edit size={14}/></button>
                          <button onClick={() => handleDeletePackage(pkg.id)} style={{ padding: '6px', background: 'rgba(239,68,68,0.1)', border: 'none', color: '#ef4444', borderRadius: '6px', cursor: 'pointer' }}><Trash2 size={14}/></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Pagination Controls */}
      {(() => {
        const activeArray = mainTab === 'clients' ? clients : packages;
        if (activeArray.length === 0) return null;
        return (
          <Pagination
            currentPage={currentPage}
            totalItems={activeArray.length}
            itemsPerPage={itemsPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setItemsPerPage}
          />
        );
      })()}

      {/* COMPREHENSIVE ADD/EDIT CLIENT MODAL (Fixed Height Layout) */}
      {isClientModalOpen && (
        <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '650px', height: isMobile ? '92vh' : '85vh', display: 'flex', flexDirection: 'column', background: 'white', padding: '30px', borderRadius: isMobile ? '24px 24px 0 0' : '24px' }}>
            <h3 style={{ margin: '0 0 24px 0', fontSize: '20px' }}>{editingClientId ? 'Edit Client Profile' : 'Add New Client'}</h3>
            <form onSubmit={handleSaveClient} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', paddingRight: '8px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Company / Client Name *</label><input type="text" required value={clientForm.name} onChange={e => setClientForm({...clientForm, name: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Email Address</label><input type="email" value={clientForm.email} onChange={e => setClientForm({...clientForm, email: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Phone Number</label><input type="text" value={clientForm.phone} onChange={e => setClientForm({...clientForm, phone: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Website URL</label><input type="text" value={clientForm.website} onChange={e => setClientForm({...clientForm, website: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Duration (Months) *</label><input type="number" min="1" required value={clientForm.durationMonths} onChange={e => setClientForm({...clientForm, durationMonths: parseInt(e.target.value)})} className="matte-3d-inset" style={{ width: '100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                  <div><label style={{fontSize:'12px', color:'gray'}}>Start Date *</label><input type="date" required value={clientForm.startDate} onChange={e => setClientForm({...clientForm, startDate: e.target.value})} className="matte-3d-inset" style={{ width: '100%', padding: '12px', border: 'none', borderRadius: '12px' }} /></div>
                </div>
                <div>
                  <label style={{fontSize:'12px', color:'gray'}}>Additional Notes / Requirements</label>
                  <textarea value={clientForm.details} onChange={e => setClientForm({...clientForm, details: e.target.value})} className="matte-3d-inset" style={{ width:'100%', padding: '12px', border: 'none', borderRadius: '12px', minHeight: '80px' }} />
                </div>
                <div style={{ background: 'var(--bg-matte)', padding: '20px', borderRadius: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h4 style={{ margin: 0, fontSize: '14px' }}>Custom Detail Fields</h4>
                    <button type="button" onClick={() => setClientForm({...clientForm, customFields: [...clientForm.customFields, {label:'', value:''}]})} style={{ background: 'var(--color-ocean-blue)', border: 'none', color: 'white', fontWeight: 600, fontSize: '12px', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add Field</button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {clientForm.customFields.map((field, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: '12px' }}>
                        <input type="text" placeholder="Label (e.g. FB Page)" value={field.label} onChange={e => { const newFields = clientForm.customFields.map((f, i) => i === idx ? {...f, label: e.target.value} : f); setClientForm({...clientForm, customFields: newFields}); }} className="matte-3d-inset" style={{ flex: 1, padding: '12px', border: 'none', borderRadius: '8px', fontSize: '13px' }} />
                        <input type="text" placeholder="Value (e.g. fb.com/xyz)" value={field.value} onChange={e => { const newFields = clientForm.customFields.map((f, i) => i === idx ? {...f, value: e.target.value} : f); setClientForm({...clientForm, customFields: newFields}); }} className="matte-3d-inset" style={{ flex: 2, padding: '12px', border: 'none', borderRadius: '8px', fontSize: '13px' }} />
                        <button type="button" onClick={() => { setClientForm({...clientForm, customFields: clientForm.customFields.filter((_, i) => i !== idx)}); }} style={{ background: 'rgba(239,68,68,0.1)', border: 'none', color: '#ef4444', borderRadius: '8px', padding: '10px', cursor: 'pointer' }}><X size={18}/></button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '12px', paddingTop: '20px', borderTop: '1px solid var(--glass-border)' }}>
                <button type="submit" disabled={loading} style={{ flex: 1, padding: '14px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Save Client Profile</button>
                <button type="button" onClick={() => setIsClientModalOpen(false)} style={{ flex: 1, background: 'transparent', border: '1px solid var(--glass-border)', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COMPLEX PACKAGE MODAL (Fixed Height Layout) */}
      {isPackageModalOpen && (
        <div className={isMobile ? "mobile-bottom-sheet-overlay" : ""} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'center', zIndex: 9999 }}>
          <div className={isMobile ? "mobile-bottom-sheet" : "matte-3d"} style={{ width: isMobile ? '100%' : '800px', height: isMobile ? '80vh' : '85vh', display: 'flex', flexDirection: 'column', background: 'white', padding: isMobile ? '20px' : '30px', borderRadius: isMobile ? '24px 24px 0 0' : '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
              <h3 style={{ margin: 0, fontSize: '20px' }}>{editingPackageId ? 'Edit Master Package' : 'Create Master Package'}</h3>
              {isMobile && (
                <button onClick={() => setIsPackageModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex' }}>
                  <X size={24} color="#8E8E93" />
                </button>
              )}
            </div>
            <form onSubmit={handleSavePackage} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              
              <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px', paddingRight: '8px' }}>
                <input type="text" placeholder="Package Name (e.g. Standard Marketing)" required value={packageForm.name} onChange={e => setPackageForm({...packageForm, name: e.target.value})} className="matte-3d-inset" style={{ padding: '16px', border: 'none', borderRadius: '12px', fontSize: '18px', fontWeight: 600 }} />
                
                <div style={{ display: 'flex', gap: '20px', flex: 1 }}>
                  {/* Services List Builder */}
                  <div style={{ flex: 1, background: 'var(--bg-matte)', padding: '20px', borderRadius: '16px', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                      <h4 style={{ margin: 0, fontSize: '15px' }}>Included Services</h4>
                      <button type="button" onClick={() => setPackageForm({...packageForm, services: [...packageForm.services, {name:'', quantity:1, prioritySeq:1}]})} style={{ background: 'var(--color-ocean-blue)', border: 'none', color: 'white', fontWeight: 600, fontSize: '12px', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add</button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, overflowY: 'auto' }}>
                      {packageForm.services.map((svc, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: '8px' }}>
                          <input type="text" placeholder="Service Name" value={svc.name} onChange={e => { const newSvc = packageForm.services.map((item, i) => i === idx ? {...item, name: e.target.value} : item); setPackageForm({...packageForm, services: newSvc}); }} className="matte-3d-inset" style={{ flex: 2, padding: '10px', border: 'none', borderRadius: '8px', fontSize: '13px' }} />
                          <input type="number" placeholder="Qty" min="1" value={svc.quantity} onChange={e => { const newSvc = packageForm.services.map((item, i) => i === idx ? {...item, quantity: parseInt(e.target.value)} : item); setPackageForm({...packageForm, services: newSvc}); }} className="matte-3d-inset" style={{ width: '60px', padding: '10px', border: 'none', borderRadius: '8px', fontSize: '13px' }} />
                          <button type="button" onClick={() => { setPackageForm({...packageForm, services: packageForm.services.filter((_, i) => i !== idx)}); }} style={{ background: 'none', border: 'none', color: 'red', cursor: 'pointer' }}><X size={18}/></button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Workflows List Builder */}
                  <div style={{ flex: 1, background: 'var(--bg-matte)', padding: '20px', borderRadius: '16px', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                      <h4 style={{ margin: 0, fontSize: '15px' }}>Included Workflow Tasks</h4>
                      <button type="button" onClick={() => setPackageForm({...packageForm, workflows: [...packageForm.workflows, {taskName:''}]})} style={{ background: 'var(--color-ocean-blue)', border: 'none', color: 'white', fontWeight: 600, fontSize: '12px', padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}><Plus size={14}/> Add</button>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1, overflowY: 'auto' }}>
                      {packageForm.workflows.map((wf, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: '8px' }}>
                          <input type="text" placeholder="Task description" value={wf.taskName} onChange={e => { const newWf = packageForm.workflows.map((item, i) => i === idx ? {...item, taskName: e.target.value} : item); setPackageForm({...packageForm, workflows: newWf}); }} className="matte-3d-inset" style={{ flex: 1, padding: '10px', border: 'none', borderRadius: '8px', fontSize: '13px' }} />
                          <button type="button" onClick={() => { setPackageForm({...packageForm, workflows: packageForm.workflows.filter((_, i) => i !== idx)}); }} style={{ background: 'none', border: 'none', color: 'red', cursor: 'pointer' }}><X size={18}/></button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', paddingTop: '20px', borderTop: '1px solid var(--glass-border)' }}>
                <button type="submit" disabled={loading} style={{ flex: 1, padding: '14px', background: 'var(--color-ocean-blue)', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Save Master Package</button>
                <button type="button" onClick={() => setIsPackageModalOpen(false)} style={{ flex: 1, background: 'transparent', border: '1px solid var(--glass-border)', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {clientToDelete && (
        <ConfirmDeleteModal
          title={`Delete Client: ${clientToDelete.name}`}
          message="Are you sure you want to delete this client completely? This will also permanently delete ALL tasks associated with this client. This action cannot be undone."
          onConfirm={handleDeleteClient}
          onCancel={() => setClientToDelete(null)}
          isDeleting={isDeletingClient}
        />
      )}

    </div>
  );
};

export default ClientManagement;
