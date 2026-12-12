import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Crosshair,
  Database,
  ExternalLink,
  FileDown,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Plus,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { CampaignAnalyzerModal } from './components/CampaignAnalyzerModal';
import { DesignerLockModal, type DesignerStatusRefreshResult } from './components/DesignerLockModal';
import { HowItWorksVisual } from './components/HowItWorksVisual';
import { IntelligenceReportView } from './components/IntelligenceReportView';
import { IpPinpointPanel } from './components/IpPinpointPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProtectionLedgerView } from './components/ProtectionLedgerView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ScriptClustersView } from './components/ScriptClustersView';
import { SecurityShieldView } from './components/SecurityShieldView';
import { WorldPinpointMap } from './components/WorldPinpointMap';
import { SEED_ALERTS, SEED_CLUSTERS, SEED_ORIGINS } from './data/seedDataset';
import { authorizedFetch, setDesignerToken } from './lib/apiClient';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import type {
  CampaignAnalysisResponse,
  ChannelType,
  ConversationCluster,
  DesignerStatusResponse,
  IpLookupResponse,
  MessageOrigin,
  OriginStatus,
  ProtectionAlert,
  SecurityBlock,
  VerdictType,
} from './types';

type ActiveTab = 'overview' | 'ip-locator' | 'clusters' | 'protection' | 'report' | 'security';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampInt(val: number, min: number, max: number): number {
  const n = Math.round(Number.isFinite(val) ? val : min);
  return Math.max(min, Math.min(max, n));
}

function verdictStyle(verdict: VerdictType): string {
  switch (verdict) {
    case 'Confirmed Scam':
      return 'text-red-700';
    case 'High-Risk Phishing':
      return 'text-amber-700';
    case 'Suspicious Mass':
      return 'text-sky-700';
    case 'Legitimate':
      return 'text-emerald-700';
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [seededDemo, setSeededDemo] = useState<boolean>(false);
  const [seeding, setSeeding] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const [origins, setOrigins] = useState<MessageOrigin[]>([]);
  const [clusters, setClusters] = useState<ConversationCluster[]>([]);
  const [alerts, setAlerts] = useState<ProtectionAlert[]>([]);
  const [securityBlocks, setSecurityBlocks] = useState<SecurityBlock[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  const [selectedOriginId, setSelectedOriginId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | OriginStatus>('All');
  const [analyzerOpen, setAnalyzerOpen] = useState(false);
  const [designerStatus, setDesignerStatus] = useState<DesignerStatusResponse | null>(null);
  const [designerModalOpen, setDesignerModalOpen] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pendingPdfDownload, setPendingPdfDownload] = useState(false);
  const pendingPdfDownloadRef = useRef(false);
  const [pdfDownloadReady, setPdfDownloadReady] = useState<{
    downloadUrl: string;
    inlineUrl: string;
    blobUrl: string;
    fileCount: string | null;
    pageCount: string | null;
  } | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  const canEdit = Boolean(
    user && designerStatus?.isOriginalDesigner && designerStatus?.unlocked
  );

  const refreshDesignerStatus = async (
    forceRefresh = false
  ): Promise<DesignerStatusRefreshResult> => {
    if (!auth.currentUser) {
      setDesignerStatus(null);
      return { ok: false, error: 'No active Google session found. Please sign in again.' };
    }
    try {
      const res = await authorizedFetch('/api/designer/status', {}, forceRefresh);
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        return {
          ok: false,
          error: errData.error || `Account check returned HTTP ${res.status}.`,
        };
      }
      const data = (await res.json()) as DesignerStatusResponse;
      setDesignerStatus(data);
      return { ok: true, isOriginalDesigner: data.isOriginalDesigner };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error checking account status.',
      };
    }
  };

  // Auth listener & user profile bootstrap
  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      setBannerError(err instanceof Error ? err.message : 'Sign-in redirect could not be completed.');
    });

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setDesignerToken(null);
        setDesignerStatus(null);
        setSeededDemo(false);
        setOrigins([]);
        setClusters([]);
        setAlerts([]);
        setSecurityBlocks([]);
        return;
      }

      refreshDesignerStatus();

      const userRef = doc(db, 'users', currentUser.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          if ((currentUser.email || '').toLowerCase() === 'theecoop1@gmail.com') {
            await setDoc(userRef, {
              uid: currentUser.uid,
              displayName: (currentUser.displayName || 'Analyst').slice(0, 100),
              email: (currentUser.email || 'analyst@sentineltrace.local').slice(0, 160),
              seededDemo: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setSeededDemo(false);
        } else {
          const data = snap.data() as { seededDemo?: boolean };
          setSeededDemo(Boolean(data.seededDemo));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser.uid}`);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time scoped queries when authenticated
  useEffect(() => {
    if (!authReady || !user) return;
    setLoadingData(true);
    const uid = user.uid;

    const originsQ = query(
      collection(db, 'origins'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const clustersQ = query(
      collection(db, 'clusters'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const alertsQ = query(
      collection(db, 'alerts'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const blocksQ = query(
      collection(db, 'security_blocks'),
      where('ownerId', '==', uid),
      limit(50)
    );

    const unsubOrigins = onSnapshot(
      originsQ,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MessageOrigin, 'id'>),
        }));
        rows.sort((a, b) => b.riskScore - a.riskScore);
        setOrigins(rows);
        setLoadingData(false);
      },
      (err) => {
        setLoadingData(false);
        handleFirestoreError(err, OperationType.LIST, 'origins');
      }
    );

    const unsubClusters = onSnapshot(
      clustersQ,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ConversationCluster, 'id'>),
        }));
        rows.sort((a, b) => b.matchCount - a.matchCount);
        setClusters(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'clusters')
    );

    const unsubAlerts = onSnapshot(
      alertsQ,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ProtectionAlert, 'id'>),
        }));
        rows.sort(
          (a, b) => (b.createdAt?.toMillis?.() ?? Date.now()) - (a.createdAt?.toMillis?.() ?? Date.now())
        );
        setAlerts(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'alerts')
    );

    const unsubBlocks = onSnapshot(
      blocksQ,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SecurityBlock, 'id'>),
        }));
        setSecurityBlocks(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'security_blocks')
    );

    return () => {
      unsubOrigins();
      unsubClusters();
      unsubAlerts();
      unsubBlocks();
    };
  }, [authReady, user]);

  // Sync persisted IP block rules to active server ingress guard only when designer edit mode is unlocked
  useEffect(() => {
    if (!canEdit || securityBlocks.length === 0) return;
    authorizedFetch('/api/security/sync-blocks', {
      method: 'POST',
      body: JSON.stringify({
        blocks: securityBlocks.map((b) => ({
          ipAddress: b.ipAddress,
          reason: b.reason,
          source: b.source,
          status: b.status,
        })),
      }),
    }).catch(() => {
      // Non-blocking background sync
    });
  }, [canEdit, securityBlocks]);

  const filteredOrigins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return origins.filter((o) => {
      if (statusFilter !== 'All' && o.status !== statusFilter) return false;
      if (!q) return true;
      return (
        o.label.toLowerCase().includes(q) ||
        o.ipAddress.toLowerCase().includes(q) ||
        o.locationName.toLowerCase().includes(q) ||
        o.scamType.toLowerCase().includes(q) ||
        o.asn.toLowerCase().includes(q)
      );
    });
  }, [origins, searchQuery, statusFilter]);

  useEffect(() => {
    if (
      filteredOrigins.length > 0 &&
      (!selectedOriginId || !filteredOrigins.some((o) => o.id === selectedOriginId))
    ) {
      setSelectedOriginId(filteredOrigins[0].id);
    } else if (filteredOrigins.length === 0) {
      setSelectedOriginId(null);
    }
  }, [filteredOrigins, selectedOriginId]);

  const selectedOrigin = useMemo(
    () => origins.find((o) => o.id === selectedOriginId) ?? null,
    [origins, selectedOriginId]
  );

  const kpis = useMemo(() => {
    const totalRecipients = origins.reduce((acc, o) => acc + o.recipientsReached, 0);
    const totalClusterMatches = clusters.reduce((acc, c) => acc + c.matchCount, 0);
    const totalProtected = origins.reduce((acc, o) => acc + o.protectedCount, 0);
    const activeThreatOrigins = origins.filter(
      (o) => o.status === 'Active Threat' || o.status === 'Under Review'
    ).length;
    return {
      totalOrigins: origins.length,
      activeThreatOrigins,
      totalRecipients,
      totalClusterMatches,
      totalProtected,
    };
  }, [origins, clusters]);

  const safeAutomatedOrigins = useMemo(
    () =>
      origins
        .filter(
          (o) =>
            o.status === 'Verified Safe' ||
            o.actorMode === 'Legitimate Automated System' ||
            o.verdict === 'Legitimate'
        )
        .map((o) => ({ ipAddress: o.ipAddress, label: o.label })),
    [origins]
  );

  const handleSignIn = async () => {
    setAuthBusy(true);
    setBannerError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        let isEmbedded = false;
        try {
          isEmbedded = window.self !== window.top;
        } catch {
          isEmbedded = true;
        }
        if (!isEmbedded) {
          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirErr) {
            setBannerError(
              redirErr instanceof Error ? redirErr.message : 'Sign-in redirect could not be completed.'
            );
          }
        } else {
          setBannerError(
            'Your browser blocked the Google sign-in pop-up. Allow pop-ups for this preview in your browser address bar, then click Sign in with Google again.'
          );
        }
      } else {
        setBannerError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      setDesignerToken(null);
      setDesignerStatus(null);
      await signOut(auth);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    setDesignerToken(null);
    setDesignerStatus(null);
    await handleSignIn();
    await refreshDesignerStatus(true);
  };

  const handleLockDesignerEdit = async () => {
    try {
      await authorizedFetch('/api/designer/lock', { method: 'POST' });
    } catch {
      // Ignore network errors while locking
    }
    setDesignerToken(null);
    await refreshDesignerStatus();
    setBannerSuccess('Edit lock enabled. Application is now in Read-Only Mode.');
  };

  const requireEditMode = (): boolean => {
    if (canEdit) return true;
    setDesignerModalOpen(true);
    setBannerError(
      designerStatus?.isOriginalDesigner
        ? 'Read-Only Mode: enter your encrypted original designer code to unlock editing.'
        : 'Read-Only Mode: only the original designer can edit this application.'
    );
    return false;
  };

  const handleSeedDemoData = async () => {
    if (!user || seededDemo || !requireEditMode()) return;
    setSeeding(true);
    setBannerError(null);
    try {
      const batch = writeBatch(db);
      const uid = user.uid;
      const originIdMap = new Map<string, string>();

      for (const o of SEED_ORIGINS) {
        const docId = `${o.id}_${uid.slice(0, 6)}`;
        originIdMap.set(o.id, docId);
        batch.set(doc(db, 'origins', docId), {
          ownerId: uid,
          label: o.label.slice(0, 120),
          locationName: o.locationName.slice(0, 120),
          ipAddress: o.ipAddress.slice(0, 64),
          asn: o.asn.slice(0, 64),
          isp: o.isp.slice(0, 120),
          latitude: o.latitude,
          longitude: o.longitude,
          ipOrGateway: o.ipOrGateway.slice(0, 120),
          channel: o.channel,
          recipientsReached: clampInt(o.recipientsReached, 0, 10000000),
          messagesSent: clampInt(o.messagesSent, 0, 100000000),
          scamType: o.scamType.slice(0, 80),
          riskScore: clampInt(o.riskScore, 0, 100),
          verdict: o.verdict,
          status: o.status,
          repeatedScript: o.repeatedScript.slice(0, 1200),
          similarityPct: clampInt(o.similarityPct, 0, 100),
          iocs: o.iocs.slice(0, 10).map((s) => s.slice(0, 200)),
          protectionAdvisory: o.protectionAdvisory.slice(0, 1000),
          protectedCount: clampInt(o.protectedCount, 0, 10000000),
          actorMode: o.actorMode,
          transactionMethod: o.transactionMethod.slice(0, 140),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      const secondBatch = writeBatch(db);
      for (const c of SEED_CLUSTERS) {
        const mappedOrigin = originIdMap.get(c.originId);
        if (!mappedOrigin) continue;
        const clId = `${c.id}_${uid.slice(0, 6)}`;
        secondBatch.set(doc(db, 'clusters', clId), {
          ownerId: uid,
          originId: mappedOrigin,
          clusterName: c.clusterName.slice(0, 120),
          scamCategory: c.scamCategory.slice(0, 80),
          canonicalTemplate: c.canonicalTemplate.slice(0, 1200),
          sampleMessages: c.sampleMessages.slice(0, 6).map((m) => m.slice(0, 600)),
          conversationStage: c.conversationStage,
          matchCount: clampInt(c.matchCount, 1, 10000000),
          uniqueRecipients: clampInt(c.uniqueRecipients, 1, 10000000),
          similarityScore: clampInt(c.similarityScore, 0, 100),
          verdict: c.verdict,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const a of SEED_ALERTS) {
        const mappedOrigin = originIdMap.get(a.originId);
        if (!mappedOrigin) continue;
        const alId = `${a.id}_${uid.slice(0, 6)}`;
        secondBatch.set(doc(db, 'alerts', alId), {
          ownerId: uid,
          originId: mappedOrigin,
          title: a.title.slice(0, 140),
          actionType: a.actionType,
          recipientsProtected: clampInt(a.recipientsProtected, 0, 10000000),
          advisoryText: a.advisoryText.slice(0, 1000),
          status: a.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      secondBatch.update(doc(db, 'users', uid), {
        seededDemo: true,
        updatedAt: serverTimestamp(),
      });

      await secondBatch.commit();
      setSeededDemo(true);
      setBannerSuccess('Loaded 5 tracked IP origins, 4 repeated script clusters, and 2 active protections.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'origins/seed');
    } finally {
      setSeeding(false);
    }
  };

  const handleAddSecurityBlock = async (
    ipAddress: string,
    reason: string,
    source: 'Manual' | 'Scam Origin' = 'Manual'
  ) => {
    if (!user) return;
    if (!canEdit) {
      throw new Error('Read-Only Mode: unlock with the original designer code to add IP blocks.');
    }
    const trimmedIp = ipAddress.trim();
    const safeMatch = origins.find(
      (o) =>
        o.ipAddress === trimmedIp &&
        (o.status === 'Verified Safe' ||
          o.actorMode === 'Legitimate Automated System' ||
          o.verdict === 'Legitimate')
    );
    if (safeMatch) {
      throw new Error(
        `Do-Not-Block safeguard: ${trimmedIp} (${safeMatch.label}) is classified as a legitimate automated system and cannot be blocked.`
      );
    }

    const res = await authorizedFetch('/api/security/blocklist', {
      method: 'POST',
      body: JSON.stringify({ ipAddress: trimmedIp, reason, source }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to block IP at server gate.');
    }

    const blockId = makeSafeId('blk');
    try {
      await setDoc(doc(db, 'security_blocks', blockId), {
        ownerId: user.uid,
        ipAddress: trimmedIp.slice(0, 64),
        reason: reason.slice(0, 200),
        source,
        status: 'Blocked',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `security_blocks/${blockId}`);
    }
  };

  const handleReleaseSecurityBlock = async (block: SecurityBlock) => {
    if (!user) return;
    if (!canEdit) {
      throw new Error('Read-Only Mode: unlock with the original designer code to release IP blocks.');
    }
    const res = await authorizedFetch(`/api/security/blocklist/${encodeURIComponent(block.ipAddress)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error('Failed to release IP from server gate.');
    }
    try {
      await updateDoc(doc(db, 'security_blocks', block.id), {
        status: 'Released',
        reason: block.reason,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `security_blocks/${block.id}`);
    }
  };

  const handleCreateOriginFromIp = async (lookup: IpLookupResponse) => {
    if (!user || !requireEditMode()) return;
    const originId = makeSafeId('orig');
    const isSafeAutomated =
      lookup.actorMode === 'Legitimate Automated System' ||
      (lookup.isLegitimateAutomatedProvider && !lookup.shouldBlock);

    try {
      await setDoc(doc(db, 'origins', originId), {
        ownerId: user.uid,
        label: `${lookup.city || lookup.countryCode} Relay · ${lookup.asn}`.slice(0, 120),
        locationName: lookup.locationName.slice(0, 120),
        ipAddress: lookup.ipAddress.slice(0, 64),
        asn: lookup.asn.slice(0, 64),
        isp: lookup.isp.slice(0, 120),
        latitude: lookup.latitude,
        longitude: lookup.longitude,
        ipOrGateway: `${lookup.ipAddress} · ${lookup.connectionType}`.slice(0, 120),
        channel: 'Mixed',
        recipientsReached: 0,
        messagesSent: 0,
        scamType: isSafeAutomated
          ? 'Verified Automated Notifications'
          : lookup.isHostingOrProxy
            ? 'Suspicious Hosting Relay'
            : 'Pending Message Inspection',
        riskScore: isSafeAutomated ? 10 : lookup.isHostingOrProxy ? 68 : 35,
        verdict: isSafeAutomated ? 'Legitimate' : 'Suspicious Mass',
        status: isSafeAutomated ? 'Verified Safe' : 'Under Review',
        repeatedScript: isSafeAutomated
          ? 'Verified transactional notification relay; no fraudulent script detected.'
          : 'Awaiting inbound message batch correlation for this traced IP origin.',
        similarityPct: 0,
        iocs: isSafeAutomated ? [] : [lookup.ipAddress],
        protectionAdvisory: isSafeAutomated
          ? `Do Not Block — ${lookup.ipAddress} (${lookup.ptrHostname ?? lookup.isp}) is a verified legitimate automated notification relay.`
          : `IP ${lookup.ipAddress} (${lookup.locationName}) traced on ${lookup.asn} (${lookup.isp}). Attach outbound messages to verify scam template.`,
        protectedCount: 0,
        actorMode: lookup.actorMode,
        transactionMethod: `${lookup.connectionType} · ${lookup.ipAssignmentMethod}`.slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedOriginId(originId);
      setBannerSuccess(
        isSafeAutomated
          ? `Tracked ${lookup.ipAddress} as Verified Safe (Legitimate Automated System — Do Not Block).`
          : `Tracked new IP origin ${lookup.ipAddress} (${lookup.locationName}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `origins/${originId}`);
    }
  };

  const handleSaveAnalyzedCampaign = async (payload: {
    analysis: CampaignAnalysisResponse;
    ipLookup: IpLookupResponse | null;
    manualIp: string;
    channel: ChannelType;
    messages: string[];
    recipientsEstimate: number;
  }) => {
    if (!user || !requireEditMode()) return;
    const uid = user.uid;
    const originId = makeSafeId('orig');
    const clusterId = makeSafeId('cl');
    const ipAddress = payload.ipLookup?.ipAddress ?? payload.manualIp;
    const locationName = payload.ipLookup?.locationName ?? 'Unlocated / Direct Paste';
    const asn = payload.ipLookup?.asn ?? 'AS0';
    const isp = payload.ipLookup?.isp ?? 'Unresolved Carrier';
    const latitude = payload.ipLookup?.latitude ?? 0;
    const longitude = payload.ipLookup?.longitude ?? 0;
    const isSafeAutomated =
      payload.analysis.verdict === 'Legitimate' ||
      payload.analysis.actorMode === 'Legitimate Automated System' ||
      payload.analysis.shouldBlock === false ||
      payload.analysis.blockDecision === 'Do Not Block';
    const isThreat = !isSafeAutomated;

    try {
      await setDoc(doc(db, 'origins', originId), {
        ownerId: uid,
        label: `${payload.analysis.clusterName}`.slice(0, 120),
        locationName: locationName.slice(0, 120),
        ipAddress: ipAddress.slice(0, 64),
        asn: asn.slice(0, 64),
        isp: isp.slice(0, 120),
        latitude,
        longitude,
        ipOrGateway: `${ipAddress} · ${payload.channel} Origin`.slice(0, 120),
        channel: payload.channel,
        recipientsReached: clampInt(payload.recipientsEstimate, 1, 10000000),
        messagesSent: clampInt(payload.recipientsEstimate * 2, 1, 100000000),
        scamType: payload.analysis.scamType.slice(0, 80),
        riskScore: clampInt(payload.analysis.riskScore, 0, 100),
        verdict: payload.analysis.verdict,
        status: isSafeAutomated ? 'Verified Safe' : 'Active Threat',
        repeatedScript: payload.analysis.canonicalTemplate.slice(0, 1200),
        similarityPct: clampInt(payload.analysis.similarityPct, 0, 100),
        iocs: (payload.analysis.iocs ?? []).slice(0, 10).map((s) => String(s).slice(0, 200)),
        protectionAdvisory: payload.analysis.protectionAdvisory.slice(0, 1000),
        protectedCount: 0,
        actorMode: payload.analysis.actorMode,
        transactionMethod: `${payload.analysis.deliveryMethod} · ${payload.analysis.detectionMethod}`.slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'clusters', clusterId), {
        ownerId: uid,
        originId,
        clusterName: payload.analysis.clusterName.slice(0, 120),
        scamCategory: payload.analysis.scamType.slice(0, 80),
        canonicalTemplate: payload.analysis.canonicalTemplate.slice(0, 1200),
        sampleMessages: payload.messages.slice(0, 6).map((m) => m.slice(0, 600)),
        conversationStage: payload.analysis.conversationStage,
        matchCount: clampInt(payload.recipientsEstimate, 1, 10000000),
        uniqueRecipients: clampInt(payload.recipientsEstimate, 1, 10000000),
        similarityScore: clampInt(payload.analysis.similarityPct, 0, 100),
        verdict: payload.analysis.verdict,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (isThreat) {
        const alertId = makeSafeId('al');
        await setDoc(doc(db, 'alerts', alertId), {
          ownerId: uid,
          originId,
          title: `Flagged ${ipAddress} · ${payload.analysis.scamType}`.slice(0, 140),
          actionType: 'Warn Recipients',
          recipientsProtected: clampInt(payload.recipientsEstimate, 0, 10000000),
          advisoryText: payload.analysis.protectionAdvisory.slice(0, 1000),
          status: 'Active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      setSelectedOriginId(originId);
      setActiveTab('overview');
      setBannerSuccess(
        isSafeAutomated
          ? `Saved "${payload.analysis.clusterName}" (${ipAddress}) as Verified Safe (Do Not Block).`
          : `Saved "${payload.analysis.clusterName}" (${ipAddress}) to your threat workspace.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `origins/${originId}`);
    }
  };

  const handleMarkVerifiedSafe = async (origin: MessageOrigin) => {
    if (!user || !requireEditMode()) return;
    setActionBusyId(origin.id);
    setBannerError(null);
    try {
      await updateDoc(doc(db, 'origins', origin.id), {
        status: 'Verified Safe',
        protectedCount: 0,
        updatedAt: serverTimestamp(),
      });
      setBannerSuccess(`Marked ${origin.ipAddress} (${origin.label}) as Verified Safe — excluded from blocking.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `origins/${origin.id}`);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleBlockAndWarnOrigin = async (origin: MessageOrigin) => {
    if (!user || !requireEditMode()) return;
    if (
      origin.verdict === 'Legitimate' ||
      origin.actorMode === 'Legitimate Automated System' ||
      origin.status === 'Verified Safe'
    ) {
      setBannerError(
        `Do-Not-Block safeguard: ${origin.ipAddress} (${origin.label}) is verified as a legitimate automated system and cannot be blocked.`
      );
      return;
    }

    setActionBusyId(origin.id);
    setBannerError(null);
    try {
      await updateDoc(doc(db, 'origins', origin.id), {
        status: 'Blocked',
        protectedCount: clampInt(origin.recipientsReached, 0, 10000000),
        updatedAt: serverTimestamp(),
      });

      const alertId = makeSafeId('al');
      await setDoc(doc(db, 'alerts', alertId), {
        ownerId: user.uid,
        originId: origin.id,
        title: `Blocked ${origin.ipAddress} & Protected ${origin.recipientsReached} Recipients`.slice(0, 140),
        actionType: 'Block Origin',
        recipientsProtected: clampInt(origin.recipientsReached, 0, 10000000),
        advisoryText: origin.protectionAdvisory.slice(0, 1000),
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Also enforce ingress IP block at the application Security Shield
      try {
        await handleAddSecurityBlock(
          origin.ipAddress,
          `Auto-blocked from origin: ${origin.scamType}`,
          'Scam Origin'
        );
      } catch {
        // Ignore if IP cannot be blocked (e.g. matches caller IP or verified safe)
      }

      setBannerSuccess(`Blocked origin ${origin.ipAddress} from messaging targets and accessing app APIs.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `origins/${origin.id}`);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRefreshOriginIp = async (origin: MessageOrigin) => {
    if (!requireEditMode()) return;
    setActionBusyId(origin.id);
    setBannerError(null);
    try {
      const res = await authorizedFetch('/api/ip-lookup', {
        method: 'POST',
        body: JSON.stringify({ ipOrHeader: origin.ipAddress }),
      });
      const data = (await res.json()) as IpLookupResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'IP lookup failed.');
      }
      if (user) {
        await updateDoc(doc(db, 'origins', origin.id), {
          ipAddress: data.ipAddress.slice(0, 64),
          locationName: data.locationName.slice(0, 120),
          asn: data.asn.slice(0, 64),
          isp: data.isp.slice(0, 120),
          latitude: data.latitude,
          longitude: data.longitude,
          ipOrGateway: `${data.ipAddress} · ${data.connectionType}`.slice(0, 120),
          updatedAt: serverTimestamp(),
        });
      }
      setBannerSuccess(`Verified IP pinpoint for ${data.ipAddress}: ${data.locationName} (${data.latitude.toFixed(4)}, ${data.longitude.toFixed(4)}).`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to verify origin IP.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDeleteOrigin = async (originId: string) => {
    if (!user || !requireEditMode()) return;
    setActionBusyId(originId);
    try {
      await deleteDoc(doc(db, 'origins', originId));
      setBannerSuccess('Removed origin record from workspace.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `origins/${originId}`);
    } finally {
      setActionBusyId(null);
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    if (!user || !requireEditMode()) return;
    try {
      await updateDoc(doc(db, 'alerts', alertId), {
        status: 'Resolved',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `alerts/${alertId}`);
    }
  };

  const handleDispatchRecipientAlerts = async (
    targetOrigins: MessageOrigin[],
    customAdvisory: string,
    titlePrefix = 'Do-Not-Reply Alert'
  ) => {
    if (!user) return;
    if (!canEdit) {
      throw new Error('Read-Only Mode: unlock with the original designer code to dispatch alerts.');
    }
    const validTargets = targetOrigins.filter(
      (o) =>
        o.verdict !== 'Legitimate' &&
        o.status !== 'Verified Safe' &&
        o.actorMode !== 'Legitimate Automated System'
    );
    if (validTargets.length === 0) {
      throw new Error('No Bot Scam or Phishing origins selected. Verified Safe systems are excluded.');
    }

    const cleanAdvisory = customAdvisory.trim().slice(0, 1000);
    if (cleanAdvisory.length < 4) {
      throw new Error('Provide a warning explanation of why recipients must not reply.');
    }

    const batch = writeBatch(db);
    let totalRecipients = 0;

    for (const origin of validTargets.slice(0, 25)) {
      const alertId = makeSafeId('al');
      const alertTitle = `${titlePrefix}: ${origin.ipAddress} · ${origin.scamType}`.slice(0, 140);
      totalRecipients += origin.recipientsReached;

      batch.set(doc(db, 'alerts', alertId), {
        ownerId: user.uid,
        originId: origin.id,
        title: alertTitle,
        actionType: 'Warn Recipients',
        recipientsProtected: clampInt(origin.recipientsReached, 0, 10000000),
        advisoryText: cleanAdvisory,
        status: 'Active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'origins', origin.id), {
        status: origin.status,
        protectedCount: clampInt(Math.max(origin.protectedCount, origin.recipientsReached), 0, 10000000),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      setBannerSuccess(
        `Sent Do-Not-Reply warnings covering ${totalRecipients.toLocaleString()} targeted recipients across ${validTargets.length} Bot Scam & Phishing origin(s).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'alerts/dispatch');
    }
  };

  const handleQuickSendDoNotReply = async (origin: MessageOrigin) => {
    setActionBusyId(origin.id);
    setBannerError(null);
    try {
      const botNote =
        origin.actorMode === 'Hybrid Bot-to-Live'
          ? 'Replying moves your thread from an automated bot to a live scammer and confirms an active number.'
          : origin.actorMode === 'Automated Bot'
            ? 'Replying (even "STOP" or "NO") confirms your number/handle is active to the automated bot, triggering more scam waves.'
            : 'Replying engages a live social-engineering fraud script.';
      const phishNote =
        origin.verdict === 'High-Risk Phishing' || origin.scamType.toLowerCase().includes('phish')
          ? ' Never click links or share OTP passcodes, logins, or card details.'
          : ' Block the sender and do not move to private apps or send payments.';
      const msg = `DO NOT REPLY ALERT (${origin.channel} · ${origin.scamType}): Messages from ${origin.ipAddress} (${origin.actorMode}) are fraudulent. Why not to reply: ${botNote}${phishNote}`;
      await handleDispatchRecipientAlerts([origin], msg, 'Do-Not-Reply Alert');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to send Do-Not-Reply alert.');
    } finally {
      setActionBusyId(null);
    }
  };

  const closePdfDownloadModal = () => {
    setPdfDownloadReady((prev) => {
      if (prev?.blobUrl) {
        URL.revokeObjectURL(prev.blobUrl);
      }
      return null;
    });
  };

  const executeSourcePdfDownload = async () => {
    setDownloadingPdf(true);
    setBannerError(null);
    try {
      const [ticketRes, pdfRes] = await Promise.all([
        authorizedFetch('/api/designer/source-pdf-ticket', { method: 'POST' }),
        authorizedFetch('/api/designer/source-pdf'),
      ]);

      if (!pdfRes.ok) {
        const errData = (await pdfRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Unable to generate source code PDF.');
      }
      if (!ticketRes.ok) {
        const errData = (await ticketRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Unable to authorize source code PDF download link.');
      }

      const ticketData = (await ticketRes.json()) as {
        downloadUrl: string;
        inlineUrl: string;
      };
      const fileCount = pdfRes.headers.get('X-Source-Files');
      const pageCount = pdfRes.headers.get('X-Source-Pages');
      const blob = await pdfRes.blob();
      const blobUrl = URL.createObjectURL(blob);

      setPdfDownloadReady((prev) => {
        if (prev?.blobUrl) {
          URL.revokeObjectURL(prev.blobUrl);
        }
        return {
          downloadUrl: ticketData.downloadUrl,
          inlineUrl: ticketData.inlineUrl,
          blobUrl,
          fileCount,
          pageCount,
        };
      });

      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'sentineltrace-source-code.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();

      setBannerSuccess('SentinelTrace source code PDF is ready to save.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to download source code PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadSourcePdf = async () => {
    if (!user) {
      setBannerError(
        'Sign in with Google as the original designer and unlock your code to download the source code PDF.'
      );
      return;
    }
    if (!canEdit) {
      pendingPdfDownloadRef.current = true;
      setPendingPdfDownload(true);
      setDesignerModalOpen(true);
      return;
    }
    await executeSourcePdfDownload();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: Zone 1 Brand — Zone 2 5 Nav Links — Zone 3 1 Primary CTA */}
      <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SentinelTrace
          </a>

          {user && (
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              {(
                [
                  ['overview', 'Overview'],
                  ['ip-locator', 'IP Locator'],
                  ['clusters', 'Script Clusters'],
                  ['protection', 'Protection Ledger'],
                  ['report', 'Intel Report'],
                ] as [ActiveTab, string][]
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tabId
                      ? 'border-blue-700 text-slate-900 font-semibold'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setAnalyzerOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Analyze Campaign
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy || !authReady}
                onClick={handleSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {authBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogIn className="w-3.5 h-3.5" />}
                Analyst Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Verified Access Gate when unauthenticated */}
      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Verifying session security...</span>
          </div>
        </main>
      ) : !user ? (
        <main className="flex-1 flex flex-col items-center justify-center p-6 gap-6">
          <div className="max-w-4xl w-full bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
                <Lock className="w-4 h-4" />
                <span>Protected Trust & Safety Workspace</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight text-balance">
                Verify your identity to access threat intelligence & IP tracing
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                To prevent scammers from accessing victim protection records, inspecting detection rules, or flooding analysis endpoints, all intelligence tools require verified Google authentication.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-900 block">Cryptographic Token Gate</span>
                <p className="text-xs text-slate-500">
                  Every backend API call verifies a signed Google session token before execution.
                </p>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-900 block">Anti-Flood Quarantine</span>
                <p className="text-xs text-slate-500">
                  Automated rate limiting blocks bot floods and probing IPs for 15 minutes.
                </p>
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-900 block">Strict Tenant Isolation</span>
                <p className="text-xs text-slate-500">
                  Database rules isolate all tracked origins and alerts strictly to your verified UID.
                </p>
              </div>
            </div>

            {bannerError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {bannerError}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignIn}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {authBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                  Sign in with Google
                </button>
                <PWAInstallButton variant="landing" />
                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadSourcePdf}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                  ) : (
                    <FileDown className="w-4 h-4 text-blue-700" />
                  )}
                  Download Code PDF
                </button>
              </div>
              <span className="text-xs text-slate-500">
                Free to install · Verified email required to sign in.
              </span>
            </div>
          </div>

          <div className="max-w-4xl w-full">
            <HowItWorksVisual
              compact
              onDownloadCodePdf={handleDownloadSourcePdf}
              downloadingPdf={downloadingPdf}
            />
          </div>
        </main>
      ) : (
        <>
          {/* Mobile Navigation Strip */}
          <div className="no-print md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
            {(
              [
                ['overview', 'Overview'],
                ['ip-locator', 'IP Locator'],
                ['clusters', 'Script Clusters'],
                ['protection', 'Protection Ledger'],
                ['report', 'Intel Report'],
                ['security', 'Security Shield'],
              ] as [ActiveTab, string][]
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  activeTab === tabId
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Authenticated Workspace */}
          <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
            {/* Workspace Toolbar */}
            <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="space-y-0.5">
                <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight text-balance">
                  Mass-Message Origin & Scam Pattern Intelligence
                </h1>
                <p className="text-sm text-slate-600">
                  Pinpoint sender IPs reaching hundreds of people, cluster repeated conversation scripts, and block fraud campaigns.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                {!seededDemo && canEdit && (
                  <button
                    type="button"
                    disabled={seeding}
                    onClick={handleSeedDemoData}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {seeding ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Database className="w-3.5 h-3.5" />
                    )}
                    Load Sample Threat Dataset
                  </button>
                )}

                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadSourcePdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {downloadingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                  ) : (
                    <FileDown className="w-3.5 h-3.5 text-blue-700" />
                  )}
                  Download Code PDF
                </button>

                {canEdit ? (
                  <button
                    type="button"
                    onClick={handleLockDesignerEdit}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Designer Edit Active · Lock
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDesignerModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {(designerStatus?.isOriginalDesigner ??
                    (user.email || '').trim().toLowerCase() === 'theecoop1@gmail.com')
                      ? 'Read-Only · Unlock Edit'
                      : 'Read-Only Mode'}
                  </button>
                )}

                <PWAInstallButton variant="toolbar" />

                <button
                  type="button"
                  onClick={() => setActiveTab('security')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Shield Active
                </button>

                <div className="flex items-center gap-3 text-xs text-slate-600 pl-1">
                  <span className="truncate max-w-[180px] font-medium text-slate-800">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            </div>

            {bannerError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-3">
                <span>{bannerError}</span>
                <button
                  type="button"
                  onClick={() => setBannerError(null)}
                  className="text-xs font-semibold underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {bannerSuccess && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center justify-between gap-3">
                <span>{bannerSuccess}</span>
                <button
                  type="button"
                  onClick={() => setBannerSuccess(null)}
                  className="text-xs font-semibold underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* TAB 1: OVERVIEW */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
                  <div className="p-5">
                    <span className="text-xs font-medium text-slate-500">Tracked Single Origins</span>
                    <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {kpis.totalOrigins}
                    </p>
                    <span className="text-xs text-slate-500 mt-1 block tabular-nums">
                      {kpis.activeThreatOrigins} active or under review
                    </span>
                  </div>

                  <div className="p-5">
                    <span className="text-xs font-medium text-slate-500">Recipients Targeted</span>
                    <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {kpis.totalRecipients.toLocaleString()}
                    </p>
                    <span className="text-xs text-slate-500 mt-1 block">
                      People reached across tracked IPs
                    </span>
                  </div>

                  <div className="p-5">
                    <span className="text-xs font-medium text-slate-500">Repeated Script Matches</span>
                    <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {kpis.totalClusterMatches.toLocaleString()}
                    </p>
                    <span className="text-xs text-slate-500 mt-1 block tabular-nums">
                      Across {clusters.length} conversation templates
                    </span>
                  </div>

                  <div className="p-5">
                    <span className="text-xs font-medium text-slate-500">People Protected</span>
                    <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                      {kpis.totalProtected.toLocaleString()}
                    </p>
                    <span className="text-xs text-slate-500 mt-1 block">
                      Warned or shielded by origin blocks
                    </span>
                  </div>
                </div>

                {/* Map + Selected Origin Inspector */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
                  <div className="xl:col-span-7 flex flex-col">
                    <WorldPinpointMap
                      origins={filteredOrigins}
                      selectedOriginId={selectedOriginId}
                      onSelectOrigin={(id) => setSelectedOriginId(id)}
                    />
                  </div>

                  <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
                    {selectedOrigin ? (
                      <>
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <span className="text-xs font-medium text-slate-500">
                                Selected Origin Inspector
                              </span>
                              <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                                {selectedOrigin.label}
                              </h2>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${verdictStyle(
                                selectedOrigin.verdict
                              )}`}
                            >
                              {selectedOrigin.verdict === 'Legitimate' ? (
                                <ShieldCheck className="w-4 h-4" />
                              ) : (
                                <ShieldAlert className="w-4 h-4" />
                              )}
                              {selectedOrigin.verdict}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                            <div>
                              <span className="text-slate-500 block">Assigned IP</span>
                              <span className="font-mono font-semibold text-slate-900">
                                {selectedOrigin.ipAddress}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Transaction Mode</span>
                              <span
                                className={`font-semibold ${
                                  selectedOrigin.actorMode === 'Automated Bot'
                                    ? 'text-red-700'
                                    : selectedOrigin.actorMode === 'Hybrid Bot-to-Live'
                                      ? 'text-amber-700'
                                      : selectedOrigin.actorMode === 'Legitimate Automated System'
                                        ? 'text-emerald-700'
                                        : 'text-sky-700'
                                }`}
                              >
                                {selectedOrigin.actorMode}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Location & ASN</span>
                              <span className="font-medium text-slate-900">
                                {selectedOrigin.locationName} · {selectedOrigin.asn}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Volume & Similarity</span>
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {selectedOrigin.recipientsReached} targets · {selectedOrigin.similarityPct}% match
                              </span>
                            </div>
                          </div>

                          <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                            <span className="font-semibold text-slate-900">Method Used: </span>
                            <span>{selectedOrigin.transactionMethod}</span>
                          </div>

                          <div className="space-y-1">
                            <span className="text-xs font-medium text-slate-500">
                              Repeated Script Pattern
                            </span>
                            <p className="text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                              {selectedOrigin.repeatedScript}
                            </p>
                          </div>

                          <div className="space-y-1">
                            <span className="text-xs font-medium text-slate-500">
                              Protection Advisory
                            </span>
                            <p className="text-xs text-slate-700 leading-relaxed">
                              {selectedOrigin.protectionAdvisory}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          {canEdit ? (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  disabled={actionBusyId === selectedOrigin.id}
                                  onClick={() => handleRefreshOriginIp(selectedOrigin)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  <Crosshair className="w-3.5 h-3.5" />
                                  Verify IP Live
                                </button>

                                {selectedOrigin.verdict === 'Legitimate' ||
                                selectedOrigin.actorMode === 'Legitimate Automated System' ||
                                selectedOrigin.status === 'Verified Safe' ? (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg whitespace-nowrap">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Do Not Block · Verified Automated System
                                  </span>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={actionBusyId === selectedOrigin.id}
                                      onClick={() => handleQuickSendDoNotReply(selectedOrigin)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap"
                                    >
                                      <Send className="w-3.5 h-3.5" />
                                      Send Do-Not-Reply Alert
                                    </button>
                                    {selectedOrigin.status !== 'Blocked' && (
                                      <button
                                        type="button"
                                        disabled={actionBusyId === selectedOrigin.id}
                                        onClick={() => handleBlockAndWarnOrigin(selectedOrigin)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap"
                                      >
                                        <ShieldBan className="w-3.5 h-3.5" />
                                        Block & Warn Targets
                                      </button>
                                    )}
                                    {selectedOrigin.status === 'Under Review' && (
                                      <button
                                        type="button"
                                        disabled={actionBusyId === selectedOrigin.id}
                                        onClick={() => handleMarkVerifiedSafe(selectedOrigin)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                                      >
                                        <ShieldCheck className="w-3.5 h-3.5" />
                                        Mark Verified Safe
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>

                              <button
                                type="button"
                                disabled={actionBusyId === selectedOrigin.id}
                                onClick={() => handleDeleteOrigin(selectedOrigin.id)}
                                aria-label="Delete origin"
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDesignerModalOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Read-Only Mode · Unlock Original Designer Code to Edit
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center text-center py-10 space-y-2">
                        <MapPin className="w-6 h-6 text-slate-400" />
                        <p className="text-sm font-medium text-slate-800">No origin selected</p>
                        <p className="text-xs text-slate-500">
                          Load the sample threat dataset or analyze a new batch to pinpoint scam origins.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tracked Origins High-Density Table */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-base font-semibold text-slate-900">
                        Tracked Single-Location Origins
                      </h2>
                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        {(['All', 'Active Threat', 'Under Review', 'Blocked', 'Verified Safe'] as const).map((status) => (
                          <button
                            key={status}
                            type="button"
                            onClick={() => setStatusFilter(status)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                              statusFilter === status
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {status}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="relative w-full md:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter IP, city, ASN, or scam type..."
                        className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {loadingData ? (
                    <div className="p-8 space-y-3">
                      {[1, 2, 3].map((row) => (
                        <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
                      ))}
                    </div>
                  ) : filteredOrigins.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                      <p className="text-sm font-medium text-slate-800">
                        No tracked origins match your current view.
                      </p>
                      <p className="text-xs text-slate-500">
                        Analyze a new message batch or load the sample threat dataset to begin tracking scam origins.
                      </p>
                      <div className="flex justify-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setAnalyzerOpen(true)}
                          className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors"
                        >
                          Analyze Campaign
                        </button>
                        {!seededDemo && (
                          <button
                            type="button"
                            onClick={handleSeedDemoData}
                            className="px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                          >
                            Load Sample Threat Dataset
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                            <th className="py-3 px-4">Assigned IP</th>
                            <th className="py-3 px-4">Origin & Location</th>
                            <th className="py-3 px-4">Live / Bot & Method</th>
                            <th className="py-3 px-4 text-right">Recipients</th>
                            <th className="py-3 px-4 text-right">Script Match</th>
                            <th className="py-3 px-4 text-right">Risk</th>
                            <th className="py-3 px-4">Verdict & Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-sm">
                          {filteredOrigins.map((origin) => {
                            const isSelected = origin.id === selectedOriginId;
                            return (
                              <tr
                                key={origin.id}
                                onClick={() => setSelectedOriginId(origin.id)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                                }`}
                              >
                                <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                                  {origin.ipAddress}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="font-medium text-slate-900 truncate max-w-[210px]">
                                    {origin.label}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate max-w-[210px]">
                                    {origin.locationName} · {origin.channel}
                                  </div>
                                </td>
                                <td className="py-3 px-4">
                                  <div
                                    className={`text-xs font-semibold whitespace-nowrap ${
                                      origin.actorMode === 'Automated Bot'
                                        ? 'text-red-700'
                                        : origin.actorMode === 'Hybrid Bot-to-Live'
                                          ? 'text-amber-700'
                                          : origin.actorMode === 'Legitimate Automated System'
                                            ? 'text-emerald-700'
                                            : 'text-sky-700'
                                    }`}
                                  >
                                    {origin.actorMode}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate max-w-[230px]">
                                    {origin.transactionMethod}
                                  </div>
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                                  {origin.recipientsReached.toLocaleString()}
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-xs text-slate-900 tabular-nums whitespace-nowrap">
                                  {origin.similarityPct}%
                                </td>
                                <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                                  <span
                                    className={
                                      origin.riskScore >= 80
                                        ? 'text-red-700'
                                        : origin.riskScore >= 50
                                          ? 'text-amber-700'
                                          : 'text-emerald-700'
                                    }
                                  >
                                    {origin.riskScore}/100
                                  </span>
                                </td>
                                <td className="py-3 px-4 text-xs whitespace-nowrap">
                                  <div
                                    className={`inline-flex items-center gap-1.5 font-semibold ${verdictStyle(
                                      origin.verdict
                                    )}`}
                                  >
                                    {origin.verdict === 'Legitimate' ? (
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                    ) : (
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                    )}
                                    <span>{origin.verdict}</span>
                                    <span className="text-slate-400 font-normal">·</span>
                                    <span className="text-slate-600 font-normal">{origin.status}</span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <HowItWorksVisual
                  compact
                  onDownloadCodePdf={handleDownloadSourcePdf}
                  downloadingPdf={downloadingPdf}
                />
              </div>
            )}

            {/* TAB 2: IP LOCATOR */}
            {activeTab === 'ip-locator' && (
              <IpPinpointPanel
                origins={origins}
                selectedOriginId={selectedOriginId}
                onSelectOrigin={(id) => setSelectedOriginId(id)}
                onCreateOriginFromIp={handleCreateOriginFromIp}
                isAuthenticated={Boolean(user)}
                canEdit={canEdit}
              />
            )}

            {/* TAB 3: SCRIPT CLUSTERS */}
            {activeTab === 'clusters' && (
              <ScriptClustersView clusters={clusters} origins={origins} />
            )}

            {/* TAB 4: PROTECTION LEDGER */}
            {activeTab === 'protection' && (
              <ProtectionLedgerView
                alerts={alerts}
                origins={origins}
                onResolveAlert={handleResolveAlert}
                onDispatchRecipientAlerts={handleDispatchRecipientAlerts}
                isAuthenticated={Boolean(user)}
                canEdit={canEdit}
              />
            )}

            {/* TAB 5: CONSOLIDATED INTELLIGENCE REPORT */}
            {activeTab === 'report' && (
              <IntelligenceReportView
                origins={origins}
                clusters={clusters}
                alerts={alerts}
                securityBlocks={securityBlocks}
                analystEmail={user.email || 'Analyst'}
              />
            )}

            {/* SECURITY SHIELD VIEW */}
            {activeTab === 'security' && (
              <SecurityShieldView
                securityBlocks={securityBlocks}
                safeAutomatedOrigins={safeAutomatedOrigins}
                canEdit={canEdit}
                onAddSecurityBlock={(ip, reason) => handleAddSecurityBlock(ip, reason, 'Manual')}
                onReleaseSecurityBlock={handleReleaseSecurityBlock}
              />
            )}
          </main>

          <CampaignAnalyzerModal
            isOpen={analyzerOpen}
            onClose={() => setAnalyzerOpen(false)}
            isAuthenticated={Boolean(user)}
            canEdit={canEdit}
            onSaveAnalyzedCampaign={handleSaveAnalyzedCampaign}
          />

          <DesignerLockModal
            isOpen={designerModalOpen}
            onClose={() => {
              setDesignerModalOpen(false);
              pendingPdfDownloadRef.current = false;
              setPendingPdfDownload(false);
            }}
            status={designerStatus}
            analystEmail={user.email || 'Analyst'}
            pendingActionLabel={
              pendingPdfDownload ? 'download the complete Source Code PDF' : null
            }
            onRefreshStatus={refreshDesignerStatus}
            onSwitchAccount={handleSwitchGoogleAccount}
            onUnlocked={async () => {
              await refreshDesignerStatus();
              if (pendingPdfDownloadRef.current || pendingPdfDownload) {
                pendingPdfDownloadRef.current = false;
                setPendingPdfDownload(false);
                await executeSourcePdfDownload();
              } else {
                setBannerSuccess('Original designer edit mode unlocked (encrypted AES-256-GCM session active).');
              }
            }}
          />

          {pdfDownloadReady && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="source-pdf-ready-title"
            >
              <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[90vh]">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h2 id="source-pdf-ready-title" className="text-base font-semibold text-slate-900">
                      SentinelTrace Source Code PDF Ready
                    </h2>
                    <p className="text-xs text-slate-500">
                      {pdfDownloadReady.fileCount && pdfDownloadReady.pageCount
                        ? `${pdfDownloadReady.fileCount} source files · ${pdfDownloadReady.pageCount} pages (secrets excluded)`
                        : 'Complete source code export (secrets excluded)'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closePdfDownloadModal}
                    aria-label="Close source PDF dialog"
                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={pdfDownloadReady.downloadUrl}
                      download="sentineltrace-source-code.pdf"
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Download Code PDF
                    </a>
                    <a
                      href={pdfDownloadReady.blobUrl}
                      download="sentineltrace-source-code.pdf"
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5 text-slate-700" />
                      Save Local Copy
                    </a>
                    <a
                      href={pdfDownloadReady.inlineUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-slate-700" />
                      Open in New Tab
                    </a>
                  </div>
                  <span className="text-xs text-slate-500">
                    If your browser blocks automatic downloads, click Download Code PDF above or use the PDF toolbar below.
                  </span>
                </div>

                <div className="p-4 flex-1 overflow-hidden bg-slate-100">
                  <iframe
                    src={pdfDownloadReady.blobUrl}
                    title="SentinelTrace Source Code PDF Preview"
                    className="w-full h-[58vh] rounded-lg border border-slate-300 bg-white"
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <OfflineIndicator />
    </div>
  );
}
