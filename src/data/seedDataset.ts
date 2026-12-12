import type {
  ActorMode,
  AlertActionType,
  AlertStatus,
  ChannelType,
  ConversationStage,
  OriginStatus,
  VerdictType,
} from '../types';

export interface SeedOrigin {
  id: string;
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
}

export interface SeedCluster {
  id: string;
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
}

export interface SeedAlert {
  id: string;
  originId: string;
  title: string;
  actionType: AlertActionType;
  recipientsProtected: number;
  advisoryText: string;
  status: AlertStatus;
}

export const SEED_ORIGINS: SeedOrigin[] = [
  {
    id: 'orig_lagos_voip',
    label: 'Lagos VoIP Relay · Bulk Opener',
    locationName: 'Lagos, LA, NG',
    ipAddress: '197.210.70.44',
    asn: 'AS37148',
    isp: 'Globacom Limited',
    latitude: 6.4541,
    longitude: 3.3947,
    ipOrGateway: '197.210.70.44 · SIP Trunk 14',
    channel: 'WhatsApp',
    recipientsReached: 684,
    messagesSent: 2140,
    scamType: 'Investment / Pig Butchering',
    riskScore: 96,
    verdict: 'Confirmed Scam',
    status: 'Active Threat',
    repeatedScript:
      'Hi [NAME], sorry to bother you—is this [ALT_NAME]? I think my assistant saved the wrong number for our Hong Kong wine & gold briefing. You seem very polite anyway, where are you based?',
    similarityPct: 94,
    iocs: ['t.me/aurum_vip_desk', '+852-5190-4418', 'usdt-trc20:TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE'],
    protectionAdvisory:
      'Automated "wrong number" rapport opener sent to 684 distinct targets from a single relay. Do not engage or move to Telegram; block sender and discard investment offers.',
    protectedCount: 410,
    actorMode: 'Hybrid Bot-to-Live',
    transactionMethod: 'SIP/VoIP Auto-Dialer Hook + Live Telegram Handoff (94% Script Match)',
  },
  {
    id: 'orig_frankfurt_vps',
    label: 'Frankfurt Cloud Smishing Node',
    locationName: 'Frankfurt am Main, HE, DE',
    ipAddress: '185.220.101.4',
    asn: 'AS205100',
    isp: 'F3 Netze e.V. Cloud Relay',
    latitude: 50.1109,
    longitude: 8.6821,
    ipOrGateway: '185.220.101.4 · SMPP Gateway',
    channel: 'SMS',
    recipientsReached: 1120,
    messagesSent: 1590,
    scamType: 'Delivery Smishing',
    riskScore: 93,
    verdict: 'High-Risk Phishing',
    status: 'Active Threat',
    repeatedScript:
      '[CARRIER_BRAND] Alert: Package #[TRACK_ID] cannot be delivered due to an incomplete street number. Confirm your address and $0.30 redelivery fee within 12h at [MALICIOUS_URL]',
    similarityPct: 97,
    iocs: ['usps-track-redelivery[.]top', 'dhl-parcel-confirm[.]xyz', '185.220.101.4'],
    protectionAdvisory:
      'Credential and payment card harvesting smishing wave targeting 1,120 mobile subscribers. Never click redelivery links in unsolicited SMS; verify tracking only at official carrier domains.',
    protectedCount: 890,
    actorMode: 'Automated Bot',
    transactionMethod: 'SMPP Bulk SMS Bot · Hosting ASN + 97% Token Substitution',
  },
  {
    id: 'orig_singapore_tg',
    label: 'Singapore Task-Scam Bot Hub',
    locationName: 'Singapore, SG',
    ipAddress: '128.199.142.88',
    asn: 'AS14061',
    isp: 'DigitalOcean LLC',
    latitude: 1.3521,
    longitude: 103.8198,
    ipOrGateway: '128.199.142.88 · Bot Cluster',
    channel: 'Telegram',
    recipientsReached: 518,
    messagesSent: 1875,
    scamType: 'Task / Job Scam',
    riskScore: 91,
    verdict: 'Confirmed Scam',
    status: 'Under Review',
    repeatedScript:
      'Hello! Our [AGENCY_NAME] recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($180-$420/day, 45 mins). Reply YES to receive your training wallet code.',
    similarityPct: 92,
    iocs: ['recruit-apollomedia[.]cc', 'TG:@hr_claire_882', '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'],
    protectionAdvisory:
      'Advance-fee "task scam" lures victims with small initial payouts before demanding USDT deposits to unlock frozen task tiers. Legitimate employers never require crypto deposits to get paid.',
    protectedCount: 315,
    actorMode: 'Automated Bot',
    transactionMethod: 'Telegram Bot API Cluster · Cloud VPS AS14061 + Burst Cadence',
  },
  {
    id: 'orig_ashburn_otp',
    label: 'Ashburn Proxy · Bank OTP Harvester',
    locationName: 'Ashburn, VA, US',
    ipAddress: '54.236.112.19',
    asn: 'AS14618',
    isp: 'Amazon.com, Inc. (AWS EC2)',
    latitude: 39.0438,
    longitude: -77.4874,
    ipOrGateway: '54.236.112.19 · SMTP/SMS API',
    channel: 'Mixed',
    recipientsReached: 392,
    messagesSent: 784,
    scamType: 'Bank OTP Phishing',
    riskScore: 95,
    verdict: 'High-Risk Phishing',
    status: 'Blocked',
    repeatedScript:
      '[BANK_NAME] Fraud Prevention: A $[AMOUNT] wire transfer was attempted from [CITY]. If this was NOT you, reply STOP or authenticate immediately at [PHISH_URL] to lock your card.',
    similarityPct: 98,
    iocs: ['secure-chase-verify[.]com', '54.236.112.19', '+1-833-490-7721'],
    protectionAdvisory:
      'High-urgency bank impersonation script attempting real-time OTP and login capture. Origin IP blocked at gateway; never share one-time passcodes or log in via SMS links.',
    protectedCount: 392,
    actorMode: 'Automated Bot',
    transactionMethod: 'AWS EC2 API Relay · 98% Boilerplate Phishing Script',
  },
  {
    id: 'orig_austin_clinic',
    label: 'Austin Patient Portal Relay',
    locationName: 'Austin, TX, US',
    ipAddress: '104.16.132.229',
    asn: 'AS13335',
    isp: 'Cloudflare, Inc.',
    latitude: 30.2672,
    longitude: -97.7431,
    ipOrGateway: '104.16.132.229 · Verified Sender',
    channel: 'SMS',
    recipientsReached: 245,
    messagesSent: 245,
    scamType: 'Legitimate',
    riskScore: 8,
    verdict: 'Legitimate',
    status: 'Verified Safe',
    repeatedScript:
      'Reminder: You have an upcoming appointment at Central Health Clinic on [DATE] at [TIME]. Reply C to confirm or call our main desk at 512-555-0194.',
    similarityPct: 91,
    iocs: ['512-555-0194'],
    protectionAdvisory:
      'Verified legitimate automated appointment reminder system with explicit opt-in confirmation and no phishing URLs. Marked Do Not Block.',
    protectedCount: 0,
    actorMode: 'Legitimate Automated System',
    transactionMethod: 'Verified Healthcare SMS Scheduler · Opt-In Appointment Reminders',
  },
];

export const SEED_CLUSTERS: SeedCluster[] = [
  {
    id: 'cl_wrong_number_gold',
    originId: 'orig_lagos_voip',
    clusterName: 'Wrong-Number Crypto & Wine Briefing Hook',
    scamCategory: 'Investment / Pig Butchering',
    canonicalTemplate:
      'Hi [NAME], sorry to bother you—is this [ALT_NAME]? I think my assistant saved the wrong number for our [CITY] [ASSET] briefing. You seem very polite anyway, where are you based?',
    sampleMessages: [
      'Hi David, sorry to bother you—is this Elena? I think my assistant saved the wrong number for our Hong Kong wine & gold briefing. You seem very polite anyway, where are you based?',
      'Hi Sarah, sorry to bother you—is this Marcus? I think my assistant saved the wrong number for our Zurich gold futures briefing. You seem very polite anyway, where are you based?',
      'Hi Kevin, sorry to bother you—is this Chloe? I think my assistant saved the wrong number for our Singapore liquidity briefing. You seem very polite anyway, where are you based?',
    ],
    conversationStage: 'Initial Hook',
    matchCount: 1420,
    uniqueRecipients: 684,
    similarityScore: 94,
    verdict: 'Confirmed Scam',
  },
  {
    id: 'cl_usps_fee_smish',
    originId: 'orig_frankfurt_vps',
    clusterName: 'Redelivery Fee $0.30 Address Verification',
    scamCategory: 'Delivery Smishing',
    canonicalTemplate:
      '[CARRIER] Alert: Package #[TRACK_ID] cannot be delivered due to an incomplete street number. Confirm your address and $0.30 redelivery fee within 12h at [URL]',
    sampleMessages: [
      'USPS Alert: Package #US9402811 cannot be delivered due to an incomplete street number. Confirm your address and $0.30 redelivery fee within 12h at https://usps-track-redelivery.top/u19',
      'DHL Alert: Package #DH4410922 cannot be delivered due to an incomplete street number. Confirm your address and $0.30 redelivery fee within 12h at https://dhl-parcel-confirm.xyz/r88',
    ],
    conversationStage: 'Payment / Credential Trap',
    matchCount: 1590,
    uniqueRecipients: 1120,
    similarityScore: 97,
    verdict: 'High-Risk Phishing',
  },
  {
    id: 'cl_remote_task_usdt',
    originId: 'orig_singapore_tg',
    clusterName: 'Remote App-Rating Task Recruitment Funnel',
    scamCategory: 'Task / Job Scam',
    canonicalTemplate:
      'Hello! Our [AGENCY] recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($180-$420/day, 45 mins). Reply YES to receive your training wallet code.',
    sampleMessages: [
      'Hello! Our Apollo Media recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($180-$420/day, 45 mins). Reply YES to receive your training wallet code.',
      'Hello! Our Zenith Digital recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($180-$420/day, 45 mins). Reply YES to receive your training wallet code.',
    ],
    conversationStage: 'Trust & Rapport',
    matchCount: 1120,
    uniqueRecipients: 518,
    similarityScore: 92,
    verdict: 'Confirmed Scam',
  },
  {
    id: 'cl_bank_wire_otp',
    originId: 'orig_ashburn_otp',
    clusterName: 'Unauthorized Wire Transfer Card-Lock Trap',
    scamCategory: 'Bank OTP Phishing',
    canonicalTemplate:
      '[BANK] Fraud Prevention: A $[AMOUNT] wire transfer was attempted from [CITY]. If this was NOT you, reply STOP or authenticate immediately at [URL] to lock your card.',
    sampleMessages: [
      'Chase Fraud Prevention: A $1,840 wire transfer was attempted from Miami, FL. If this was NOT you, reply STOP or authenticate immediately at https://secure-chase-verify.com/lock',
      'Bank of America Fraud Prevention: A $2,490 wire transfer was attempted from Dallas, TX. If this was NOT you, reply STOP or authenticate immediately at https://secure-chase-verify.com/bofa',
    ],
    conversationStage: 'Urgency Escalation',
    matchCount: 784,
    uniqueRecipients: 392,
    similarityScore: 98,
    verdict: 'High-Risk Phishing',
  },
];

export const SEED_ALERTS: SeedAlert[] = [
  {
    id: 'al_block_ashburn',
    originId: 'orig_ashburn_otp',
    title: 'Blocked AWS Relay 54.236.112.19 & Warned 392 Targets',
    actionType: 'Block Origin',
    recipientsProtected: 392,
    advisoryText:
      'Origin IP 54.236.112.19 quarantined at carrier ingress. Alerted 392 targeted customers to ignore fraudulent wire-lock links.',
    status: 'Active',
  },
  {
    id: 'al_quarantine_smish',
    originId: 'orig_frankfurt_vps',
    title: 'Quarantined $0.30 Redelivery Smishing Template',
    actionType: 'Quarantine Script',
    recipientsProtected: 890,
    advisoryText:
      'Blocked outbound messages matching redelivery fee pattern across SMS gateways and flagged usps-track-redelivery.top.',
    status: 'Active',
  },
];
