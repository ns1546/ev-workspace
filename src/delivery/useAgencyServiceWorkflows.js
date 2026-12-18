import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import {
  collectAgencyServices,
  getActiveWorkflows,
  resolveTemplateForService,
} from './templates';

/**
 * Real-time hook that provides:
 *   - `workflows`: Admin-configured (or default) common stage workflows
 *   - `agencyServices`: ALL unique services across clients, master packages, Admin catalog & workflows
 *   - `clientServicesByClient`: Map of clientId -> assigned services array
 *   - `serviceCatalog`: Admin's extra saved service names
 */
export function useAgencyServiceWorkflows(enabled = true) {
  const [rawWorkflows, setRawWorkflows] = useState([]);
  const [serviceCatalog, setServiceCatalog] = useState([]);
  const [packages, setPackages] = useState([]);
  const [clients, setClients] = useState([]);
  const [clientServicesMap, setClientServicesMap] = useState({});

  useEffect(() => {
    if (!enabled) return;

    const unsubCfg = onSnapshot(
      doc(db, 'system', 'deliveryConfig'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setRawWorkflows(Array.isArray(d.stageWorkflows) ? d.stageWorkflows : []);
          setServiceCatalog(Array.isArray(d.serviceCatalog) ? d.serviceCatalog : []);
        } else {
          setRawWorkflows([]);
          setServiceCatalog([]);
        }
      },
      () => {}
    );

    const unsubPkgs = onSnapshot(
      collection(db, 'system_packages'),
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        setPackages(list);
      },
      () => {}
    );

    let svcUnsubs = [];
    const unsubClients = onSnapshot(
      collection(db, 'clients'),
      (snap) => {
        const activeClients = [];
        snap.forEach((d) => {
          const data = d.data();
          if (data.status !== 'Closed' && data.status !== 'Dead') {
            activeClients.push({ id: d.id, ...data });
          }
        });
        setClients(activeClients);

        svcUnsubs.forEach((u) => u());
        svcUnsubs = activeClients.map((cl) =>
          onSnapshot(
            collection(db, `clients/${cl.id}/services`),
            (sSnap) => {
              const svcs = [];
              sSnap.forEach((sd) => svcs.push({ id: sd.id, clientId: cl.id, ...sd.data() }));
              setClientServicesMap((prev) => ({ ...prev, [cl.id]: svcs }));
            },
            () => {}
          )
        );
      },
      () => {}
    );

    return () => {
      unsubCfg();
      unsubPkgs();
      unsubClients();
      svcUnsubs.forEach((u) => u());
    };
  }, [enabled]);

  const workflows = useMemo(() => getActiveWorkflows(rawWorkflows), [rawWorkflows]);

  const allClientServices = useMemo(
    () => Object.values(clientServicesMap).flat(),
    [clientServicesMap]
  );

  const agencyServices = useMemo(
    () =>
      collectAgencyServices({
        workflows,
        packages,
        clientServices: allClientServices,
        extraServices: serviceCatalog,
      }),
    [workflows, packages, allClientServices, serviceCatalog]
  );

  const getStagesForService = (serviceName, clientId = '') => {
    // If a specific client has customStages saved on that exact service, honor those first
    if (clientId && clientServicesMap[clientId]) {
      const match = clientServicesMap[clientId].find(
        (s) => String(s.name || '').trim().toLowerCase() === String(serviceName || '').trim().toLowerCase()
      );
      if (match && Array.isArray(match.customStages) && match.customStages.length > 0) {
        return {
          templateId: match.templateId || 'custom',
          workflowName: `${match.name} (Client Custom)`,
          stages: match.customStages.map((st, i) => ({
            key: st.key || `stage_${i + 1}`,
            label: st.label || `Step ${i + 1}`,
            durationDays: Number(st.durationDays) || 1,
            needsVerify: Boolean(st.needsVerify),
            ownerId: st.ownerId || st.defaultOwnerId || '',
          })),
        };
      }
    }

    const wf = resolveTemplateForService({ serviceName, customWorkflows: workflows });
    return {
      templateId: wf.id,
      workflowName: wf.name,
      stages: (wf.stages || []).map((st, i) => ({
        key: st.key || `stage_${i + 1}`,
        label: st.label || `Step ${i + 1}`,
        durationDays: Number(st.durationDays) || 1,
        needsVerify: Boolean(st.needsVerify),
        ownerId: st.defaultOwnerId || st.ownerId || '',
      })),
    };
  };

  return {
    workflows,
    rawWorkflows,
    serviceCatalog,
    agencyServices,
    clients,
    clientServicesMap,
    getStagesForService,
  };
}
