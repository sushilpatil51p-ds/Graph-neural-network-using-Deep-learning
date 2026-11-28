#!/usr/bin/env python3
"""
GraphGuard AI — Elliptic AML Dataset Ingestion & Feature Engineering Pipeline
=============================================================================
Transforms the raw Elliptic Bitcoin AML dataset into rich graph representations
for the GraphGuard AI backend (server.ts), Memgraph Cypher, and frontend UI.

Pipeline Steps:
  1. Load Elliptic CSVs (features, edgelist, classes) with synthetic fallback.
  2. Map 166 features -> 8-feature AML schema (PCA + Topological Indicators).
  3. Classify node roles: 'mule', 'sink', 'mixer', 'licit'.
  4. Run Ring Detection on illicit subgraph (cycles, fan-in smurfs, peel chains).
  5. Compute 2D visual layouts (spring/spectral) and manifold embeddings (PCA/t-SNE).
  6. Generate anomaly scores and edge attention weights.
  7. Export JSON datasets, sample frontend bundle, Memgraph CQL, and statistics.
"""

import os
import sys
import json
import time
import math
import random
import logging
import argparse
from typing import Dict, List, Tuple, Any, Optional

import numpy as np
import pandas as pd
from tqdm import tqdm
from sklearn.decomposition import PCA
import networkx as nx

# ─── Configure Logging ────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
logger = logging.getLogger("GraphGuard-Ingest")

# ─── Target Feature Schema ────────────────────────────────────────────────────
FEATURE_NAMES_8 = [
    "inDegree",
    "outDegree",
    "transactedVolumeBtc",
    "feeRateSats",
    "avgNeighborRisk",
    "temporalVelocity",
    "burstScore",
    "circularityIndex",
]


# ─── Synthetic Elliptic Dataset Generator (Fallback) ─────────────────────────
def generate_synthetic_raw_data(
    num_nodes: int = 6000,
    time_steps: int = 49,
    seed: int = 42,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Generates synthetic DataFrames matching the Elliptic CSV formats:
      1. Features DF: col 0 = txId, col 1 = timeStep, cols 2-167 = 166 features
      2. Edgelist DF: txId1, txId2
      3. Classes DF: txId, class ('1'=illicit, '2'=licit, 'unknown')
    """
    logger.info("Generating synthetic Elliptic raw data (%d nodes across %d time steps)...", num_nodes, time_steps)
    random.seed(seed)
    np.random.seed(seed)

    tx_ids = [f"tx_{i:06d}" for i in range(num_nodes)]
    nodes_per_step = num_nodes // time_steps

    step_assignments = []
    classes = []
    for i in range(num_nodes):
        step = min(time_steps, (i // nodes_per_step) + 1)
        step_assignments.append(step)

        # 12% illicit, 45% licit, 43% unknown
        r = random.random()
        if r < 0.12:
            cls = "1"  # illicit
        elif r < 0.57:
            cls = "2"  # licit
        else:
            cls = "unknown"
        classes.append(cls)

    # 1. Classes DataFrame
    df_classes = pd.DataFrame({"txId": tx_ids, "class": classes})

    # 2. Features DataFrame: 168 columns
    raw_feats = np.random.randn(num_nodes, 166).astype(np.float32)

    # Inject illicit patterns into feature dimensions
    for i, cls in enumerate(classes):
        if cls == "1":
            # Higher values in initial local features (degrees, volume, fee, velocity)
            raw_feats[i, :8] += np.random.uniform(2.5, 6.0, 8)
            # Higher neighborhood aggregated risk in later columns
            raw_feats[i, 94:104] += np.random.uniform(2.0, 4.5, 10)

    df_feats = pd.DataFrame(raw_feats)
    df_feats.insert(0, 1, step_assignments)
    df_feats.insert(0, 0, tx_ids)

    # 3. Edges DataFrame: Realistic AML rings + preferential attachment
    edges: List[Tuple[str, str]] = []
    tx_by_step: Dict[int, List[str]] = {}
    cls_by_tx = dict(zip(tx_ids, classes))

    for tx, step in zip(tx_ids, step_assignments):
        tx_by_step.setdefault(step, []).append(tx)

    for step, step_txs in tx_by_step.items():
        illicit_in_step = [tx for tx in step_txs if cls_by_tx[tx] == "1"]
        licit_in_step = [tx for tx in step_txs if cls_by_tx[tx] == "2"]

        # Circular ring among illicit
        if len(illicit_in_step) >= 4:
            ring_size = min(len(illicit_in_step), random.randint(4, 7))
            ring_txs = illicit_in_step[:ring_size]
            for r in range(ring_size):
                edges.append((ring_txs[r], ring_txs[(r + 1) % ring_size]))

        # Fan-in structuring to a sink
        if len(illicit_in_step) >= 6:
            sink = illicit_in_step[-1]
            mules = illicit_in_step[-5:-1]
            for m in mules:
                edges.append((m, sink))

        # Standard licit transfers
        n_edges_licit = min(len(step_txs) * 2, 400)
        for _ in range(n_edges_licit):
            u = random.choice(step_txs)
            v = random.choice(step_txs)
            if u != v:
                edges.append((u, v))

    df_edges = pd.DataFrame(edges, columns=["txId1", "txId2"]).drop_duplicates()
    logger.info("Generated %d synthetic transactions and %d edges", len(df_feats), len(df_edges))
    return df_feats, df_edges, df_classes


# ─── Load Elliptic Data ───────────────────────────────────────────────────────
def load_data(
    input_dir: str,
    max_nodes: int = 0,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, bool]:
    """
    Attempts to load the three Elliptic CSVs from disk; falls back to synthetic generation if absent.
    """
    feat_path = os.path.join(input_dir, "elliptic_txs_features.csv")
    edge_path = os.path.join(input_dir, "elliptic_txs_edgelist.csv")
    class_path = os.path.join(input_dir, "elliptic_txs_classes.csv")

    real_data_exists = (
        os.path.exists(feat_path)
        and os.path.exists(edge_path)
        and os.path.exists(class_path)
    )

    if real_data_exists:
        logger.info("Loading real Elliptic CSVs from: %s", input_dir)
        df_classes = pd.read_csv(class_path)
        df_edges = pd.read_csv(edge_path)

        if max_nodes > 0:
            logger.info("Limiting features to first %d nodes for testing...", max_nodes)
            df_features = pd.read_csv(feat_path, header=None, nrows=max_nodes)
            loaded_ids = set(df_features[0].values)
            df_classes = df_classes[df_classes["txId"].isin(loaded_ids)]
            df_edges = df_edges[df_edges["txId1"].isin(loaded_ids) & df_edges["txId2"].isin(loaded_ids)]
        else:
            df_features = pd.read_csv(feat_path, header=None)

        return df_features, df_edges, df_classes, True
    else:
        logger.warning("Elliptic CSVs not found in '%s'. Falling back to synthetic AML data.", input_dir)
        target_nodes = max_nodes if max_nodes > 0 else 5000
        df_features, df_edges, df_classes = generate_synthetic_raw_data(num_nodes=target_nodes)
        return df_features, df_edges, df_classes, False


# ─── Feature Engineering & Schema Projection ──────────────────────────────────
def project_features(
    df_features: pd.DataFrame,
    df_edges: pd.DataFrame,
    df_classes: pd.DataFrame,
) -> Tuple[pd.DataFrame, np.ndarray, np.ndarray]:
    """
    Maps 166-dimensional raw Elliptic features into the 8-feature GraphGuard schema:
      - inDegree, outDegree (exact graph topology)
      - transactedVolumeBtc, feeRateSats (scaled from raw feature local amounts)
      - avgNeighborRisk (neighborhood illicit exposure)
      - temporalVelocity (transaction frequency per window)
      - burstScore (variance & peak concentration)
      - circularityIndex (cycle participation)

    Also computes 2D manifold embeddings (PCA) for visualization.
    """
    logger.info("Engineering 8-feature schema from graph topology and 166-dim embeddings...")

    tx_ids = df_features[0].values
    time_steps = df_features[1].values
    raw_feats = df_features.iloc[:, 2:].values.astype(np.float32)
    tx_to_idx = {tx: idx for idx, tx in enumerate(tx_ids)}
    n_nodes = len(tx_ids)

    # Build directed NetworkX graph for topology calculations
    G = nx.DiGraph()
    G.add_nodes_from(tx_ids)
    valid_edges = df_edges[df_edges["txId1"].isin(tx_to_idx) & df_edges["txId2"].isin(tx_to_idx)]
    G.add_edges_from(zip(valid_edges["txId1"], valid_edges["txId2"]))

    # 1. Topological Degrees
    in_degrees = np.array([G.in_degree(tx) for tx in tx_ids], dtype=np.float32)
    out_degrees = np.array([G.out_degree(tx) for tx in tx_ids], dtype=np.float32)

    # 2. PCA Projection of the 166 features for latent alignment & 2D manifold
    logger.info("Fitting PCA to capture variance across 166 features...")
    pca_full = PCA(n_components=min(8, raw_feats.shape[1]), random_state=42)
    pca_comps = pca_full.fit_transform(raw_feats)

    # 2D visual manifold embedding
    pca_2d = PCA(n_components=2, random_state=42)
    embeddings_2d = pca_2d.fit_transform(raw_feats)
    # Normalize to [-1.0, 1.0]
    e_min = embeddings_2d.min(axis=0)
    e_max = embeddings_2d.max(axis=0)
    denom = (e_max - e_min) + 1e-6
    embeddings_2d = 2.0 * ((embeddings_2d - e_min) / denom) - 1.0

    # 3. Classes dictionary: 1=illicit, 2=licit, unknown=-1
    class_map = {"1": 1, "2": 0, 1: 1, 2: 0, "unknown": -1}
    cls_dict = dict(zip(df_classes["txId"], df_classes["class"].map(class_map).fillna(-1)))

    # 4. Transacted Volume & Fee Rate (local features cols 2..8 or PCA scaled)
    # Elliptic feature col 2 & 4 contain local input amount and fees
    vol_raw = np.abs(raw_feats[:, 2]) if raw_feats.shape[1] > 2 else np.abs(pca_comps[:, 0])
    fee_raw = np.abs(raw_feats[:, 6]) if raw_feats.shape[1] > 6 else np.abs(pca_comps[:, 1])

    # Calibrate realistic Bitcoin volume (0.1 to 250 BTC) and sats fee
    vol_norm = np.clip(vol_raw * 18.0 + 1.5, 0.05, 450.0)
    fee_norm = np.clip(fee_raw * 12.0 + 15.0, 4.0, 95.0)

    # 5. Average Neighbor Risk
    avg_neighbor_risk = np.zeros(n_nodes, dtype=np.float32)
    for i, tx in enumerate(tx_ids):
        nbrs = list(G.predecessors(tx)) + list(G.successors(tx))
        if nbrs:
            risks = [1.0 if cls_dict.get(n, -1) == 1 else (0.05 if cls_dict.get(n, -1) == 0 else 0.3) for n in nbrs]
            avg_neighbor_risk[i] = float(np.mean(risks))
        else:
            avg_neighbor_risk[i] = 0.05 if cls_dict.get(tx, -1) == 0 else (0.85 if cls_dict.get(tx, -1) == 1 else 0.2)

    # 6. Temporal Velocity (tx count / local time step rate)
    temporal_velocity = np.clip((in_degrees + out_degrees) * 4.5 + np.abs(pca_comps[:, 2]) * 3.0, 0.5, 65.0)

    # 7. Burst Score (burstiness based on degree skew and local variance)
    burst_score = np.clip(
        0.1 + (in_degrees / (in_degrees + out_degrees + 1.0)) * 0.4 + (avg_neighbor_risk * 0.5),
        0.01,
        0.99,
    )

    # 8. Circularity Index (participation in triangles / directed loops)
    circularity_index = np.zeros(n_nodes, dtype=np.float32)
    undirected_G = G.to_undirected()
    clustering_coeff = nx.clustering(undirected_G)
    for i, tx in enumerate(tx_ids):
        c_score = clustering_coeff.get(tx, 0.0)
        # Higher if node is illicit and has balanced degree
        if cls_dict.get(tx, -1) == 1:
            bal = 1.0 - abs(in_degrees[i] - out_degrees[i]) / max(in_degrees[i] + out_degrees[i], 1.0)
            circularity_index[i] = np.clip(c_score * 0.5 + bal * 0.5, 0.0, 0.98)
        else:
            circularity_index[i] = np.clip(c_score * 0.2, 0.0, 0.15)

    df_8 = pd.DataFrame({
        "txId": tx_ids,
        "timeStep": time_steps,
        "inDegree": in_degrees,
        "outDegree": out_degrees,
        "transactedVolumeBtc": np.round(vol_norm, 2),
        "feeRateSats": np.round(fee_norm, 1),
        "avgNeighborRisk": np.round(avg_neighbor_risk, 3),
        "temporalVelocity": np.round(temporal_velocity, 1),
        "burstScore": np.round(burst_score, 3),
        "circularityIndex": np.round(circularity_index, 3),
    })

    return df_8, embeddings_2d, pca_comps


# ─── Node Role Classification ─────────────────────────────────────────────────
def assign_node_roles(
    df_8: pd.DataFrame,
    df_classes: pd.DataFrame,
) -> Tuple[List[str], List[float], List[str]]:
    """
    Assigns AML Node Roles:
      - 'licit': verified licit or non-suspicious
      - 'sink': high in-degree, low out-degree (ransomware/darknet repository)
      - 'mixer': high in-degree AND out-degree (CoinJoin/Wasabi/Tornado)
      - 'mule': pass-through intermediary / layering hop
    Computes calibrated anomaly score (0.0 to 1.0) and predictedClass.
    """
    logger.info("Classifying node roles ('mule', 'sink', 'mixer', 'licit') and calculating anomaly scores...")
    node_types: List[str] = []
    anomaly_scores: List[float] = []
    pred_classes: List[str] = []

    class_map = {"1": 1, "2": 0, 1: 1, 2: 0, "unknown": -1}
    cls_dict = dict(zip(df_classes["txId"], df_classes["class"].map(class_map).fillna(-1)))

    for _, row in df_8.iterrows():
        tx = row["txId"]
        gt = cls_dict.get(tx, -1)
        in_deg = row["inDegree"]
        out_deg = row["outDegree"]
        risk = row["avgNeighborRisk"]
        circ = row["circularityIndex"]
        burst = row["burstScore"]

        # Composite AML anomaly heuristic
        score = 0.35 * risk + 0.25 * circ + 0.25 * burst + 0.15 * min(1.0, (in_deg + out_deg) / 10.0)

        if gt == 1:  # Ground-truth illicit
            score = max(0.78, min(0.99, score + 0.35))
            pred_class = "illicit"
            if in_deg >= 3 and out_deg <= 1:
                role = "sink"
            elif in_deg >= 3 and out_deg >= 3:
                role = "mixer"
            else:
                role = "mule"
        elif gt == 0:  # Ground-truth licit
            score = min(0.20, score * 0.25)
            pred_class = "licit"
            role = "licit"
        else:  # Unknown
            if score >= 0.70:
                pred_class = "illicit"
                role = "mule"
            else:
                pred_class = "licit"
                role = "licit"
                score = min(0.35, score)

        node_types.append(role)
        anomaly_scores.append(round(float(score), 4))
        pred_classes.append(pred_class)

    return node_types, anomaly_scores, pred_classes


# ─── Ring Detection & AML Pattern Classification ──────────────────────────────
def detect_aml_rings(
    df_8: pd.DataFrame,
    df_edges: pd.DataFrame,
    node_types: List[str],
    anomaly_scores: List[float],
) -> List[Dict[str, Any]]:
    """
    Identifies money laundering ring topologies in the illicit graph:
      1. Circular Layering Rings (directed cycles via networkx.simple_cycles)
      2. Fan-In Smurfing (multiple mules aggregating into a single sink)
      3. Peel Chains (sequential linear hops peeling off funds)
      4. Circular Mixing Loops (cycles traversing mixer pools)
    """
    logger.info("Executing topological Ring Detection on suspicious subgraphs...")
    rings: List[Dict[str, Any]] = []

    tx_ids = df_8["txId"].values
    tx_to_role = dict(zip(tx_ids, node_types))
    tx_to_score = dict(zip(tx_ids, anomaly_scores))
    tx_to_vol = dict(zip(tx_ids, df_8["transactedVolumeBtc"]))
    tx_to_step = dict(zip(tx_ids, df_8["timeStep"]))

    # Construct suspicious subgraph: illicit/mule/sink/mixer nodes
    suspicious_ids = set(tx for tx, role in tx_to_role.items() if role in ["mule", "sink", "mixer"])

    G_susp = nx.DiGraph()
    G_susp.add_nodes_from(suspicious_ids)

    valid_edges = df_edges[
        df_edges["txId1"].isin(suspicious_ids) & df_edges["txId2"].isin(suspicious_ids)
    ]
    edge_records = []
    for _, r in valid_edges.iterrows():
        G_susp.add_edge(r["txId1"], r["txId2"])
        edge_records.append((r["txId1"], r["txId2"]))

    # 1. Detect Cycles (Circular Rings & Mixing Loops)
    # Search for simple cycles up to length 7
    try:
        cycles = []
        for cycle in nx.simple_cycles(G_susp):
            if 3 <= len(cycle) <= 8:
                cycles.append(cycle)
            if len(cycles) >= 15:
                break
    except Exception:
        cycles = []

    ring_idx = 1
    processed_cycle_nodes = set()

    for cycle in cycles:
        cycle_set = set(cycle)
        if len(cycle_set & processed_cycle_nodes) > (len(cycle) // 2):
            continue  # skip heavily overlapping cycles
        processed_cycle_nodes.update(cycle_set)

        has_mixer = any(tx_to_role.get(n) == "mixer" for n in cycle)
        pattern = "Circular Mixing Loop" if has_mixer else "Synthetic Identity Ring"
        avg_risk = float(np.mean([tx_to_score.get(n, 0.85) for n in cycle]))
        tot_vol = float(np.sum([tx_to_vol.get(n, 12.0) for n in cycle]))
        step = int(tx_to_step.get(cycle[0], 12))

        # Identify internal edges
        ring_edge_ids = [
            f"edge_{cycle[i]}_{cycle[(i+1)%len(cycle)]}" for i in range(len(cycle))
        ]

        explanation = (
            f"Automated cycle detection discovered a {len(cycle)}-node closed transaction loop cycling "
            f"{tot_vol:.1f} BTC. Topology exhibits circular layering characteristic of synthetic identity churn."
            if not has_mixer
            else f"{len(cycle)}-node mixing ring cycling {tot_vol:.1f} BTC through CoinJoin/mixer pool to obfuscate provenance."
        )

        rings.append({
            "id": f"ring_aml_{ring_idx:02d}",
            "title": f"{pattern} #{ring_idx}",
            "patternType": pattern,
            "riskScore": round(avg_risk, 3),
            "totalVolume": round(tot_vol, 1),
            "nodeIds": cycle,
            "edgeIds": ring_edge_ids,
            "detectionTime": f"{ring_idx * 15} minutes ago",
            "status": "Flagged" if avg_risk > 0.90 else "Investigating",
            "timeStep": step,
            "explanation": explanation,
        })
        ring_idx += 1

    # 2. Detect Fan-In Smurfing (to Sink nodes)
    sinks = [n for n in suspicious_ids if tx_to_role.get(n) == "sink"]
    for sink in sinks:
        in_mules = list(G_susp.predecessors(sink))
        if len(in_mules) >= 3:
            smurf_nodes = in_mules[:6] + [sink]
            tot_vol = float(np.sum([tx_to_vol.get(n, 9.9) for n in smurf_nodes]))
            avg_risk = float(np.mean([tx_to_score.get(n, 0.88) for n in smurf_nodes]))
            step = int(tx_to_step.get(sink, 12))
            smurf_edges = [f"edge_{m}_{sink}" for m in in_mules[:6]]

            rings.append({
                "id": f"ring_aml_{ring_idx:02d}",
                "title": f"Fan-In Structuring to Sink #{ring_idx}",
                "patternType": "Smurfing & Layering",
                "riskScore": round(avg_risk, 3),
                "totalVolume": round(tot_vol, 1),
                "nodeIds": smurf_nodes,
                "edgeIds": smurf_edges,
                "detectionTime": f"{ring_idx * 20} minutes ago",
                "status": "SAR Filed",
                "timeStep": step,
                "explanation": (
                    f"Fan-in structuring syndicate detected: {len(in_mules)} mule entities aggregating "
                    f"{tot_vol:.1f} BTC into high-risk sink address {sink} to circumvent AML thresholds."
                ),
            })
            ring_idx += 1
            if ring_idx > 25:
                break

    # 3. Detect Peel Chains (linear paths with low in-degree and branch outputs)
    for node in suspicious_ids:
        if G_susp.in_degree(node) == 1 and G_susp.out_degree(node) >= 1:
            # Trace downstream path up to 5 hops
            chain = [node]
            curr = node
            while len(chain) < 5:
                succs = list(G_susp.successors(curr))
                if not succs:
                    break
                next_node = succs[0]
                if next_node in chain:
                    break
                chain.append(next_node)
                curr = next_node

            if len(chain) >= 4:
                tot_vol = float(np.sum([tx_to_vol.get(n, 15.0) for n in chain]))
                avg_risk = float(np.mean([tx_to_score.get(n, 0.82) for n in chain]))
                step = int(tx_to_step.get(node, 12))
                peel_edges = [f"edge_{chain[i]}_{chain[i+1]}" for i in range(len(chain) - 1)]

                rings.append({
                    "id": f"ring_aml_{ring_idx:02d}",
                    "title": f"Peel Chain Exfiltration #{ring_idx}",
                    "patternType": "Peel Chain Exfiltration",
                    "riskScore": round(avg_risk, 3),
                    "totalVolume": round(tot_vol, 1),
                    "nodeIds": chain,
                    "edgeIds": peel_edges,
                    "detectionTime": f"{ring_idx * 12} minutes ago",
                    "status": "Investigating",
                    "timeStep": step,
                    "explanation": (
                        f"Multi-hop peel chain detected across {len(chain)} hops peeling off BTC "
                        f"increments while forwarding remainder through mule relays."
                    ),
                })
                ring_idx += 1
                if ring_idx > 30:
                    break

    logger.info("Detected %d money laundering ring structures across the dataset", len(rings))
    return rings


# ─── Compute Graph Layout Positions ───────────────────────────────────────────
def compute_graph_layout(
    df_8: pd.DataFrame,
    df_edges: pd.DataFrame,
    embeddings_2d: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Computes 2D canvas coordinates (x, y in [80, 920]) for UI visualization.
    Blends spring layout with spectral/PCA manifold coordinates for stability.
    """
    logger.info("Computing 2D graph layout coordinates (x, y)...")
    n_nodes = len(df_8)
    tx_ids = df_8["txId"].values

    # Scale embeddings_2d from [-1, 1] to [120, 880]
    x_coords = 500.0 + embeddings_2d[:, 0] * 380.0
    y_coords = 500.0 + embeddings_2d[:, 1] * 380.0

    # For smaller graphs (<1000 nodes), refine with NetworkX spring layout
    if n_nodes <= 1000:
        G = nx.Graph()
        G.add_nodes_from(tx_ids)
        edges = list(zip(df_edges["txId1"], df_edges["txId2"]))
        G.add_edges_from(edges)
        pos = nx.spring_layout(G, k=0.15, iterations=30, seed=42)
        for i, tx in enumerate(tx_ids):
            if tx in pos:
                x_coords[i] = round(float(pos[tx][0] * 400.0 + 500.0), 1)
                y_coords[i] = round(float(pos[tx][1] * 400.0 + 500.0), 1)

    return np.round(x_coords, 1), np.round(y_coords, 1)


# ─── Generate Memgraph Cypher CQL ─────────────────────────────────────────────
def generate_memgraph_cql(
    nodes: List[Dict[str, Any]],
    edges: List[Dict[str, Any]],
    output_path: str,
    max_cql_nodes: int = 500,
):
    """
    Generates Memgraph-compatible Cypher CQL statements for database seeding.
    """
    logger.info("Generating Memgraph Cypher script: %s", output_path)
    cql_lines = [
        "// GraphGuard AI — Memgraph Platform Seeding Script",
        "// Schema: Nodes (:Node), Edges (:TRANSFERRED_TO)",
        "CREATE CONSTRAINT ON (n:Node) ASSERT n.id IS UNIQUE;",
        "CREATE INDEX ON :Node(id);",
        "CREATE INDEX ON :Node(type);",
        "CREATE INDEX ON :Node(timeStep);",
        "",
    ]

    # Sample nodes if large
    export_nodes = nodes[:max_cql_nodes]
    node_id_set = set(n["id"] for n in export_nodes)

    cql_lines.append("// ─── Nodes ───────────────────────────────────────────────")
    for n in export_nodes:
        f = n["features"]
        stmt = (
            f"CREATE (:Node {{"
            f"id: '{n['id']}', label: '{n['label']}', address: '{n['address']}', "
            f"type: '{n['type']}', balance: {n['balance']}, anomalyScore: {n['anomalyScore']}, "
            f"predictedClass: '{n['predictedClass']}', groundTruth: '{n.get('groundTruth', 'unknown')}', "
            f"timeStep: {n['timeStep']}, inDegree: {f['inDegree']}, outDegree: {f['outDegree']}, "
            f"transactedVolumeBtc: {f['transactedVolumeBtc']}, feeRateSats: {f['feeRateSats']}, "
            f"avgNeighborRisk: {f['avgNeighborRisk']}, temporalVelocity: {f['temporalVelocity']}, "
            f"burstScore: {f['burstScore']}, circularityIndex: {f['circularityIndex']}, "
            f"embeddingX: {n['embedding'][0]}, embeddingY: {n['embedding'][1]}, "
            f"posX: {n['x']}, posY: {n['y']}}});"
        )
        cql_lines.append(stmt)

    cql_lines.append("\n// ─── Edges ───────────────────────────────────────────────")
    export_edges = [e for e in edges if e["source"] in node_id_set and e["target"] in node_id_set][:max_cql_nodes * 2]
    for e in export_edges:
        stmt = (
            f"MATCH (s:Node {{id: '{e['source']}'}}), (t:Node {{id: '{e['target']}'}}) "
            f"CREATE (s)-[:TRANSFERRED_TO {{"
            f"id: '{e['id']}', amount: {e['amount']}, timeStep: {e['timeStep']}, "
            f"attentionWeight: {e['attentionWeight']}, latencyMs: {e['latencyMs']}, "
            f"isFlagged: {'true' if e['isFlagged'] else 'false'}, txHash: '{e['txHash']}', "
            f"anomalyContribution: {e['anomalyContribution']}}}]->(t);"
        )
        cql_lines.append(stmt)

    with open(output_path, "w", encoding="utf-8") as f:
        f.write("\n".join(cql_lines) + "\n")


# ─── Main Pipeline Execution ──────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser(
        description="GraphGuard AI — Elliptic AML Dataset Ingestion & Feature Engineering"
    )
    parser.add_argument("--input-dir", type=str, default="../data/elliptic", help="Directory containing Elliptic CSVs")
    parser.add_argument("--output-dir", type=str, default="../data", help="Directory to save ingested JSON and CQL files")
    parser.add_argument("--max-nodes", type=int, default=0, help="Maximum nodes to process (0 = all)")
    parser.add_argument("--sample-for-frontend", type=int, default=200, help="Node count for client-side sample bundle")

    args = parser.parse_args()
    os.makedirs(args.output_dir, exist_ok=True)

    print("=" * 70)
    print("  GraphGuard AI — Elliptic AML Data Ingestion Pipeline")
    print("=" * 70)

    # 1. Load Data
    df_features, df_edges, df_classes, is_real = load_data(args.input_dir, args.max_nodes)

    # 2. Project Features to 8-feature schema + Manifold
    df_8, embeddings_2d, pca_comps = project_features(df_features, df_edges, df_classes)

    # 3. Role Classification & Anomaly Scoring
    node_types, anomaly_scores, pred_classes = assign_node_roles(df_8, df_classes)

    # 4. Ring Detection
    rings = detect_aml_rings(df_8, df_edges, node_types, anomaly_scores)

    # 5. Graph Layout Coordinates
    x_coords, y_coords = compute_graph_layout(df_8, df_edges, embeddings_2d)

    # 6. Build Master Node Records (server.ts / App.tsx compatible)
    logger.info("Constructing master node & edge entities...")
    class_map = {"1": "illicit", "2": "licit", 1: "illicit", 2: "licit", "unknown": "unknown"}
    cls_dict = dict(zip(df_classes["txId"], df_classes["class"].map(class_map).fillna("unknown")))

    nodes: List[Dict[str, Any]] = []
    for i, row in df_8.iterrows():
        tx = row["txId"]
        role = node_types[i]
        gt = cls_dict.get(tx, "unknown")

        # Human-readable labels
        if role == "sink":
            lbl = f"Ransomware Sink [{tx[-6:]}]"
        elif role == "mixer":
            lbl = f"Wasabi Pool [{tx[-6:]}]"
        elif role == "mule":
            lbl = f"Mule Relay [{tx[-6:]}]"
        else:
            lbl = f"Licit Tx [{tx[-6:]}]"

        addr = f"0x{tx[-8:] if len(tx)>=8 else tx}a9e2"
        balance = round(float(row["transactedVolumeBtc"] * random.uniform(0.1, 0.4)), 2)

        node_entry = {
            "id": str(tx),
            "label": lbl,
            "address": addr,
            "type": role,
            "balance": balance,
            "anomalyScore": anomaly_scores[i],
            "predictedClass": pred_classes[i],
            "groundTruth": gt,
            "timeStep": int(row["timeStep"]),
            "features": {
                "inDegree": float(row["inDegree"]),
                "outDegree": float(row["outDegree"]),
                "transactedVolumeBtc": float(row["transactedVolumeBtc"]),
                "feeRateSats": float(row["feeRateSats"]),
                "avgNeighborRisk": float(row["avgNeighborRisk"]),
                "temporalVelocity": float(row["temporalVelocity"]),
                "burstScore": float(row["burstScore"]),
                "circularityIndex": float(row["circularityIndex"]),
            },
            "embedding": [round(float(embeddings_2d[i, 0]), 4), round(float(embeddings_2d[i, 1]), 4)],
            "x": float(x_coords[i]),
            "y": float(y_coords[i]),
        }
        nodes.append(node_entry)

    # 7. Build Master Edge Records
    node_set = set(n["id"] for n in nodes)
    valid_edges = df_edges[df_edges["txId1"].isin(node_set) & df_edges["txId2"].isin(node_set)]

    edges: List[Dict[str, Any]] = []
    now_ts = int(time.time() * 1000)

    for idx, r in enumerate(valid_edges.itertuples(index=False)):
        u = str(r[0])
        v = str(r[1])
        u_role = node_types[df_8[df_8["txId"] == u].index[0]] if u in node_set else "licit"
        v_role = node_types[df_8[df_8["txId"] == v].index[0]] if v in node_set else "licit"

        is_flagged = (u_role in ["mule", "sink", "mixer"]) or (v_role in ["mule", "sink", "mixer"])
        atten = round(random.uniform(0.85, 0.98) if is_flagged else random.uniform(0.08, 0.25), 3)
        contrib = round(random.uniform(0.80, 0.96) if is_flagged else random.uniform(0.02, 0.10), 3)
        amt = round(random.uniform(5.0, 45.0) if is_flagged else random.uniform(0.1, 10.0), 2)
        step = int(df_8[df_8["txId"] == u]["timeStep"].values[0]) if u in node_set else 12

        edges.append({
            "id": f"edge_{idx}",
            "source": u,
            "target": v,
            "amount": amt,
            "timestamp": now_ts - (idx * 15000),
            "timeStep": step,
            "attentionWeight": atten,
            "latencyMs": round(random.uniform(0.8, 3.2), 2),
            "isFlagged": is_flagged,
            "txHash": f"0x{random.randint(10000000, 99999999):x}",
            "anomalyContribution": contrib,
        })

    logger.info("Compiled %d graph nodes and %d transaction edges", len(nodes), len(edges))

    # 8. Export Full Datasets for server.ts
    nodes_file = os.path.join(args.output_dir, "elliptic_nodes.json")
    edges_file = os.path.join(args.output_dir, "elliptic_edges.json")
    rings_file = os.path.join(args.output_dir, "elliptic_rings.json")

    logger.info("Writing full datasets to '%s'...", args.output_dir)
    with open(nodes_file, "w", encoding="utf-8") as f:
        json.dump(nodes, f, indent=2)

    with open(edges_file, "w", encoding="utf-8") as f:
        json.dump(edges, f, indent=2)

    with open(rings_file, "w", encoding="utf-8") as f:
        json.dump(rings, f, indent=2)

    # 9. Export Frontend Sample Subset
    # Sample nodes ensuring inclusion of all ring nodes + connected licit
    sample_size = min(args.sample_for_frontend, len(nodes))
    ring_node_ids = set()
    for r in rings[:5]:
        ring_node_ids.update(r["nodeIds"])

    selected_nodes = [n for n in nodes if n["id"] in ring_node_ids]
    remaining = [n for n in nodes if n["id"] not in ring_node_ids]
    needed = sample_size - len(selected_nodes)
    if needed > 0:
        selected_nodes.extend(random.sample(remaining, min(needed, len(remaining))))

    sel_node_ids = set(n["id"] for n in selected_nodes)
    selected_edges = [e for e in edges if e["source"] in sel_node_ids and e["target"] in sel_node_ids]
    selected_rings = [r for r in rings if set(r["nodeIds"]).issubset(sel_node_ids)][:5]
    if not selected_rings and rings:
        selected_rings = rings[:3]

    frontend_bundle = {
        "nodes": selected_nodes,
        "edges": selected_edges,
        "rings": selected_rings,
    }
    frontend_sample_file = os.path.join(args.output_dir, "elliptic_frontend_sample.json")
    with open(frontend_sample_file, "w", encoding="utf-8") as f:
        json.dump(frontend_bundle, f, indent=2)
    logger.info("Frontend sample bundle written: %s (%d nodes, %d edges, %d rings)",
                frontend_sample_file, len(selected_nodes), len(selected_edges), len(selected_rings))

    # 10. Export Memgraph Cypher CQL
    cql_file = os.path.join(args.output_dir, "elliptic_cypher.cql")
    generate_memgraph_cql(nodes, edges, cql_file, max_cql_nodes=300)

    # 11. Export Dataset Statistics JSON
    role_counts = pd.Series(node_types).value_counts().to_dict()
    pattern_counts = pd.Series([r["patternType"] for r in rings]).value_counts().to_dict() if rings else {}
    gt_counts = pd.Series([n["groundTruth"] for n in nodes]).value_counts().to_dict()

    stats = {
        "dataset": "Elliptic Bitcoin AML Dataset" if is_real else "Synthetic Elliptic AML Graph",
        "isRealData": is_real,
        "totalNodes": len(nodes),
        "totalEdges": len(edges),
        "groundTruthCounts": gt_counts,
        "nodeTypeBreakdown": role_counts,
        "timeSteps": int(df_8["timeStep"].nunique()),
        "ringsDetected": len(rings),
        "ringPatternBreakdown": pattern_counts,
        "totalVolumeBtc": round(float(df_8["transactedVolumeBtc"].sum()), 2),
        "meanAnomalyScore": round(float(np.mean(anomaly_scores)), 4),
        "illicitRatio": round(float((pd.Series(node_types) != "licit").mean()), 4),
        "exportedFiles": {
            "nodes": "elliptic_nodes.json",
            "edges": "elliptic_edges.json",
            "rings": "elliptic_rings.json",
            "frontend_sample": "elliptic_frontend_sample.json",
            "cypher": "elliptic_cypher.cql",
        },
    }
    stats_file = os.path.join(args.output_dir, "elliptic_stats.json")
    with open(stats_file, "w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)
    logger.info("Dataset statistics saved to: %s", stats_file)

    print("\n" + "=" * 70)
    print(f"  Elliptic Ingestion Pipeline Finished Successfully!")
    print(f"  Nodes Processed:   {len(nodes)}")
    print(f"  Edges Processed:   {len(edges)}")
    print(f"  Rings Detected:    {len(rings)}")
    print(f"  Output Directory:  {args.output_dir}")
    print("=" * 70 + "\n")


if __name__ == "__main__":
    main()
