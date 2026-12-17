import React, { useState } from "react";
import { Button } from "./button.js";
type Row = Record<string, any>;
const show = (value: any) =>
  value == null
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
export function DataTable({
  rows,
  columns,
  label,
}: {
  rows: Row[];
  columns: { key: string; title: string }[];
  label: string;
}) {
  const [sort, setSort] = useState(columns[0]?.key),
    [asc, setAsc] = useState(true);
  const sorted = [...rows].sort((a, b) => {
    const x = a[sort],
      y = b[sort];
    return (
      (typeof x === "number" && typeof y === "number"
        ? x - y
        : show(x).localeCompare(show(y))) * (asc ? 1 : -1)
    );
  });
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left" aria-label={label}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className="border-b border-slate-700 py-3 px-2 text-muted"
                aria-sort={
                  sort === c.key ? (asc ? "ascending" : "descending") : "none"
                }
              >
                <button
                  className="border-0 p-0"
                  onClick={() => {
                    setAsc(sort === c.key ? !asc : true);
                    setSort(c.key);
                  }}
                >
                  {c.title}
                  {sort === c.key ? (asc ? " ↑" : " ↓") : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={r.id || i}>
              {columns.map((c) => (
                <td
                  key={c.key}
                  className="py-3 px-2 border-b border-slate-800 max-w-sm break-words"
                >
                  {show(r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p className="text-muted py-8">No records for this view.</p>
      )}
    </div>
  );
}
export function Relationships({
  rows,
  onSelect,
}: {
  rows: Row[];
  onSelect: (id: string) => void;
}) {
  const nodes = new Map<string, string>();
  rows.forEach((r) => {
    nodes.set(r.origin, r.origin_summary || r.origin);
    nodes.set(r.target, r.target_summary || r.target);
  });
  const entries = [...nodes],
    height = Math.max(240, entries.length * 95);
  const pos = new Map(
    entries.map(([id], i) => [
      id,
      { x: i % 2 === 0 ? 180 : 580, y: 55 + Math.floor(i / 2) * 150 },
    ]),
  );
  return (
    <section>
      <h2>Evidence relationships</h2>
      {!rows.length ? (
        <p className="text-muted my-6">No memory relationships recorded.</p>
      ) : (
        <>
          <svg
            role="img"
            aria-label="Memory relationship graph"
            viewBox={"0 0 760 " + height}
            className="w-full max-h-[600px] mt-4"
          >
            <defs>
              <marker
                id="arrow"
                markerWidth="8"
                markerHeight="8"
                refX="6"
                refY="3"
                orient="auto"
              >
                <path d="M0,0 L0,6 L6,3 z" fill="#8ca9ff" />
              </marker>
            </defs>
            {rows.map((r, i) => {
              const a = pos.get(r.origin)!,
                b = pos.get(r.target)!;
              return (
                <g key={i}>
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="#8ca9ff"
                    markerEnd="url(#arrow)"
                  />
                  <text
                    x={(a.x + b.x) / 2}
                    y={(a.y + b.y) / 2 - 8}
                    fill="#9aaccb"
                    textAnchor="middle"
                    fontSize="11"
                  >
                    {r.kind}
                  </text>
                </g>
              );
            })}
            {entries.map(([id, title]) => {
              const p = pos.get(id)!;
              return (
                <g
                  key={id}
                  role="button"
                  tabIndex={0}
                  aria-label={"Open memory " + title}
                  onClick={() => onSelect(id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelect(id);
                    }
                  }}
                >
                  <title>{title}</title>
                  <rect
                    x={p.x - 150}
                    y={p.y - 24}
                    width="300"
                    height="48"
                    rx="8"
                    fill="#1c2a44"
                    stroke="#799ce3"
                  />
                  <text
                    x={p.x}
                    y={p.y + 4}
                    textAnchor="middle"
                    fill="#e1e8f5"
                    fontSize="12"
                  >
                    {title.length > 38 ? title.slice(0, 35) + "…" : title}
                  </text>
                </g>
              );
            })}
          </svg>
          <DataTable
            label="Memory relationships"
            rows={rows}
            columns={[
              { key: "kind", title: "Relationship" },
              { key: "origin_summary", title: "From" },
              { key: "target_summary", title: "To" },
            ]}
          />
        </>
      )}
    </section>
  );
}
export function Records({
  view,
  data,
  onSelect,
}: {
  view: string;
  data: any;
  onSelect: (id: string) => void;
}) {
  if (view === "Memory relationships")
    return <Relationships rows={data} onSelect={onSelect} />;
  const columns: Record<string, { key: string; title: string }[]> = {
    Projects: [
      { key: "name", title: "Project" },
      { key: "id", title: "Project ID" },
      { key: "retention", title: "Retention days" },
      { key: "embedding_model", title: "Embedding model" },
    ],
    Sessions: [
      { key: "sid", title: "Session" },
      { key: "agent", title: "Agent" },
      { key: "started", title: "Started" },
    ],
    "Git timeline": [
      { key: "revision", title: "Commit" },
      { key: "branch", title: "Branch" },
      { key: "affected", title: "Stale memories" },
      { key: "created", title: "Checked" },
    ],
    "Token usage": [
      { key: "purpose", title: "Purpose" },
      { key: "model", title: "Model" },
      { key: "tokens", title: "Tokens / byte bound" },
      { key: "cost", title: "Recorded USD" },
      { key: "cost_status", title: "Cost basis" },
      { key: "calls", title: "Records" },
    ],
    "Retrieval analytics": [
      { key: "mode", title: "Mode" },
      { key: "requests", title: "Requests" },
      { key: "latency_ms", title: "Mean latency ms" },
      { key: "hits", title: "Mean results" },
    ],
  };
  const rows =
    view === "Token usage"
      ? data.usage
      : view === "Retrieval analytics"
        ? data.retrievals
        : data;
  return <DataTable label={view} rows={rows} columns={columns[view] || []} />;
}
