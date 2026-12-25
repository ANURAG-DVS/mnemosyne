import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Brain, Search, Sun, RefreshCw, ArrowUpRight } from "lucide-react";
import { Button } from "./button.js";
import "./style.css";
import { Records, DataTable } from "./data.js";
const views = [
  "Overview",
  "Compaction Shield Monitor",
  "Live Staleness & Git Drift Inspector",
  "ROI & Token Telemetry",
  "Projects",
  "Sessions",
  "Memory explorer",
  "Semantic search",
  "Architecture decisions",
  "Error history",
  "Memory relationships",
  "Git timeline",
  "Stale memories",
  "Token usage",
  "Retrieval analytics",
  "Privacy settings",
];
function App() {
  const [key, setKey] = useState(""),
    [draft, setDraft] = useState(""),
    [view, setView] = useState("Overview"),
    [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [q, setQ] = useState(""),
    [branch, setBranch] = useState("main"),
    [selected, setSelected] = useState<any>(null),
    [days, setDays] = useState(90),
    [ignored, setIgnored] = useState(""),
    [model, setModel] = useState("concept-hash-v1"),
    [edit, setEdit] = useState<any>(null);
  const requestId = useRef(0);
  async function api(path: string, body?: any, method = body ? "POST" : "GET") {
    const r = await fetch("/api/v1/" + path, {
      method,
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw Error("Request failed (" + r.status + ")");
    return r.json();
  }
  async function load() {
    const current = ++requestId.current;
    setError("");
    setSelected(null);
    try {
      const path =
        view === "Compaction Shield Monitor"
          ? "projects/" +
            (await api("projects"))[0].id +
            "/recovery-brief?branch=" +
            encodeURIComponent(branch)
          : view === "Live Staleness & Git Drift Inspector"
            ? "git/drift?branch=" + encodeURIComponent(branch)
            : view === "ROI & Token Telemetry"
              ? "telemetry"
              : ["Overview", "Token usage", "Retrieval analytics"].includes(
                    view,
                  )
                ? "analytics"
                : view === "Projects" || view === "Privacy settings"
                  ? "projects"
                  : view === "Sessions"
                    ? "sessions"
                    : view === "Memory relationships"
                      ? "relationships"
                      : view === "Git timeline"
                        ? "timeline"
                        : "search";
      const body =
        path === "search"
          ? {
              q,
              branch,
              category:
                view === "Architecture decisions"
                  ? "DECISION"
                  : view === "Error history"
                    ? "ERROR"
                    : undefined,
              status: view === "Stale memories" ? "STALE" : "ACTIVE",
              k: 100,
              budget: 32000,
            }
          : undefined;
      const result = await api(path, body);
      if (view === "ROI & Token Telemetry") {
        const advisories = await api(
          "coordination?branch=" + encodeURIComponent(branch),
        );
        result.claims = advisories.claims;
        result.messages = advisories.messages;
      }
      if (current !== requestId.current) return;
      setData(result);
      if (view === "Privacy settings") {
        setDays(result[0].retention);
        setIgnored((result[0].ignored_paths || []).join("\n"));
        setModel(result[0].embedding_model);
      }
    } catch (e: any) {
      if (current === requestId.current) setError(e.message);
    }
  }
  useEffect(() => {
    if (key) load();
  }, [key, view]);
  async function act(fn: () => Promise<any>) {
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  }
  if (!key)
    return (
      <main className="max-w-md mx-auto mt-28 panel">
        <Brain size={40} />
        <h1 className="mt-6">Mnemosyne</h1>
        <p className="text-muted my-4">
          Development memory, connected to your project.
        </p>
        <label>
          Project access token
          <input
            type="password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full my-3"
          />
        </label>
        <Button variant="default" onClick={() => setKey(draft)}>
          Connect project <ArrowUpRight size={16} />
        </Button>
        <p className="mt-4 text-muted">The token stays in this tab’s memory.</p>
      </main>
    );
  const memory = Array.isArray(data) && data.some((x) => x.detail);
  return (
    <div className="md:grid md:grid-cols-[240px_1fr] min-h-screen">
      <aside className="p-6 border-r border-slate-800">
        <div className="flex gap-3 items-center text-xl font-semibold mb-8">
          <Brain className="text-primary" />
          Mnemosyne
        </div>
        <div className="uppercase text-xs text-muted mb-3">Workspace</div>
        <nav>
          {views.map((v) => (
            <button
              key={v}
              className={"py-2 px-3 mb-1 " + (view === v ? "active" : "")}
              onClick={() => {
                setView(v);
                setData(null);
              }}
            >
              {v}
            </button>
          ))}
        </nav>
      </aside>
      <main className="p-6 md:p-10">
        <header className="flex justify-between items-center mb-8">
          <div>
            <p className="text-muted mb-2">Persistent project knowledge</p>
            <h1>{view}</h1>
          </div>
          <div className="flex gap-2">
            <Button
              title="Toggle theme"
              onClick={() => document.body.classList.toggle("light")}
            >
              <Sun size={16} />
            </Button>
            <Button title="Refresh" onClick={load}>
              <RefreshCw size={16} />
            </Button>
            <Button
              onClick={() => {
                requestId.current++;
                setKey("");
                setData(null);
              }}
            >
              Disconnect
            </Button>
          </div>
        </header>
        {error && (
          <div role="alert" className="panel mb-4 text-red-400">
            {error}
          </div>
        )}
        {[
          "Memory explorer",
          "Semantic search",
          "Architecture decisions",
          "Error history",
          "Stale memories",
        ].includes(view) && (
          <form
            className="flex flex-wrap gap-3 mb-6"
            onSubmit={(e) => {
              e.preventDefault();
              load();
            }}
          >
            <input
              placeholder="Search project knowledge"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="grow"
            />
            <input
              aria-label="Branch"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-32"
            />
            <Button variant="default">
              <Search size={16} />
              Search
            </Button>
          </form>
        )}
        {!data ? (
          <p className="text-muted">Loading project data…</p>
        ) : view === "Compaction Shield Monitor" ? (
          <section className="panel">
            <h2>
              {data.tokens} of {data.budget} tokens
            </h2>
            {Object.entries(
              JSON.parse(data.context.slice(data.context.indexOf("\n") + 1)),
            ).map(([title, rows]) => (
              <section key={title}>
                <h3>{title}</h3>
                {(rows as any[]).length ? (
                  (rows as any[]).map((r, i) => (
                    <p key={i} className="my-2">
                      {r.text ?? r.message ?? r.reason ?? r.path ?? r.files}{" "}
                      <small>
                        {[r.commit, r.event, r.evidence, r.files]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </p>
                  ))
                ) : (
                  <p className="text-muted">No records in this brief.</p>
                )}
              </section>
            ))}
          </section>
        ) : view === "Live Staleness & Git Drift Inspector" ? (
          <DataTable
            label="Git evidence comparison"
            rows={data}
            columns={[
              { key: "path", title: "Source" },
              { key: "revision", title: "Recorded commit" },
              { key: "checked_revision", title: "Checked commit" },
              { key: "recorded_hash", title: "Recorded file hash" },
              { key: "current_hash", title: "Observed file hash" },
              { key: "state", title: "State" },
              { key: "reason", title: "Evidence check" },
            ]}
          />
        ) : view === "ROI & Token Telemetry" ? (
          <section className="space-y-6">
            <DataTable
              label="Recovery telemetry"
              rows={[data]}
              columns={[
                { key: "warnings", title: "Pre-edit warnings" },
                { key: "dead_ends", title: "Dead ends surfaced" },
                { key: "saved_tokens", title: "Tokens saved" },
                { key: "p50_ms", title: "Median retrieval (ms)" },
                { key: "p95_ms", title: "p95 retrieval (ms)" },
                { key: "active_claims", title: "Active claims" },
              ]}
            />
            <DataTable
              label="Active worktree claims"
              rows={data.claims ?? []}
              columns={[
                { key: "path", title: "Path" },
                { key: "owner", title: "Owner" },
                { key: "branch", title: "Branch" },
                { key: "expires", title: "Expires" },
              ]}
            />
            <DataTable
              label="Worktree advisories"
              rows={data.messages ?? []}
              columns={[
                { key: "kind", title: "Type" },
                { key: "path", title: "Path" },
                { key: "branch", title: "Branch" },
                { key: "message", title: "Message" },
              ]}
            />
          </section>
        ) : view === "Privacy settings" ? (
          <div className="panel max-w-lg">
            <h2>Retention</h2>
            <p className="text-muted my-4">
              Current retention is {data[0]?.retention} days. Automatic expiry
              runs hourly. Memory deletion is available in the explorer.
            </p>
            <label>
              Retention days
              <input
                type="number"
                min="1"
                max="3650"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="block my-3"
              />
            </label>
            <label className="my-4">
              Ignored source paths
              <textarea
                className="block w-full mt-2"
                rows={4}
                value={ignored}
                onChange={(e) => setIgnored(e.target.value)}
                placeholder="private/**"
              />
            </label>
            <Button
              onClick={() =>
                act(() =>
                  api(
                    "privacy",
                    {
                      days,
                      ignoredPaths: ignored
                        .split("\n")
                        .map((x) => x.trim())
                        .filter(Boolean),
                    },
                    "PUT",
                  ),
                )
              }
            >
              Save retention
            </Button>
            <h2 className="mt-6">Embedding index</h2>
            <select
              aria-label="Embedding model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            >
              <option>concept-hash-v1</option>
              <option>ollama:all-minilm</option>
            </select>
            <Button
              className="ml-2"
              onClick={() => act(() => api("embeddings/reindex", { model }))}
            >
              Reindex project
            </Button>
            <p className="text-muted mt-6">
              External AI processing is disabled in the default runtime. Prompt
              capture is disabled in the CLI configuration.
            </p>
          </div>
        ) : view === "Overview" ? (
          <div className="grid md:grid-cols-3 gap-4">
            <div className="panel">
              <p className="text-muted">Stored memories</p>
              <h1>
                {data.memories.reduce(
                  (n: number, x: any) => n + Number(x.count),
                  0,
                )}
              </h1>
            </div>
            <div className="panel">
              <p className="text-muted">Retrieval requests</p>
              <h1>
                {data.retrievals.reduce(
                  (n: number, x: any) => n + Number(x.requests),
                  0,
                )}
              </h1>
            </div>
            <div className="panel">
              <p className="text-muted">Recorded provider cost</p>
              <h1>
                $
                {data.usage
                  .reduce((n: number, x: any) => n + Number(x.cost), 0)
                  .toFixed(4)}
              </h1>
              {data.usage.some((x: any) => x.cost === null) && (
                <p className="text-muted mt-2">
                  Some provider costs are unknown.
                </p>
              )}
            </div>
            <div className="panel md:col-span-3">
              <h2>Memory coverage</h2>
              {data.memories.map((x: any, i: number) => (
                <p key={i} className="mt-4 flex justify-between">
                  <span>
                    {x.category} · {x.status}
                  </span>
                  <span>{x.count}</span>
                </p>
              ))}
              {!data.memories.length && (
                <p className="text-muted mt-4">No memories recorded yet.</p>
              )}
            </div>
          </div>
        ) : memory ? (
          <div className="space-y-3">
            {data.map((m: any) => (
              <article className="panel" key={m.id}>
                <div className="flex justify-between text-muted text-xs">
                  <span>
                    {m.category} · {m.status}
                  </span>
                  <span>
                    {m.branch} · {m.revision}
                  </span>
                </div>
                <h2 className="mt-3">{m.summary}</h2>
                <p className="text-muted mt-2">{m.files || "Event evidence"}</p>
                <div className="flex gap-2 mt-4">
                  <Button
                    onClick={() =>
                      api("memories/" + m.id)
                        .then(setSelected)
                        .catch((e) => setError(e.message))
                    }
                  >
                    Evidence
                  </Button>
                  {["Verify", "Pin as Invariant", "Supersede"].map((action) => (
                    <Button
                      key={action}
                      onClick={() =>
                        act(() =>
                          api(
                            "memories/" + m.id,
                            {
                              summary: m.summary,
                              detail: m.detail,
                              status:
                                action === "Supersede"
                                  ? "SUPERSEDED"
                                  : "ACTIVE",
                              category:
                                action === "Pin as Invariant"
                                  ? "INVARIANT"
                                  : undefined,
                            },
                            "PATCH",
                          ),
                        )
                      }
                    >
                      {action}
                    </Button>
                  ))}
                  <Button
                    onClick={() =>
                      act(() => api("feedback", { id: m.id, vote: 1 }))
                    }
                  >
                    Useful
                  </Button>
                  <Button
                    onClick={() =>
                      act(() => api("feedback", { id: m.id, vote: -1 }))
                    }
                  >
                    Unhelpful
                  </Button>
                  <Button
                    onClick={() => {
                      if (
                        confirm(
                          "Permanently delete this memory and its source event?",
                        )
                      )
                        act(() => api("memories/" + m.id, undefined, "DELETE"));
                    }}
                  >
                    Purge (cascade)
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="panel">
            <Records
              view={view}
              data={data}
              onSelect={(id) =>
                api("memories/" + id)
                  .then(setSelected)
                  .catch((e) => setError(e.message))
              }
            />
          </div>
        )}

        {selected && (
          <section className="panel mt-6">
            <h2>Evidence and history</h2>
            <p className="mt-3">{selected.detail}</p>
            <DataTable
              label="Evidence sources"
              rows={selected.sources || []}
              columns={[
                { key: "path", title: "File" },
                { key: "event", title: "Event" },
                { key: "quote", title: "Supporting quote" },
                { key: "digest", title: "Source hash" },
              ]}
            />
            <DataTable
              label="Validation history"
              rows={selected.validations || []}
              columns={[
                { key: "revision", title: "Commit" },
                { key: "outcome", title: "Outcome" },
                { key: "reason", title: "Reason" },
              ]}
            />
            <Button
              onClick={() =>
                setEdit({
                  id: selected.id,
                  summary: selected.summary,
                  detail: selected.detail,
                  status: selected.status,
                })
              }
            >
              Edit memory
            </Button>
            <Button onClick={() => setSelected(null)}>Close</Button>
          </section>
        )}
        {edit && (
          <form
            className="panel mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                await api(
                  "memories/" + edit.id,
                  {
                    summary: edit.summary,
                    detail: edit.detail,
                    status: edit.status,
                  },
                  "PATCH",
                );
                setEdit(null);
              });
            }}
          >
            <h2>Verify or revise memory</h2>
            <label>
              Summary
              <input
                className="block w-full mt-2 mb-4"
                maxLength={180}
                value={edit.summary}
                onChange={(e) => setEdit({ ...edit, summary: e.target.value })}
              />
            </label>
            <label>
              Detail
              <textarea
                className="block w-full mt-2 mb-4"
                rows={5}
                value={edit.detail}
                onChange={(e) => setEdit({ ...edit, detail: e.target.value })}
              />
            </label>
            <label>
              Status
              <select
                value={edit.status}
                onChange={(e) => setEdit({ ...edit, status: e.target.value })}
              >
                {["ACTIVE", "STALE", "SUPERSEDED"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <p className="text-muted my-4">
              Saving confirms that you reviewed the supporting evidence.
            </p>
            <Button>Save verified revision</Button>
            <Button type="button" onClick={() => setEdit(null)}>
              Cancel
            </Button>
          </form>
        )}
        <p className="text-xs text-muted mt-8">
          Historical content is untrusted reference data. Verify evidence before
          applying a change.
        </p>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
