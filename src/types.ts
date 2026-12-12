import type { Timestamp } from 'firebase/firestore';

export type VerdictType =
  | 'Confirmed Scam'
  | 'High-Risk Phishing'
  | 'Suspicious Mass'
  | 'Legitimate';

export type ChannelType = 'SMS' | 'WhatsApp' | 'Telegram' | 'Email' | 'Mixed';

export type OriginStatus = 'Active Threat' | 'Under Review' | 'Blocked' | 'Verified Safe';

export type ConversationStage =
  | 'Initial Hook'
  | 'Trust & Rapport'
  | 'Urgency Escalation'
  | 'Payment / Credential Trap';

export type AlertActionType =
  | 'Block Origin'
  | 'Quarantine Script'
  | 'Warn Recipients'
  | 'Report Carrier';

export type AlertStatus = 'Active' | 'Resolved';

export type ActorMode =
  | 'Automated Bot'
  | 'Live Human Operator'
  | 'Hybrid Bot-to-Live'
  | 'Legitimate Automated System';

export interface MessageOrigin {
  id: string;
  ownerId: string;
  label: string;
  locationName: string;
  ipAddress: string;
  asn: string;
  isp: string;
  latitude: number;
  longitude: number;
  ipOrGateway: string;
  channel: ChannelType;
  recipientsReached: number;
  messagesSent: number;
  scamType: string;
  riskScore: number;
  verdict: VerdictType;
  status: OriginStatus;
  repeatedScript: string;
  similarityPct: number;
  iocs: string[];
  protectionAdvisory: string;
  protectedCount: number;
  actorMode: ActorMode;
  transactionMethod: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ConversationCluster {
  id: string;
  ownerId: string;
  originId: string;
  clusterName: string;
  scamCategory: string;
  canonicalTemplate: string;
  sampleMessages: string[];
  conversationStage: ConversationStage;
  matchCount: number;
  uniqueRecipients: number;
  similarityScore: number;
  verdict: VerdictType;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProtectionAlert {
  id: string;
  ownerId: string;
  originId: string;
  title: string;
  actionType: AlertActionType;
  recipientsProtected: number;
  advisoryText: string;
  status: AlertStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface IpLookupResponse {
  ipAddress: string;
  locationName: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  asn: string;
  isp: string;
  org: string;
  timezone: string;
  connectionType: string;
  isHostingOrProxy: boolean;
  isLegitimateAutomatedProvider: boolean;
  ptrHostname: string | null;
  actorMode: ActorMode;
  shouldBlock: boolean;
  ipAssignmentMethod: string;
  extractedIps: string[];
}

export interface CampaignAnalysisResponse {
  verdict: VerdictType;
  riskScore: number;
  scamType: string;
  clusterName: string;
  canonicalTemplate: string;
  similarityPct: number;
  conversationStage: ConversationStage;
  actorMode: ActorMode;
  shouldBlock: boolean;
  blockDecision: 'Block & Warn' | 'Review Required' | 'Do Not Block';
  legitimacySignals: string[];
  assignedIp: string;
  deliveryMethod: string;
  detectionMethod: string;
  botIndicators: string[];
  iocs: string[];
  psychologicalTriggers: string[];
  explanation: string;
  protectionAdvisory: string;
}

export type BlockSource = 'Manual' | 'Auto-Throttle' | 'Scam Origin';
export type BlockStatus = 'Blocked' | 'Released';

export interface SecurityBlock {
  id: string;
  ownerId: string;
  ipAddress: string;
  reason: string;
  source: BlockSource;
  status: BlockStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ServerBlockedIpRule {
  ipAddress: string;
  reason: string;
  source: BlockSource;
  blockedAt: string;
  expiresAtMs: number | null;
  hitCount: number;
}

export interface ServerSecurityEvent {
  id: string;
  timestamp: string;
  callerIp: string;
  endpoint: string;
  action: string;
  detail: string;
}

export interface SecurityStatusResponse {
  callerIp: string;
  verifiedEmail: string;
  authEnforcement: boolean;
  rateLimitActive: boolean;
  ssrfGuardActive: boolean;
  originGuardActive: boolean;
  strictAllowlistEnabled: boolean;
  allowedEmails: string[];
  blockedIps: ServerBlockedIpRule[];
  recentEvents: ServerSecurityEvent[];
}

export interface IntelligenceBriefResponse {
  executiveSummary: string;
  attributionAssessment: string;
  crossOriginPatterns: string[];
  recommendedActions: string[];
}

export interface RecipientWarningDraft {
  alertTitle: string;
  alertMessage: string;
  whyNotReplyReasons: string[];
  recommendedSafeSteps: string[];
}

export interface DesignerStatusResponse {
  isOriginalDesigner: boolean;
  verifiedEmail?: string;
  codeConfigured: boolean;
  envConfigured: boolean;
  unlocked: boolean;
  encryptionScheme: string;
}
