import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const app = express();
const PORT = process.env.API_PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'graphguard-secret-key-2024';

app.use(cors());
app.use(express.json());

// ─── SQLite Setup ────────────────────────────────────────────────────────────
// Use a persistent file-backed database when possible (falls back to :memory: if /app/data is not writable)
import { mkdirSync } from 'node:fs';

let db: DatabaseSync;
try {
  const dataDir = join(process.cwd(), 'data');
  mkdirSync(dataDir, { recursive: true });
  db = new DatabaseSync(join(dataDir, 'graphguard.db'));
  console.log('✓ Using persistent SQLite: data/graphguard.db');
} catch {
  db = new DatabaseSync(':memory:');
  console.warn('⚠ Could not open file-backed SQLite — using in-memory fallback');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'analyst'
  );

  CREATE TABLE IF NOT EXISTS nodes (
    id TEXT PRIMARY KEY,
    label TEXT,
    address TEXT,
    type TEXT,
    balance REAL,
    anomalyScore REAL,
    predictedClass TEXT,
    groundTruth TEXT,
    timeStep INTEGER,
    inDegree REAL, outDegree REAL, transactedVolumeBtc REAL,
    feeRateSats REAL, avgNeighborRisk REAL, temporalVelocity REAL,
    burstScore REAL, circularityIndex REAL,
    embeddingX REAL, embeddingY REAL,
    posX REAL, posY REAL
  );

  CREATE TABLE IF NOT EXISTS edges (
    id TEXT PRIMARY KEY,
    source TEXT, target TEXT,
    amount REAL, timestamp INTEGER, timeStep INTEGER,
    attentionWeight REAL, latencyMs REAL,
    isFlagged INTEGER, txHash TEXT, anomalyContribution REAL
  );

  CREATE TABLE IF NOT EXISTS rings (
    id TEXT PRIMARY KEY,
    title TEXT, patternType TEXT,
    riskScore REAL, totalVolume REAL,
    nodeIds TEXT, edgeIds TEXT,
    detectionTime TEXT, status TEXT,
    timeStep INTEGER, explanation TEXT
  );
`);

// ─── Seed Users ──────────────────────────────────────────────────────────────
const seedUsers = () => {
  const insertUser = db.prepare('INSERT OR IGNORE INTO users (username, password, role) VALUES (?, ?, ?)');
  insertUser.run('analyst', bcrypt.hashSync('graphguard2024', 10), 'analyst');
  insertUser.run('admin', bcrypt.hashSync('admin2024', 10), 'admin');
  console.log('✓ Users seeded (analyst / admin)');
};

// ─── Seed Graph Data ─────────────────────────────────────────────────────────
const seedGraphData = () => {
  const insertNode = db.prepare(`INSERT OR IGNORE INTO nodes
    (id,label,address,type,balance,anomalyScore,predictedClass,groundTruth,timeStep,
     inDegree,outDegree,transactedVolumeBtc,feeRateSats,avgNeighborRisk,temporalVelocity,burstScore,circularityIndex,
     embeddingX,embeddingY,posX,posY)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

  const insertEdge = db.prepare(`INSERT OR IGNORE INTO edges
    (id,source,target,amount,timestamp,timeStep,attentionWeight,latencyMs,isFlagged,txHash,anomalyContribution)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

  const insertRing = db.prepare(`INSERT OR IGNORE INTO rings
    (id,title,patternType,riskScore,totalVolume,nodeIds,edgeIds,detectionTime,status,timeStep,explanation)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

  // ── Synthetic Identity Ring ────────────────────────────────────────────────
  const synNodes = [
    { id:'node_syn_1', label:'SynCredit-Alpha', address:'0x9fa1e2...a3b1', type:'mule', balance:18.4, score:0.94, x:200, y:200 },
    { id:'node_syn_2', label:'SynCredit-Bravo', address:'0x7bc3d4...e5f2', type:'mule', balance:22.1, score:0.91, x:300, y:150 },
    { id:'node_syn_3', label:'SynCredit-Charlie', address:'0x4de5f6...7a83', type:'mule', balance:15.7, score:0.88, x:350, y:250 },
    { id:'node_syn_4', label:'SynCredit-Delta', address:'0x1ab2c3...d4e5', type:'mule', balance:19.9, score:0.92, x:300, y:350 },
    { id:'node_syn_5', label:'SynCredit-Echo', address:'0x8ef9a0...b1c2', type:'mule', balance:14.3, score:0.87, x:200, y:350 },
    { id:'node_syn_6', label:'SynCredit-Foxtrot', address:'0x5cd6e7...f8a9', type:'mule', balance:16.8, score:0.84, x:150, y:250 },
  ];
  for (const n of synNodes) {
    insertNode.run(n.id, n.label, n.address, n.type, n.balance, n.score, 'illicit', 'illicit', 12,
      5, 5, 88.4, 34, 0.91, 28.5, 0.88, 0.96, -0.6 + Math.random()*0.2, 0.3 + Math.random()*0.2, n.x, n.y);
  }

  // Syn ring edges (circular)
  for (let i = 0; i < synNodes.length; i++) {
    const next = (i + 1) % synNodes.length;
    insertEdge.run(`edge_syn_${i}`, synNodes[i].id, synNodes[next].id, 14.7, Date.now()-3600000, 12, 0.92, 2.1, 1, `0xsyn${i}hash`, 0.93);
  }

  // ── Smurfing / Fan-In Ransomware Sink ──────────────────────────────────────
  insertNode.run('node_sink_ransomware', 'Darknet Ransomware Sink', '0xdead...beef', 'sink', 125.5, 0.985, 'illicit', 'illicit', 12,
    5, 1, 49.5, 12, 0.97, 38.2, 0.94, 0.35, -0.8, -0.7, 600, 400);

  const smurfNames = ['Smurf-Mule-A','Smurf-Mule-B','Smurf-Mule-C','Smurf-Mule-D','Smurf-Mule-E'];
  for (let i = 0; i < 5; i++) {
    const id = `node_smurf_${i+1}`;
    insertNode.run(id, smurfNames[i], `0xsmurf${i+1}...addr`, 'mule', 9.9, 0.87+i*0.02, 'illicit', 'illicit', 12,
      1, 1, 9.9, 22, 0.89, 15.4, 0.78, 0.12, -0.4+i*0.08, -0.5+i*0.05, 450+i*40, 300+i*30);
    insertEdge.run(`edge_smurf_${i}`, id, 'node_sink_ransomware', 9.9, Date.now()-1800000, 12, 0.94, 1.8, 1, `0xsmurf${i}tx`, 0.95);
  }

  // ── Peel Chain → CoinJoin Mixer ────────────────────────────────────────────
  insertNode.run('node_mixer_wasabi', 'Wasabi CoinJoin Pool', '0xwasabi...mix', 'mixer', 340.0, 0.96, 'illicit', 'illicit', 12,
    4, 8, 280.0, 5, 0.94, 45.0, 0.82, 0.78, -0.9, -0.4, 750, 250);

  const peelNames = ['Peel-Hop-1','Peel-Hop-2','Peel-Hop-3','Peel-Hop-4'];
  for (let i = 0; i < 4; i++) {
    const id = `node_peel_${i+1}`;
    insertNode.run(id, peelNames[i], `0xpeel${i+1}...addr`, 'mule', 14.0-i*2, 0.82+i*0.03, 'illicit', 'illicit', 12,
      1, 2, 14.0-i*2, 18, 0.85, 20.0, 0.72, 0.45, -0.7+i*0.1, -0.2+i*0.1, 650+i*30, 180+i*40);
    insertEdge.run(`edge_peel_${i}`, id, 'node_mixer_wasabi', 3.5, Date.now()-900000, 12, 0.88, 2.3, 1, `0xpeel${i}tx`, 0.87);
  }

  // ── Licit Institutions ─────────────────────────────────────────────────────
  const licitNodes = [
    { id:'node_coinbase', label:'Coinbase Custody', balance:2100.0, score:0.03, x:800, y:100 },
    { id:'node_kraken', label:'Kraken Settlement', balance:1450.0, score:0.05, x:850, y:180 },
    { id:'node_binance', label:'Binance US', balance:980.0, score:0.04, x:900, y:120 },
    { id:'node_bitstamp', label:'Bitstamp Treasury', balance:720.0, score:0.06, x:820, y:250 },
    { id:'node_gemini', label:'Gemini Trust', balance:560.0, score:0.07, x:870, y:300 },
    { id:'node_retail_1', label:'Retail User A', balance:0.85, score:0.05, x:780, y:350 },
    { id:'node_retail_2', label:'Retail User B', balance:1.2, score:0.08, x:830, y:400 },
    { id:'node_retail_3', label:'Retail User C', balance:0.42, score:0.06, x:880, y:380 },
    { id:'node_retail_4', label:'Retail Trader D', balance:3.5, score:0.10, x:750, y:420 },
    { id:'node_retail_5', label:'Retail HODLer E', balance:12.0, score:0.04, x:920, y:350 },
  ];
  for (const n of licitNodes) {
    insertNode.run(n.id, n.label, `0x${n.id.slice(5)}...safe`, 'licit', n.balance, n.score, 'licit', 'licit', 12,
      3, 3, n.balance*0.1, 8, 0.05, 2.5, 0.08, 0.04, 0.5+Math.random()*0.4, 0.5+Math.random()*0.4, n.x, n.y);
  }

  // Licit edges
  for (let i = 0; i < licitNodes.length - 1; i++) {
    insertEdge.run(`edge_licit_${i}`, licitNodes[i].id, licitNodes[i+1].id,
      0.5+Math.random()*5, Date.now()-7200000, 12, 0.15, 3.2, 0, `0xlicit${i}tx`, 0.05);
  }

  // ── Rings ──────────────────────────────────────────────────────────────────
  insertRing.run('ring_syn_1', 'Synthetic Identity Credit Churn Ring',
    'Synthetic Identity Ring', 0.94, 88.4,
    JSON.stringify(synNodes.map(n=>n.id)),
    JSON.stringify(synNodes.map((_,i)=>`edge_syn_${i}`)),
    '2.4 hours ago', 'Investigating', 12,
    '6-node circular credit churn mesh cycling 88.4 BTC with near-identical temporal velocity patterns. All nodes exhibit burst scores >0.84 and circularity indices >0.92.');

  insertRing.run('ring_smurf_1', 'Smurfing & Fan-In Structuring to Ransomware Sink',
    'Smurfing & Layering', 0.97, 49.5,
    JSON.stringify(['node_sink_ransomware',...smurfNames.map((_,i)=>`node_smurf_${i+1}`)]),
    JSON.stringify(smurfNames.map((_,i)=>`edge_smurf_${i}`)),
    '1.1 hours ago', 'Flagged', 12,
    '5 smurf mules each depositing exactly 9.9 BTC (below 10.0 CTR threshold) into a single darknet ransomware sink. Classic structuring pattern.');

  insertRing.run('ring_peel_1', 'Peel Chain Exfiltration via CoinJoin Mixer',
    'Peel Chain Exfiltration', 0.91, 14.0,
    JSON.stringify(['node_mixer_wasabi',...peelNames.map((_,i)=>`node_peel_${i+1}`)]),
    JSON.stringify(peelNames.map((_,i)=>`edge_peel_${i}`)),
    '45 minutes ago', 'Investigating', 12,
    'Multi-hop peel chain where each hop peels off 3.5 BTC into a Wasabi CoinJoin pool while forwarding remaining balance.');

  console.log(`✓ Seeded ${synNodes.length + 5 + 4 + 1 + licitNodes.length} nodes, ${synNodes.length + 5 + 4 + licitNodes.length - 1} edges, 3 rings`);
};

// ─── Auth Middleware ──────────────────────────────────────────────────────────
const authMiddleware = (req: express.Request, res: express.Response, next: express.NextFunction): void => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'No token provided' });
    return;
  }
  try {
    const payload = jwt.verify(authHeader.split(' ')[1], JWT_SECRET) as { userId: number; username: string; role: string };
    (req as any).user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
};

// ─── Routes ──────────────────────────────────────────────────────────────────

// Public health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', engine: 'GraphGuard AI API', uptime: process.uptime() });
});

// Login
app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password required' });
    return;
  }

  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as any;
  if (!row || !bcrypt.compareSync(password, row.password)) {
    res.status(401).json({ error: 'Invalid credentials' });
    return;
  }

  const token = jwt.sign({ userId: row.id, username: row.username, role: row.role }, JWT_SECRET, { expiresIn: '24h' });
  res.json({ token, user: { id: row.id, username: row.username, role: row.role } });
});

// Get nodes (protected)
app.get('/api/nodes', authMiddleware, (_req, res) => {
  const rows = db.prepare('SELECT * FROM nodes').all() as any[];
  const nodes = rows.map(r => ({
    id: r.id, label: r.label, address: r.address, type: r.type,
    balance: r.balance, anomalyScore: r.anomalyScore,
    predictedClass: r.predictedClass, groundTruth: r.groundTruth,
    timeStep: r.timeStep,
    features: {
      inDegree: r.inDegree, outDegree: r.outDegree,
      transactedVolumeBtc: r.transactedVolumeBtc, feeRateSats: r.feeRateSats,
      avgNeighborRisk: r.avgNeighborRisk, temporalVelocity: r.temporalVelocity,
      burstScore: r.burstScore, circularityIndex: r.circularityIndex,
    },
    embedding: [r.embeddingX, r.embeddingY] as [number, number],
    x: r.posX, y: r.posY,
  }));
  res.json(nodes);
});

// Get edges (protected)
app.get('/api/edges', authMiddleware, (_req, res) => {
  const rows = db.prepare('SELECT * FROM edges').all() as any[];
  const edges = rows.map(r => ({
    id: r.id, source: r.source, target: r.target,
    amount: r.amount, timestamp: r.timestamp, timeStep: r.timeStep,
    attentionWeight: r.attentionWeight, latencyMs: r.latencyMs,
    isFlagged: !!r.isFlagged, txHash: r.txHash,
    anomalyContribution: r.anomalyContribution,
  }));
  res.json(edges);
});

// Get rings (protected)
app.get('/api/rings', authMiddleware, (_req, res) => {
  const rows = db.prepare('SELECT * FROM rings').all() as any[];
  const rings = rows.map(r => ({
    id: r.id, title: r.title, patternType: r.patternType,
    riskScore: r.riskScore, totalVolume: r.totalVolume,
    nodeIds: JSON.parse(r.nodeIds), edgeIds: JSON.parse(r.edgeIds),
    detectionTime: r.detectionTime, status: r.status,
    timeStep: r.timeStep, explanation: r.explanation,
  }));
  res.json(rings);
});

// ─── Optional Elliptic JSON Data Loader ──────────────────────────────────────
const loadEllipticData = (): boolean => {
  const dataDir = join(import.meta.dirname || '.', 'data');
  const nodesPath = join(dataDir, 'elliptic_nodes.json');
  const edgesPath = join(dataDir, 'elliptic_edges.json');
  const ringsPath = join(dataDir, 'elliptic_rings.json');

  if (!existsSync(nodesPath) || !existsSync(edgesPath)) {
    return false;
  }

  try {
    const nodes = JSON.parse(readFileSync(nodesPath, 'utf-8')) as any[];
    const edges = JSON.parse(readFileSync(edgesPath, 'utf-8')) as any[];

    const insertNode = db.prepare(`INSERT OR IGNORE INTO nodes
      (id,label,address,type,balance,anomalyScore,predictedClass,groundTruth,timeStep,
       inDegree,outDegree,transactedVolumeBtc,feeRateSats,avgNeighborRisk,temporalVelocity,burstScore,circularityIndex,
       embeddingX,embeddingY,posX,posY)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);

    const insertEdge = db.prepare(`INSERT OR IGNORE INTO edges
      (id,source,target,amount,timestamp,timeStep,attentionWeight,latencyMs,isFlagged,txHash,anomalyContribution)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

    for (const n of nodes) {
      insertNode.run(
        n.id, n.label, n.address || '', n.type, n.balance || 0, n.anomalyScore || 0,
        n.predictedClass || 'unknown', n.groundTruth || 'unknown', n.timeStep || 0,
        n.features?.inDegree || 0, n.features?.outDegree || 0,
        n.features?.transactedVolumeBtc || 0, n.features?.feeRateSats || 0,
        n.features?.avgNeighborRisk || 0, n.features?.temporalVelocity || 0,
        n.features?.burstScore || 0, n.features?.circularityIndex || 0,
        n.embedding?.[0] || 0, n.embedding?.[1] || 0, n.x || 0, n.y || 0
      );
    }

    for (const e of edges) {
      insertEdge.run(
        e.id, e.source, e.target, e.amount || 0, e.timestamp || Date.now(),
        e.timeStep || 0, e.attentionWeight || 0, e.latencyMs || 0,
        e.isFlagged ? 1 : 0, e.txHash || '', e.anomalyContribution || 0
      );
    }

    // Load rings if available
    if (existsSync(ringsPath)) {
      const rings = JSON.parse(readFileSync(ringsPath, 'utf-8')) as any[];
      const insertRing = db.prepare(`INSERT OR IGNORE INTO rings
        (id,title,patternType,riskScore,totalVolume,nodeIds,edgeIds,detectionTime,status,timeStep,explanation)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
      for (const r of rings) {
        insertRing.run(
          r.id, r.title, r.patternType, r.riskScore, r.totalVolume,
          JSON.stringify(r.nodeIds || []), JSON.stringify(r.edgeIds || []),
          r.detectionTime || 'Unknown', r.status || 'Investigating',
          r.timeStep || 0, r.explanation || ''
        );
      }
      console.log(`✓ Loaded ${rings.length} rings from Elliptic JSON`);
    }

    console.log(`✓ Loaded ${nodes.length} nodes, ${edges.length} edges from Elliptic JSON data`);
    return true;
  } catch (err) {
    console.error('⚠ Failed to load Elliptic JSON data, falling back to synthetic seed:', err);
    return false;
  }
};

// ─── Init & Start ────────────────────────────────────────────────────────────
seedUsers();
if (!loadEllipticData()) {
  seedGraphData();
  console.log('  (Using synthetic seed data — place Elliptic JSONs in data/ to use real data)');
}

// ─── HTTP + WebSocket Server Setup ───────────────────────────────────────────
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer });

// Authenticated client set
const clients = new Set<WebSocket>();

let broadcastEvent = function(type: string, payload: object) {
  const msg = JSON.stringify({ type, ...payload, ts: Date.now() });
  clients.forEach(ws => {
    if (ws.readyState === WebSocket.OPEN) ws.send(msg);
  });
};

// ─── WebSocket Connection Handler ────────────────────────────────────────────
wss.on('connection', (ws, req) => {
  // Authenticate via ?token= query param
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  const token = url.searchParams.get('token');

  if (!token) {
    ws.close(1008, 'No token provided');
    return;
  }

  try {
    jwt.verify(token, JWT_SECRET);
  } catch {
    ws.close(1008, 'Invalid token');
    return;
  }

  clients.add(ws);
  console.log(`[WS] Client connected. Total: ${clients.size}`);

  // Send initial connected ack
  ws.send(JSON.stringify({ type: 'CONNECTED', message: 'GraphGuard AI WebSocket stream active', ts: Date.now() }));

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'PONG') return; // keepalive response, ignore
    } catch { /* ignore malformed */ }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[WS] Client disconnected. Total: ${clients.size}`);
  });

  ws.on('error', () => clients.delete(ws));
});

// ─── Live Transaction Stream Generator ───────────────────────────────────────
const NODE_IDS = [
  'node_syn_1','node_syn_2','node_syn_3','node_syn_4','node_syn_5','node_syn_6',
  'node_sink_ransomware','node_smurf_1','node_smurf_2','node_smurf_3',
  'node_peel_1','node_peel_2','node_mixer_wasabi',
  'node_coinbase','node_kraken','node_binance','node_retail_1','node_retail_2',
];

let totalTx = 0;
let totalAnomalies = 0;

const ILLICIT_IDS = new Set(['node_syn_1','node_syn_2','node_syn_3','node_syn_4','node_syn_5','node_syn_6','node_sink_ransomware','node_smurf_1','node_smurf_2','node_smurf_3','node_peel_1','node_peel_2','node_mixer_wasabi']);

setInterval(() => {
  if (clients.size === 0) return;

  const srcIdx = Math.floor(Math.random() * NODE_IDS.length);
  let tgtIdx = Math.floor(Math.random() * NODE_IDS.length);
  while (tgtIdx === srcIdx) tgtIdx = Math.floor(Math.random() * NODE_IDS.length);

  const source = NODE_IDS[srcIdx];
  const target = NODE_IDS[tgtIdx];
  const isFlagged = ILLICIT_IDS.has(source) || ILLICIT_IDS.has(target);
  const amount = isFlagged
    ? parseFloat((5 + Math.random() * 20).toFixed(2))
    : parseFloat((0.1 + Math.random() * 5).toFixed(2));

  totalTx++;
  if (isFlagged) totalAnomalies++;

  const edge = {
    id: `ws_edge_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    source,
    target,
    amount,
    timestamp: Date.now(),
    timeStep: 12,
    attentionWeight: isFlagged ? 0.85 + Math.random() * 0.14 : 0.05 + Math.random() * 0.2,
    latencyMs: parseFloat((0.5 + Math.random() * 3).toFixed(1)),
    isFlagged,
    txHash: `0x${Math.random().toString(16).slice(2, 10)}`,
    anomalyContribution: isFlagged ? 0.7 + Math.random() * 0.28 : Math.random() * 0.15,
  };

  broadcastEvent('TX_STREAM', { edge, isAnomaly: isFlagged });
}, 80); // ~12 tx/s server push

// ─── Telemetry Heartbeat (every 2s) ──────────────────────────────────────────
setInterval(() => {
  if (clients.size === 0) return;
  const jitter = (Math.random() - 0.5) * 4;
  broadcastEvent('TELEMETRY', {
    data: {
      currentTps: parseFloat((74 + jitter).toFixed(1)),
      avgLatencyMs: parseFloat((7.2 + Math.random() * 1.5).toFixed(1)),
      armCpuLoadPercent: parseFloat((28 + Math.random() * 12).toFixed(1)),
      totalProcessedTx: totalTx,
      detectedAnomaliesCount: totalAnomalies,
      connectedClients: clients.size,
    }
  });
}, 2000);

// ─── RING_ALERT Generator (every 15–30s when anomaly threshold crossed) ───────
const RING_POOL = [
  {
    id: 'ring_syn_1',
    title: 'Synthetic Identity Credit Churn Ring',
    patternType: 'Synthetic Identity Ring',
    riskScore: 0.94,
    totalVolume: 88.4,
    nodeCount: 6,
    involvedNodes: ['node_syn_1','node_syn_2','node_syn_3','node_syn_4','node_syn_5','node_syn_6'],
  },
  {
    id: 'ring_smurf_1',
    title: 'Smurfing & Fan-In Structuring to Ransomware Sink',
    patternType: 'Smurfing & Layering',
    riskScore: 0.97,
    totalVolume: 49.5,
    nodeCount: 6,
    involvedNodes: ['node_sink_ransomware','node_smurf_1','node_smurf_2','node_smurf_3','node_smurf_4','node_smurf_5'],
  },
  {
    id: 'ring_peel_1',
    title: 'Peel Chain Exfiltration via CoinJoin Mixer',
    patternType: 'Peel Chain Exfiltration',
    riskScore: 0.91,
    totalVolume: 14.0,
    nodeCount: 5,
    involvedNodes: ['node_mixer_wasabi','node_peel_1','node_peel_2','node_peel_3','node_peel_4'],
  },
];

// Rolling window of flagged tx timestamps (last 10 seconds)
const flaggedTxTimestamps: number[] = [];
const ANOMALY_WINDOW_MS = 10_000;
const ANOMALY_THRESHOLD = 5;
let lastRingAlertTime = 0;
const MIN_RING_ALERT_INTERVAL_MS = 15_000;

// Hook into the TX_STREAM to track flagged tx rate
const originalBroadcast = broadcastEvent;
broadcastEvent = function(type: string, payload: object) {
  if (type === 'TX_STREAM' && (payload as any).isAnomaly) {
    flaggedTxTimestamps.push(Date.now());
  }
  originalBroadcast(type, payload);
};

setInterval(() => {
  if (clients.size === 0) return;

  const now = Date.now();

  // Prune timestamps outside the window
  while (flaggedTxTimestamps.length > 0 && flaggedTxTimestamps[0] < now - ANOMALY_WINDOW_MS) {
    flaggedTxTimestamps.shift();
  }

  // Only emit if threshold crossed and enough time since last alert
  if (flaggedTxTimestamps.length >= ANOMALY_THRESHOLD && (now - lastRingAlertTime) >= MIN_RING_ALERT_INTERVAL_MS) {
    lastRingAlertTime = now;
    const ring = RING_POOL[Math.floor(Math.random() * RING_POOL.length)];
    const escalatedRisk = Math.min(1.0, ring.riskScore + Math.random() * 0.05);

    originalBroadcast('RING_ALERT', {
      ring: {
        ...ring,
        riskScore: parseFloat(escalatedRisk.toFixed(3)),
        detectionTime: 'Just now',
        status: escalatedRisk > 0.95 ? 'Critical' : 'Flagged',
      },
      flaggedTxCount: flaggedTxTimestamps.length,
      windowMs: ANOMALY_WINDOW_MS,
      message: `⚠️ ${ring.title}: ${flaggedTxTimestamps.length} anomalous txs in ${ANOMALY_WINDOW_MS / 1000}s window`,
    });

    console.log(`[RING_ALERT] ${ring.id} — risk ${escalatedRisk.toFixed(3)}, ${flaggedTxTimestamps.length} flagged txs`);
  }
}, 5000); // Check every 5s

// ─── PING keepalive (every 25s) ───────────────────────────────────────────────
setInterval(() => {
  broadcastEvent('PING', {});
}, 25000);

httpServer.listen(PORT, () => {
  console.log(`\n🚀 GraphGuard AI API    → http://localhost:${PORT}`);
  console.log(`🔌 WebSocket Stream     → ws://localhost:${PORT}?token=<jwt>`);
  console.log(`   POST /api/auth/login  → Get JWT token`);
  console.log(`   GET  /api/nodes       → Graph nodes (auth required)`);
  console.log(`   GET  /api/edges       → Transaction edges (auth required)`);
  console.log(`   GET  /api/rings       → Anomalous rings (auth required)`);
  console.log(`   GET  /api/health      → Public health check\n`);
});
