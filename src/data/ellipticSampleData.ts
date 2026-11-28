import { GraphNode, GraphEdge, AnomalousRing } from '../types';

export const INITIAL_TIME_STEP = 12;
export const MAX_TIME_STEPS = 49;

// ─── Helpers ────────────────────────────────────────────────────────────────
const genAddr = (prefix: string, idx: number) =>
  `0x${prefix}${idx.toString(16).padStart(4, '0')}${Math.random().toString(16).slice(2, 6)}`;
const genTx = (step: number, i: number) =>
  `tx_${step}_${i.toString(16).padStart(4, '0')}`;

// Seeded pseudo-random to keep positions stable across renders
const seededRng = (() => {
  let s = 42;
  return () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
})();

/** Generates realistic node clusters for Elliptic & Kaggle AML topologies (~200 nodes, ~400 edges). */
export function generateBaseGraphData(): {
  nodes: GraphNode[];
  edges: GraphEdge[];
  rings: AnomalousRing[];
} {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  // ─── RING 1: Synthetic Identity Ring (10-node circular mule ring) ──────────
  const ring1Names = [
    'Mule-Alpha','Mule-Beta','Mule-Gamma','Mule-Delta','Mule-Epsilon',
    'Mule-Zeta','Mule-Eta','Mule-Theta','Mule-Iota','Mule-Kappa',
  ];
  const ring1Ids: string[] = [];
  ring1Names.forEach((name, i) => {
    const id = `node_syn_${i + 1}`;
    ring1Ids.push(id);
    const angle = (i / ring1Names.length) * Math.PI * 2;
    nodes.push({
      id, label: name,
      address: genAddr('7f', i + 10),
      type: 'mule',
      balance: 14.5 + i * 2.3,
      anomalyScore: 0.95 - i * 0.01,
      predictedClass: 'illicit',
      groundTruth: 'illicit',
      timeStep: 12,
      features: { inDegree: 4, outDegree: 4, transactedVolumeBtc: 88.4, feeRateSats: 42,
        avgNeighborRisk: 0.91, temporalVelocity: 18.2, burstScore: 0.88, circularityIndex: 0.96 },
      embedding: [Math.cos(angle) * 0.2 - 0.7 + (seededRng() - 0.5) * 0.1,
                   Math.sin(angle) * 0.2 + 0.5 + (seededRng() - 0.5) * 0.1],
      x: 220 + Math.cos(angle) * 110,
      y: 220 + Math.sin(angle) * 110,
    });
  });
  for (let i = 0; i < ring1Ids.length; i++) {
    const next = (i + 1) % ring1Ids.length;
    edges.push({ id: `edge_syn_${i}`, source: ring1Ids[i], target: ring1Ids[next],
      amount: 12.8 + i * 1.5, timestamp: Date.now() - (ring1Ids.length - i) * 60000, timeStep: 12,
      attentionWeight: 0.89 + seededRng() * 0.08, latencyMs: 1.2, isFlagged: true,
      txHash: genTx(12, 100 + i), anomalyContribution: 0.92 });
  }
  // Cross-links for dense mesh
  [[0,4],[1,6],[2,8],[3,7]].forEach(([a, b], k) => edges.push({
    id: `edge_syn_cross_${k}`, source: ring1Ids[a], target: ring1Ids[b],
    amount: 5.4 + k * 1.2, timestamp: Date.now() - 30000 - k * 5000, timeStep: 12,
    attentionWeight: 0.93 + seededRng() * 0.05, latencyMs: 1.1, isFlagged: true,
    txHash: genTx(12, 110 + k), anomalyContribution: 0.95 }));

  // ─── RING 2: Smurfing — 8 smurfs feeding 2 sinks ─────────────────────────
  const sink1Id = 'node_sink_ransomware';
  const sink2Id = 'node_sink_darkmarket';
  const sinkDefs = [
    { id: sink1Id, label: 'Darknet Ransomware Sink', addr: 'bc1qa9e334f89d34e2c019a84', x: 160, y: 480, bal: 142.8 },
    { id: sink2Id, label: 'DarkMarket Payout Sink',  addr: 'bc1qzk993mx1x5f4p3yvq0p', x: 280, y: 530, bal: 98.4 },
  ];
  sinkDefs.forEach(s => nodes.push({
    id: s.id, label: s.label, address: s.addr, type: 'sink',
    balance: s.bal, anomalyScore: 0.985, predictedClass: 'illicit', groundTruth: 'illicit',
    timeStep: 12,
    features: { inDegree: 8, outDegree: 1, transactedVolumeBtc: 420.5, feeRateSats: 65,
      avgNeighborRisk: 0.85, temporalVelocity: 34.0, burstScore: 0.95, circularityIndex: 0.12 },
    embedding: [-0.85 + seededRng() * 0.1, 0.45 + seededRng() * 0.1],
    x: s.x, y: s.y,
  }));

  const smurfNames = ['Smurf-A1','Smurf-A2','Smurf-A3','Smurf-A4','Smurf-A5','Smurf-A6','Smurf-A7','Smurf-A8'];
  const smurfIds: string[] = [];
  smurfNames.forEach((name, i) => {
    const id = `node_smurf_${i + 1}`;
    smurfIds.push(id);
    const angle = ((i - 3.5) / smurfNames.length) * (Math.PI * 0.9);
    nodes.push({
      id, label: name, address: genAddr('3c', 200 + i), type: 'mule',
      balance: 1.8 + seededRng() * 2, anomalyScore: 0.87 + seededRng() * 0.08,
      predictedClass: 'illicit', groundTruth: 'illicit', timeStep: 12,
      features: { inDegree: 1, outDegree: 2, transactedVolumeBtc: 9.8, feeRateSats: 38,
        avgNeighborRisk: 0.82, temporalVelocity: 14.5, burstScore: 0.91, circularityIndex: 0.05 },
      embedding: [-0.6 + seededRng() * 0.15, 0.25 + seededRng() * 0.15],
      x: 60 + Math.cos(angle) * 80, y: 350 + Math.sin(angle) * 70 + i * 20,
    });
    const targetSink = i < 5 ? sink1Id : sink2Id;
    edges.push({ id: `edge_smurf_sink_${i}`, source: id, target: targetSink,
      amount: 9.9, timestamp: Date.now() - i * 45000, timeStep: 12,
      attentionWeight: 0.92, latencyMs: 1.0, isFlagged: true,
      txHash: genTx(12, 200 + i), anomalyContribution: 0.89 });
  });

  // ─── RING 3: Peel Chain — 6 hops + 2 mixers ──────────────────────────────
  const mixer1Id = 'node_mixer_wasabi';
  const mixer2Id = 'node_mixer_tornado';
  const mixerDefs = [
    { id: mixer1Id, label: 'Mixer / CoinJoin Pool', addr: '0x881d40237659c251811cec9c364ef91dc08d300c', x: 480, y: 500, inD: 14, outD: 16, vol: 1850 },
    { id: mixer2Id, label: 'Tornado Cash Clone',    addr: '0xd90e2f925da726b50c4ed8d0fb90ad053324f31d', x: 390, y: 450, inD: 10, outD: 12, vol: 940 },
  ];
  mixerDefs.forEach(m => nodes.push({
    id: m.id, label: m.label, address: m.addr, type: 'mixer',
    balance: 530.0, anomalyScore: 0.96, predictedClass: 'illicit', groundTruth: 'illicit',
    timeStep: 12,
    features: { inDegree: m.inD, outDegree: m.outD, transactedVolumeBtc: m.vol, feeRateSats: 80,
      avgNeighborRisk: 0.79, temporalVelocity: 48.0, burstScore: 0.92, circularityIndex: 0.44 },
    embedding: [-0.3 + seededRng() * 0.1, -0.75 + seededRng() * 0.1],
    x: m.x, y: m.y,
  }));

  const peelNames = ['Peel-Hop-1','Peel-Hop-2','Peel-Hop-3','Peel-Hop-4','Peel-Hop-5','Peel-Hop-6'];
  const peelIds: string[] = [];
  peelNames.forEach((name, i) => {
    const id = `node_peel_${i + 1}`;
    peelIds.push(id);
    nodes.push({
      id, label: name, address: genAddr('bc', 400 + i), type: 'mule',
      balance: 28.0 - i * 4.0, anomalyScore: 0.89 - i * 0.03,
      predictedClass: 'illicit', groundTruth: 'illicit', timeStep: 12,
      features: { inDegree: 1, outDegree: 2, transactedVolumeBtc: 55 - i * 8, feeRateSats: 32,
        avgNeighborRisk: 0.75, temporalVelocity: 12.0, burstScore: 0.83, circularityIndex: 0.15 },
      embedding: [-0.1 - i * 0.08, -0.5 - i * 0.06],
      x: 290 + i * 55, y: 400 + (i % 2 === 0 ? 25 : -25),
    });
  });
  for (let i = 0; i < peelIds.length - 1; i++) {
    edges.push({ id: `edge_peel_${i}`, source: peelIds[i], target: peelIds[i + 1],
      amount: 20 - i * 2.5, timestamp: Date.now() - (7 - i) * 80000, timeStep: 12,
      attentionWeight: 0.86, latencyMs: 0.9, isFlagged: true,
      txHash: genTx(12, 300 + i), anomalyContribution: 0.88 });
    const targetMixer = i % 2 === 0 ? mixer1Id : mixer2Id;
    edges.push({ id: `edge_peel_mixer_${i}`, source: peelIds[i], target: targetMixer,
      amount: 3.5, timestamp: Date.now() - (7 - i) * 75000, timeStep: 12,
      attentionWeight: 0.91, latencyMs: 1.1, isFlagged: true,
      txHash: genTx(12, 350 + i), anomalyContribution: 0.93 });
  }
  edges.push({ id: `edge_peel_mixer_last`, source: peelIds[peelIds.length - 1], target: mixer1Id,
    amount: 8.2, timestamp: Date.now() - 20000, timeStep: 12,
    attentionWeight: 0.93, latencyMs: 1.0, isFlagged: true,
    txHash: genTx(12, 399), anomalyContribution: 0.96 });

  // ─── RING 4: Circular Mixing Loop (8-node CoinJoin tumbling ring) ─────────
  const cjHubId = 'node_coinjoin_hub';
  nodes.push({
    id: cjHubId, label: 'CoinJoin Coordinator Hub', address: '0xc0117801e8abe83d7a5ab3f96b78e02736c2d918',
    type: 'mixer', balance: 320.0, anomalyScore: 0.97, predictedClass: 'illicit',
    groundTruth: 'illicit', timeStep: 12,
    features: { inDegree: 8, outDegree: 8, transactedVolumeBtc: 650, feeRateSats: 90,
      avgNeighborRisk: 0.88, temporalVelocity: 60.0, burstScore: 0.95, circularityIndex: 0.78 },
    embedding: [-0.25 + seededRng() * 0.08, -0.6 + seededRng() * 0.08],
    x: 150, y: 180,
  });
  const cjNodeIds: string[] = [];
  for (let i = 0; i < 8; i++) {
    const id = `node_cj_${i + 1}`;
    cjNodeIds.push(id);
    const angle = (i / 8) * Math.PI * 2;
    nodes.push({
      id, label: `CoinJoin Participant ${i + 1}`, address: genAddr('cj', 500 + i),
      type: 'illicit', balance: 8.0 + seededRng() * 12,
      anomalyScore: 0.88 + seededRng() * 0.07, predictedClass: 'illicit',
      groundTruth: 'illicit', timeStep: 12,
      features: { inDegree: 2, outDegree: 2, transactedVolumeBtc: 25 + seededRng() * 15,
        feeRateSats: 55, avgNeighborRisk: 0.86, temporalVelocity: 22.0, burstScore: 0.89, circularityIndex: 0.72 },
      embedding: [-0.6 + Math.cos(angle) * 0.15, -0.5 + Math.sin(angle) * 0.15],
      x: 150 + Math.cos(angle) * 90, y: 180 + Math.sin(angle) * 90,
    });
    // Ring edges
    edges.push({ id: `edge_cj_ring_${i}`, source: id,
      target: cjNodeIds[(i + 1) % 8] || `node_cj_${((i + 1) % 8) + 1}`,
      amount: 10.5 + seededRng() * 5, timestamp: Date.now() - i * 30000, timeStep: 12,
      attentionWeight: 0.9 + seededRng() * 0.07, latencyMs: 1.3, isFlagged: true,
      txHash: genTx(12, 600 + i), anomalyContribution: 0.91 });
    // Spoke to hub
    edges.push({ id: `edge_cj_hub_${i}`, source: id, target: cjHubId,
      amount: 2.2 + seededRng() * 1.5, timestamp: Date.now() - i * 25000, timeStep: 12,
      attentionWeight: 0.94, latencyMs: 1.0, isFlagged: true,
      txHash: genTx(12, 620 + i), anomalyContribution: 0.93 });
  }

  // ─── RING 5: Two-tier Layered Smurfing Network ───────────────────────────
  const ultimateSinkId = 'node_ultimate_sink';
  nodes.push({
    id: ultimateSinkId, label: 'Ultimate Laundering Sink', address: 'bc1qxyz0fraudsink9999',
    type: 'sink', balance: 580.0, anomalyScore: 0.99, predictedClass: 'illicit',
    groundTruth: 'illicit', timeStep: 12,
    features: { inDegree: 3, outDegree: 0, transactedVolumeBtc: 820, feeRateSats: 70,
      avgNeighborRisk: 0.95, temporalVelocity: 10.0, burstScore: 0.98, circularityIndex: 0.02 },
    embedding: [-0.9, 0.7],
    x: 50, y: 350,
  });
  const tier2Ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const id = `node_t2agg_${i + 1}`;
    tier2Ids.push(id);
    nodes.push({
      id, label: `Tier-2 Aggregator ${i + 1}`, address: genAddr('t2', 700 + i),
      type: 'mule', balance: 55 + i * 20, anomalyScore: 0.91 + i * 0.02,
      predictedClass: 'illicit', groundTruth: 'illicit', timeStep: 12,
      features: { inDegree: 2, outDegree: 1, transactedVolumeBtc: 190, feeRateSats: 48,
        avgNeighborRisk: 0.9, temporalVelocity: 8.0, burstScore: 0.86, circularityIndex: 0.05 },
      embedding: [-0.78 + seededRng() * 0.1, 0.55 + seededRng() * 0.1],
      x: 90 + i * 70, y: 420,
    });
    edges.push({ id: `edge_t2_sink_${i}`, source: id, target: ultimateSinkId,
      amount: 85 + i * 15, timestamp: Date.now() - i * 60000, timeStep: 12,
      attentionWeight: 0.95, latencyMs: 1.4, isFlagged: true,
      txHash: genTx(12, 700 + i), anomalyContribution: 0.96 });
  }
  for (let i = 0; i < 6; i++) {
    const id = `node_t1col_${i + 1}`;
    const targetT2 = tier2Ids[Math.floor(i / 2)];
    nodes.push({
      id, label: `Tier-1 Collector ${i + 1}`, address: genAddr('t1', 720 + i),
      type: 'mule', balance: 9.5 + seededRng() * 3, anomalyScore: 0.84 + seededRng() * 0.08,
      predictedClass: 'illicit', groundTruth: 'illicit', timeStep: 12,
      features: { inDegree: 1, outDegree: 1, transactedVolumeBtc: 9.9, feeRateSats: 35,
        avgNeighborRisk: 0.8, temporalVelocity: 6.0, burstScore: 0.82, circularityIndex: 0.03 },
      embedding: [-0.65 + seededRng() * 0.12, 0.35 + seededRng() * 0.12],
      x: 50 + i * 60, y: 490,
    });
    edges.push({ id: `edge_t1_t2_${i}`, source: id, target: targetT2,
      amount: 9.9, timestamp: Date.now() - i * 20000, timeStep: 12,
      attentionWeight: 0.88, latencyMs: 1.1, isFlagged: true,
      txHash: genTx(12, 730 + i), anomalyContribution: 0.87 });
  }

  // ─── Licit Exchanges (10 nodes) ───────────────────────────────────────────
  const exchangeDefs = [
    { label: 'Coinbase Custody',       addr: '0x71C...49b2', x: 700, y: 130, bal: 1450 },
    { label: 'Kraken Settlement',      addr: '0x32e...88a1', x: 820, y: 180, bal: 980  },
    { label: 'Binance US Pool',        addr: '0x44d...11c0', x: 760, y: 270, bal: 2100 },
    { label: 'Bitstamp Treasury',      addr: '0x19a...55f4', x: 900, y: 220, bal: 640  },
    { label: 'Gemini Trust Custodian', addr: '0x55g...c831', x: 950, y: 130, bal: 870  },
    { label: 'FTX Successor Fund',     addr: '0x66f...d920', x: 1000, y: 270, bal: 320 },
    { label: 'Bitfinex Hot Wallet',    addr: '0x77b...e411', x: 870, y: 340, bal: 760  },
    { label: 'OKX Settlement Layer',   addr: '0x88o...f551', x: 960, y: 360, bal: 540  },
    { label: 'Bybit Treasury',         addr: '0x99b...a110', x: 700, y: 350, bal: 410  },
    { label: 'Crypto.com Prime',       addr: '0xaac...b220', x: 820, y: 390, bal: 290  },
  ];
  const exchangeIds: string[] = [];
  exchangeDefs.forEach((ex, i) => {
    const id = `node_exchange_${i + 1}`;
    exchangeIds.push(id);
    nodes.push({
      id, label: ex.label, address: ex.addr, type: 'licit',
      balance: ex.bal, anomalyScore: 0.02 + seededRng() * 0.05,
      predictedClass: 'licit', groundTruth: 'licit', timeStep: 12,
      features: { inDegree: 12 + i, outDegree: 11 + i, transactedVolumeBtc: ex.bal * 3,
        feeRateSats: 18 + seededRng() * 5, avgNeighborRisk: 0.04,
        temporalVelocity: 60.0, burstScore: 0.10, circularityIndex: 0.01 },
      embedding: [0.65 + seededRng() * 0.2, 0.1 + seededRng() * 0.3],
      x: ex.x, y: ex.y,
    });
  });
  // Exchange-to-exchange settlement flows
  for (let i = 0; i < exchangeIds.length - 1; i++) {
    edges.push({ id: `edge_exch_${i}`, source: exchangeIds[i], target: exchangeIds[i + 1],
      amount: 80 + i * 20, timestamp: Date.now() - (i + 1) * 25000, timeStep: 12,
      attentionWeight: 0.12 + seededRng() * 0.08, latencyMs: 0.7, isFlagged: false,
      txHash: genTx(12, 800 + i), anomalyContribution: 0.03 });
  }
  edges.push({ id: 'edge_exch_cross_1', source: exchangeIds[0], target: exchangeIds[4],
    amount: 220, timestamp: Date.now() - 10000, timeStep: 12,
    attentionWeight: 0.14, latencyMs: 0.75, isFlagged: false,
    txHash: genTx(12, 899), anomalyContribution: 0.02 });
  edges.push({ id: 'edge_exch_cross_2', source: exchangeIds[2], target: exchangeIds[7],
    amount: 150, timestamp: Date.now() - 18000, timeStep: 12,
    attentionWeight: 0.11, latencyMs: 0.72, isFlagged: false,
    txHash: genTx(12, 898), anomalyContribution: 0.02 });

  // ─── DeFi Protocols (8 nodes) ─────────────────────────────────────────────
  const defiDefs = [
    { label: 'Uniswap v3 Pool',    addr: '0xuni...3v01', x: 560, y: 480, bal: 3200, vol: 9800 },
    { label: 'Aave Lending Pool',  addr: '0xaav...e001', x: 650, y: 520, bal: 1800, vol: 5400 },
    { label: 'Compound Finance',   addr: '0xcmp...d001', x: 740, y: 560, bal: 1100, vol: 3300 },
    { label: 'MakerDAO Vault',     addr: '0xmkr...d001', x: 830, y: 530, bal: 2400, vol: 7200 },
    { label: 'Lido Staking Pool',  addr: '0xlid...o001', x: 920, y: 490, bal: 4100, vol: 12300 },
    { label: 'Curve Finance',      addr: '0xcrv...f001', x: 600, y: 600, bal: 2800, vol: 8400 },
    { label: '1inch Aggregator',   addr: '0x1in...c001', x: 700, y: 620, bal: 480,  vol: 1440 },
    { label: 'dYdX Perpetuals',    addr: '0xdyd...x001', x: 820, y: 610, bal: 920,  vol: 2760 },
  ];
  const defiIds: string[] = [];
  defiDefs.forEach((d, i) => {
    const id = `node_defi_${i + 1}`;
    defiIds.push(id);
    nodes.push({
      id, label: d.label, address: d.addr, type: 'licit',
      balance: d.bal, anomalyScore: 0.04 + seededRng() * 0.06,
      predictedClass: 'licit', groundTruth: 'licit', timeStep: 12,
      features: { inDegree: 20 + i * 2, outDegree: 19 + i * 2, transactedVolumeBtc: d.vol,
        feeRateSats: 25 + seededRng() * 10, avgNeighborRisk: 0.06,
        temporalVelocity: 80.0, burstScore: 0.08, circularityIndex: 0.03 },
      embedding: [0.5 + seededRng() * 0.2, -0.1 + seededRng() * 0.2],
      x: d.x, y: d.y,
    });
    // DeFi <-> Exchanges bridges
    edges.push({ id: `edge_defi_exch_${i}`, source: id,
      target: exchangeIds[i % exchangeIds.length],
      amount: 120 + seededRng() * 80, timestamp: Date.now() - i * 15000, timeStep: 12,
      attentionWeight: 0.16 + seededRng() * 0.08, latencyMs: 0.9, isFlagged: false,
      txHash: genTx(12, 900 + i), anomalyContribution: 0.04 });
  });

  // ─── Mining Pools (4 nodes) ───────────────────────────────────────────────
  const miningDefs = [
    { label: 'Foundry USA Pool',  addr: '0xfnd...y001', x: 860, y: 70  },
    { label: 'AntPool',           addr: '0xant...p001', x: 940, y: 100 },
    { label: 'F2Pool',            addr: '0xf2p...o001', x: 1010, y: 60 },
    { label: 'ViaBTC',            addr: '0xvbt...c001', x: 980, y: 160 },
  ];
  const miningIds: string[] = [];
  miningDefs.forEach((m, i) => {
    const id = `node_mining_${i + 1}`;
    miningIds.push(id);
    nodes.push({
      id, label: m.label, address: m.addr, type: 'licit',
      balance: 320 + seededRng() * 200, anomalyScore: 0.03 + seededRng() * 0.04,
      predictedClass: 'licit', groundTruth: 'licit', timeStep: 12,
      features: { inDegree: 2, outDegree: 15, transactedVolumeBtc: 500 + seededRng() * 300,
        feeRateSats: 12, avgNeighborRisk: 0.03, temporalVelocity: 8.0, burstScore: 0.05, circularityIndex: 0.00 },
      embedding: [0.8 + seededRng() * 0.1, 0.5 + seededRng() * 0.1],
      x: m.x, y: m.y,
    });
    edges.push({ id: `edge_mining_exch_${i}`, source: id,
      target: exchangeIds[i % 3],
      amount: 6.25 + seededRng() * 2, timestamp: Date.now() - i * 600000, timeStep: 12,
      attentionWeight: 0.10 + seededRng() * 0.05, latencyMs: 0.6, isFlagged: false,
      txHash: genTx(12, 950 + i), anomalyContribution: 0.02 });
  });

  // ─── Merchants (6 nodes) ──────────────────────────────────────────────────
  const merchantDefs = [
    { label: 'Shopify BTC Gateway',    addr: '0xshp...y001', x: 720, y: 530 },
    { label: 'BitPay Merchant Node',   addr: '0xbtp...y001', x: 800, y: 560 },
    { label: 'OpenNode Processor',     addr: '0xopn...d001', x: 880, y: 580 },
    { label: 'B2BinPay Corporate',     addr: '0xb2b...n001', x: 950, y: 550 },
    { label: 'CoinGate Payment Rail',  addr: '0xcgp...l001', x: 740, y: 620 },
    { label: 'NOWPayments Portal',     addr: '0xnow...p001', x: 840, y: 640 },
  ];
  const merchantIds: string[] = [];
  merchantDefs.forEach((m, i) => {
    const id = `node_merchant_${i + 1}`;
    merchantIds.push(id);
    nodes.push({
      id, label: m.label, address: m.addr, type: 'licit',
      balance: 80 + seededRng() * 120, anomalyScore: 0.04 + seededRng() * 0.05,
      predictedClass: 'licit', groundTruth: 'licit', timeStep: 12,
      features: { inDegree: 5 + i, outDegree: 4 + i, transactedVolumeBtc: 45 + seededRng() * 55,
        feeRateSats: 22, avgNeighborRisk: 0.05, temporalVelocity: 12.0, burstScore: 0.09, circularityIndex: 0.01 },
      embedding: [0.6 + seededRng() * 0.2, -0.3 + seededRng() * 0.2],
      x: m.x, y: m.y,
    });
    edges.push({ id: `edge_merchant_exch_${i}`, source: id,
      target: exchangeIds[i % exchangeIds.length],
      amount: 15 + seededRng() * 30, timestamp: Date.now() - i * 20000, timeStep: 12,
      attentionWeight: 0.13 + seededRng() * 0.06, latencyMs: 0.8, isFlagged: false,
      txHash: genTx(12, 970 + i), anomalyContribution: 0.03 });
  });

  // ─── Retail Investors (50 nodes) ──────────────────────────────────────────
  const retailIds: string[] = [];
  for (let i = 1; i <= 50; i++) {
    const id = `node_retail_${i}`;
    retailIds.push(id);
    nodes.push({
      id, label: `Retail Investor #${i}`, address: genAddr('1a', 1000 + i),
      type: 'licit', balance: 0.8 + seededRng() * 5,
      anomalyScore: 0.04 + seededRng() * 0.09, predictedClass: 'licit',
      groundTruth: 'licit', timeStep: 12,
      features: { inDegree: 1, outDegree: 1, transactedVolumeBtc: 1.5 + seededRng() * 3,
        feeRateSats: 20 + seededRng() * 6, avgNeighborRisk: 0.05,
        temporalVelocity: 2.0 + seededRng() * 2, burstScore: 0.07, circularityIndex: 0.00 },
      embedding: [0.7 + (seededRng() - 0.5) * 0.3, -0.1 + (seededRng() - 0.5) * 0.4],
      x: 560 + (i % 10) * 50, y: 50 + Math.floor(i / 10) * 110,
    });
    // Each retail investor connects to an exchange or DeFi
    const targetNode = i % 5 === 0
      ? defiIds[i % defiIds.length]
      : exchangeIds[i % exchangeIds.length];
    edges.push({ id: `edge_retail_${i}`, source: id, target: targetNode,
      amount: 0.5 + seededRng() * 2, timestamp: Date.now() - i * 8000, timeStep: 12,
      attentionWeight: 0.10 + seededRng() * 0.08, latencyMs: 0.65, isFlagged: false,
      txHash: genTx(12, 1100 + i), anomalyContribution: 0.02 });
  }

  // ─── Unknown / Suspicious Nodes (15 nodes) ────────────────────────────────
  const unknownIds: string[] = [];
  for (let i = 1; i <= 15; i++) {
    const id = `node_unknown_${i}`;
    unknownIds.push(id);
    const isCloserToIllicit = i <= 7;
    nodes.push({
      id, label: `Unverified Entity ${i}`, address: genAddr('uu', 1200 + i),
      type: 'unknown',
      balance: 5 + seededRng() * 40,
      anomalyScore: isCloserToIllicit ? 0.45 + seededRng() * 0.2 : 0.3 + seededRng() * 0.15,
      predictedClass: 'suspicious', groundTruth: 'unknown', timeStep: 12,
      features: { inDegree: 2 + Math.floor(seededRng() * 4), outDegree: 2 + Math.floor(seededRng() * 4),
        transactedVolumeBtc: 10 + seededRng() * 50, feeRateSats: 30 + seededRng() * 20,
        avgNeighborRisk: 0.3 + seededRng() * 0.3, temporalVelocity: 5 + seededRng() * 10,
        burstScore: 0.2 + seededRng() * 0.4, circularityIndex: 0.1 + seededRng() * 0.3 },
      embedding: [(seededRng() - 0.5) * 0.6, (seededRng() - 0.5) * 0.6],
      x: 380 + (i % 5) * 45, y: 240 + Math.floor(i / 5) * 90,
    });
    // Unknown nodes connect to both illicit and licit clusters
    if (isCloserToIllicit) {
      const illicitTargets = [...smurfIds, ...ring1Ids];
      edges.push({ id: `edge_unk_illicit_${i}`, source: id,
        target: illicitTargets[i % illicitTargets.length],
        amount: 4 + seededRng() * 10, timestamp: Date.now() - i * 30000, timeStep: 12,
        attentionWeight: 0.5 + seededRng() * 0.25, latencyMs: 1.2, isFlagged: true,
        txHash: genTx(12, 1300 + i), anomalyContribution: 0.5 + seededRng() * 0.2 });
    } else {
      edges.push({ id: `edge_unk_licit_${i}`, source: id,
        target: exchangeIds[i % exchangeIds.length],
        amount: 8 + seededRng() * 20, timestamp: Date.now() - i * 25000, timeStep: 12,
        attentionWeight: 0.25 + seededRng() * 0.2, latencyMs: 0.95, isFlagged: false,
        txHash: genTx(12, 1320 + i), anomalyContribution: 0.2 + seededRng() * 0.15 });
    }
  }

  // ─── Illicit → Licit cash-out attempts ────────────────────────────────────
  // Some illicit nodes try to send to exchanges (flagged moderate attention)
  [[sink1Id, 2], [mixer1Id, 5], [peelIds[5], 1]].forEach(([src, exchIdx], k) =>
    edges.push({ id: `edge_cashout_${k}`, source: String(src),
      target: exchangeIds[Number(exchIdx)],
      amount: 14 + seededRng() * 10, timestamp: Date.now() - 90000 - k * 15000, timeStep: 12,
      attentionWeight: 0.6 + seededRng() * 0.2, latencyMs: 1.5, isFlagged: true,
      txHash: genTx(12, 1400 + k), anomalyContribution: 0.65 + seededRng() * 0.1 }));

  // ─── Anomalous Rings Metadata ──────────────────────────────────────────────
  const rings: AnomalousRing[] = [
    {
      id: 'ring_aml_01',
      title: 'Synthetic Identity Ring (Credit Churn Syndicate)',
      patternType: 'Synthetic Identity Ring',
      riskScore: 0.94,
      totalVolume: 132.6,
      nodeIds: ring1Ids,
      edgeIds: edges.filter(e => e.id.startsWith('edge_syn')).map(e => e.id),
      detectionTime: '18 seconds ago',
      status: 'Flagged',
      timeStep: 12,
      explanation:
        'Circular fund transfer mesh identified across 10 synthetic identity mule nodes. Spatio-temporal message passing reveals circularity index of 0.96 and rapid transaction velocity with near-zero inter-arrival delta. GATv2 attention weights peak at 0.95 for the primary cycle edges.',
    },
    {
      id: 'ring_aml_02',
      title: 'Fan-In Smurfing (Under-$10k Structuring Syndicate)',
      patternType: 'Smurfing & Layering',
      riskScore: 0.98,
      totalVolume: 79.2,
      nodeIds: [...smurfIds, sink1Id, sink2Id],
      edgeIds: edges.filter(e => e.id.startsWith('edge_smurf')).map(e => e.id),
      detectionTime: '45 seconds ago',
      status: 'SAR Filed',
      timeStep: 12,
      explanation:
        '8 synchronized mule nodes depositing $9,900 / ~0.24 BTC equivalent into dual ransomware sinks to evade FinCEN CTR filing thresholds. High temporal burstiness (score 0.91) detected across sub-$10k structuring transactions.',
    },
    {
      id: 'ring_aml_03',
      title: 'Multi-Hop Peel Chain Exfiltration via CoinJoin Mixers',
      patternType: 'Peel Chain Exfiltration',
      riskScore: 0.93,
      totalVolume: 110.5,
      nodeIds: [...peelIds, mixer1Id, mixer2Id],
      edgeIds: edges.filter(e => e.id.startsWith('edge_peel')).map(e => e.id),
      detectionTime: '2 minutes ago',
      status: 'Investigating',
      timeStep: 12,
      explanation:
        'Classic laundering peel chain where 6 successive intermediate hops peel off ~3.5 BTC increments alternating between Wasabi and Tornado-style unhosted mixer pools while forwarding remaining balance down the chain.',
    },
    {
      id: 'ring_aml_04',
      title: 'CoinJoin Tumbling Ring (Circular Privacy Exploit)',
      patternType: 'Circular Mixing Loop',
      riskScore: 0.97,
      totalVolume: 215.3,
      nodeIds: [cjHubId, ...cjNodeIds],
      edgeIds: edges.filter(e => e.id.startsWith('edge_cj')).map(e => e.id),
      detectionTime: '7 minutes ago',
      status: 'Frozen',
      timeStep: 12,
      explanation:
        '8 CoinJoin participants form a circular mixing loop coordinated by a central hub. Funds are tumbled in rounds with equal output denominations to break transaction linkage. GRU temporal layer detected periodic participation patterns with burst score 0.95.',
    },
    {
      id: 'ring_aml_05',
      title: 'Two-Tier Layered Smurfing Network',
      patternType: 'Smurfing & Layering',
      riskScore: 0.96,
      totalVolume: 288.0,
      nodeIds: [ultimateSinkId, ...tier2Ids, 'node_t1col_1','node_t1col_2','node_t1col_3','node_t1col_4','node_t1col_5','node_t1col_6'],
      edgeIds: edges.filter(e => e.id.startsWith('edge_t1') || e.id.startsWith('edge_t2')).map(e => e.id),
      detectionTime: '12 minutes ago',
      status: 'SAR Filed',
      timeStep: 12,
      explanation:
        'Sophisticated two-tier layering scheme: 6 tier-1 collectors aggregate sub-threshold deposits into 3 tier-2 aggregators before final consolidation into a single laundering sink. Total volume of 288 BTC funneled through 10 nodes over 3 time steps.',
    },
  ];

  return { nodes, edges, rings };
}

// ─── Streaming Transaction Generator ─────────────────────────────────────────
export function generateStreamingTransaction(
  timeStep: number,
  existingNodes: GraphNode[]
): { node?: GraphNode; edge: GraphEdge; isAnomaly: boolean } {
  const isAnomaly = Math.random() < 0.18; // 18% anomaly rate
  const now = Date.now();
  const txHash = `0x${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 10)}`;

  if (isAnomaly) {
    const spawnNewMule = Math.random() < 0.10; // 10% chance to spawn a new mule
    let sourceNode = existingNodes.find(n => n.type === 'mule' || n.type === 'illicit') || existingNodes[0];
    const targetNode = existingNodes.find(n => n.type === 'mixer' || n.type === 'sink') || existingNodes[1];

    let newNode: GraphNode | undefined;
    if (spawnNewMule) {
      const newId = `stream_mule_${now}`;
      newNode = {
        id: newId,
        label: `Ephemeral Mule ${Math.floor(Math.random() * 9999)}`,
        address: `0x${Math.random().toString(16).slice(2, 18)}`,
        type: 'mule',
        balance: 0.5 + Math.random() * 3,
        anomalyScore: 0.80 + Math.random() * 0.15,
        predictedClass: 'illicit',
        groundTruth: 'unknown',
        timeStep,
        features: {
          inDegree: 1, outDegree: 1,
          transactedVolumeBtc: 2 + Math.random() * 8,
          feeRateSats: 40, avgNeighborRisk: 0.85,
          temporalVelocity: 20 + Math.random() * 15,
          burstScore: 0.90, circularityIndex: 0.08,
        },
        embedding: [-0.6 + (Math.random() - 0.5) * 0.3, 0.4 + (Math.random() - 0.5) * 0.3],
        x: 100 + Math.random() * 400, y: 100 + Math.random() * 400,
      };
      sourceNode = newNode;
    }

    // Occasionally route through unknown nodes
    const unknownNodes = existingNodes.filter(n => n.type === 'unknown');
    const routeViaUnknown = Math.random() < 0.15 && unknownNodes.length > 0;
    const actualTarget = routeViaUnknown
      ? unknownNodes[Math.floor(Math.random() * unknownNodes.length)]
      : targetNode;

    const amount = Number((Math.random() * 8 + 1.2).toFixed(3));
    const edge: GraphEdge = {
      id: `stream_edge_${now}_${Math.floor(Math.random() * 1000)}`,
      source: sourceNode.id,
      target: actualTarget.id,
      amount,
      timestamp: now,
      timeStep,
      attentionWeight: 0.91 + Math.random() * 0.08,
      latencyMs: Number((Math.random() * 4 + 7.5).toFixed(2)),
      isFlagged: true,
      txHash,
      anomalyContribution: 0.94,
    };
    return { node: newNode, edge, isAnomaly: true };
  } else {
    const licitNodes = existingNodes.filter(n => n.type === 'licit');
    const unknownNodes = existingNodes.filter(n => n.type === 'unknown');
    const pool = [...licitNodes, ...unknownNodes.slice(0, 3)]; // mix a few unknowns in
    const sourceNode = pool[Math.floor(Math.random() * pool.length)] || existingNodes[0];
    const targetNode = pool[Math.floor(Math.random() * pool.length)] || existingNodes[1];

    const amount = Number((Math.random() * 25 + 0.5).toFixed(2));
    const edge: GraphEdge = {
      id: `stream_edge_${now}_${Math.floor(Math.random() * 1000)}`,
      source: sourceNode.id,
      target: targetNode.id,
      amount,
      timestamp: now,
      timeStep,
      attentionWeight: 0.12 + Math.random() * 0.15,
      latencyMs: Number((Math.random() * 3 + 5.2).toFixed(2)),
      isFlagged: false,
      txHash,
      anomalyContribution: 0.04,
    };
    return { edge, isAnomaly: false };
  }
}
