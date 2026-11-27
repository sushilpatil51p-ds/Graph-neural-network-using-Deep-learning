import React, { useState, useRef, useEffect } from 'react';
import { Activity, ChevronDown, ChevronUp, Wifi, AlertTriangle, CheckCircle, Zap } from 'lucide-react';
import { WsEvent } from '../services/useWebSocket';

export interface FeedEntry {
  id: string;
  ts: number;
  type: WsEvent['type'];
  label: string;
  sub: string;
  isFlagged: boolean;
}

interface LiveFeedPanelProps {
  events: FeedEntry[];
  wsConnectedClients: number;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 1000) return 'just now';
  if (diff < 60000) return `${Math.floor(diff / 1000)}s ago`;
  return `${Math.floor(diff / 60000)}m ago`;
}

function badgeStyle(type: string, isFlagged: boolean) {
  if (type === 'RING_ALERT') return 'bg-rose-950 border-rose-700 text-rose-300';
  if (type === 'TELEMETRY') return 'bg-indigo-950 border-indigo-700 text-indigo-300';
  if (isFlagged) return 'bg-amber-950 border-amber-700 text-amber-300';
  return 'bg-emerald-950 border-emerald-700 text-emerald-300';
}

function EventIcon({ type, isFlagged }: { type: string; isFlagged: boolean }) {
  if (type === 'RING_ALERT') return <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />;
  if (isFlagged) return <Zap className="w-3 h-3 text-amber-400 shrink-0" />;
  return <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />;
}

export const LiveFeedPanel: React.FC<LiveFeedPanelProps> = ({ events, wsConnectedClients }) => {
  const [collapsed, setCollapsed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  // Auto-scroll to bottom when new events arrive
  useEffect(() => {
    if (autoScroll && listRef.current && !collapsed) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [events, autoScroll, collapsed]);

  const handleScroll = () => {
    if (!listRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = listRef.current;
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 32);
  };

  return (
    <div className="absolute bottom-0 left-0 z-20 w-80 max-w-[calc(100vw-2rem)] select-none">
      {/* Panel header */}
      <div
        className="flex items-center justify-between px-3 py-1.5 bg-slate-900/95 border border-slate-700/80 rounded-t-xl backdrop-blur-md cursor-pointer hover:bg-slate-800/90 transition-colors"
        onClick={() => setCollapsed(c => !c)}
      >
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-[11px] font-semibold text-slate-200 uppercase tracking-wider">
            Live WS Feed
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-cyan-950 border border-cyan-800 text-cyan-300">
            {events.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {/* Connected clients badge */}
          <div className="flex items-center gap-1">
            <Wifi className="w-3 h-3 text-emerald-400" />
            <span className="text-[10px] text-emerald-400 font-mono">{wsConnectedClients}</span>
          </div>
          {collapsed
            ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          }
        </div>
      </div>

      {/* Event list */}
      {!collapsed && (
        <div className="bg-slate-950/95 border-x border-b border-slate-700/80 rounded-b-xl backdrop-blur-md overflow-hidden">
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="overflow-y-auto max-h-52 py-1 space-y-px"
            style={{ scrollbarWidth: 'thin' }}
          >
            {events.length === 0 ? (
              <div className="text-center text-slate-600 text-[11px] py-6 font-mono">
                Waiting for stream...
              </div>
            ) : (
              [...events].reverse().map(entry => (
                <div
                  key={entry.id}
                  className={`flex items-center gap-2 px-3 py-1 hover:bg-slate-800/60 transition-colors ${
                    entry.isFlagged ? 'border-l-2 border-amber-500/60' : 'border-l-2 border-transparent'
                  }`}
                >
                  <EventIcon type={entry.type} isFlagged={entry.isFlagged} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`text-[9px] font-mono px-1 py-px rounded border ${badgeStyle(entry.type, entry.isFlagged)}`}>
                        {entry.type === 'TX_STREAM' ? (entry.isFlagged ? 'FLAGGED' : 'TX') : entry.type}
                      </span>
                      <span className="text-[11px] text-slate-200 truncate font-mono">
                        {entry.label}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 truncate block">{entry.sub}</span>
                  </div>
                  <span className="text-[9px] text-slate-600 font-mono whitespace-nowrap shrink-0">
                    {timeAgo(entry.ts)}
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Auto-scroll indicator */}
          {!autoScroll && (
            <button
              onClick={() => {
                setAutoScroll(true);
                if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
              }}
              className="w-full text-center text-[10px] text-cyan-400 py-1 hover:bg-slate-800 border-t border-slate-800 transition-colors font-mono"
            >
              ↓ Jump to latest
            </button>
          )}
        </div>
      )}
    </div>
  );
};
