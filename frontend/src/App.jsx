import { useCallback, useEffect, useMemo, useState } from "react";

const OPERATIONS = [
  {
    id: "restart_health_service",
    label: "Restart health service",
    description: "Restart and verify the node health endpoint.",
  },
  {
    id: "apply_puppet_baseline",
    label: "Apply Puppet baseline",
    description: "Reapply the managed configuration and correct drift.",
  },
  {
    id: "optimize_resources",
    label: "Run eco-mode",
    description: "Stop the bounded workload and enforce the conservative baseline.",
  },
];

const POLL_INTERVAL_MS = 15000;

async function getJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.error || body.message || `Request failed (${response.status})`);
  }
  return body;
}

function formatTimestamp(value) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : date.toLocaleString();
}

function StatusBadge({ status, children }) {
  return <span className={`status-badge status-${status}`}>{children}</span>;
}

function Metric({ label, value }) {
  const available = Number.isFinite(value);
  const normalized = available ? Math.min(100, Math.max(0, value)) : 0;
  const state = normalized >= 90 ? "critical" : normalized >= 75 ? "warning" : "healthy";
  return (
    <div className="metric">
      <div className="metric-heading">
        <span>{label}</span>
        <strong>{available ? `${value.toFixed(1)}%` : "—"}</strong>
      </div>
      <div className="metric-track" aria-label={`${label} ${available ? `${value.toFixed(1)} percent` : "unavailable"}`}>
        <span className={`metric-fill metric-${state}`} style={{ width: `${normalized}%` }} />
      </div>
    </div>
  );
}

function NodeCard({ node }) {
  const isHealthy = node.status === "ok";
  const metrics = node.metrics || {};
  return (
    <article className="node-card">
      <div className="node-heading">
        <div>
          <p className="eyebrow">LAB NODE</p>
          <h3>{node.name}</h3>
        </div>
        <StatusBadge status={isHealthy ? (metrics.configuration_compliant ? "healthy" : "warning") : "critical"}>
          {!isHealthy ? "Unavailable" : metrics.configuration_compliant ? "Healthy" : "Drift detected"}
        </StatusBadge>
      </div>
      {isHealthy ? (
        <>
          <div className="metrics">
            <Metric label="CPU" value={metrics.cpu_percent} />
            <Metric label="Memory" value={metrics.memory_percent} />
            <Metric label="Disk" value={metrics.disk_percent} />
          </div>
          <p className="node-footnote">
            Puppet compliance {metrics.configuration_compliant ? "verified" : "needs attention"}
            {metrics.sampled_at ? ` · sampled ${formatTimestamp(metrics.sampled_at)}` : ""}
          </p>
        </>
      ) : (
        <p className="node-error">{node.error || "Metrics are currently unavailable."}</p>
      )}
    </article>
  );
}

function EventRow({ event }) {
  const result = event.result === "succeeded" ? "healthy" : "critical";
  return (
    <tr>
      <td>{event.node || "—"}</td>
      <td>{(event.operation || "unknown").replaceAll("_", " ")}</td>
      <td><StatusBadge status={result}>{event.result || "unknown"}</StatusBadge></td>
      <td>{event.trigger || "operator"}</td>
      <td>{formatTimestamp(event.completedAt || event.createdAt)}</td>
    </tr>
  );
}

export default function App() {
  const [nodes, setNodes] = useState([]);
  const [events, setEvents] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [selectedNode, setSelectedNode] = useState("");
  const [selectedOperation, setSelectedOperation] = useState(OPERATIONS[0].id);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setIsRefreshing(true);
    try {
      const [nodeResponse, eventResponse] = await Promise.all([
        getJson("/api/nodes"),
        getJson("/api/automation"),
      ]);
      const nextNodes = nodeResponse.nodes || [];
      setNodes(nextNodes);
      setEvents(eventResponse.events || []);
      setSelectedNode((current) =>
        nextNodes.some((node) => node.status === "ok" && node.name === current)
          ? current
          : nextNodes.find((node) => node.status === "ok")?.name || "",
      );
      setLoadError("");
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error.message);
    } finally {
      if (showLoading) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const interval = window.setInterval(() => refresh(false), POLL_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const summary = useMemo(() => {
    const online = nodes.filter((node) => node.status === "ok").length;
    const compliant = nodes.filter(
      (node) => node.status === "ok" && node.metrics?.configuration_compliant,
    ).length;
    const scores = nodes
      .filter((node) => node.status === "ok" && node.metrics)
      .map(({ metrics }) => {
        const headroom = Math.max(
          0,
          100 -
            (0.5 * metrics.cpu_percent +
              0.3 * metrics.memory_percent +
              0.2 * metrics.disk_percent),
        );
        const idleReduction = Math.max(0, 100 - metrics.cpu_percent);
        const configuration = metrics.configuration_compliant ? 100 : 0;
        const serviceOptimization = metrics.node ? 100 : 0;
        return (
          0.4 * headroom +
          0.3 * idleReduction +
          0.2 * configuration +
          0.1 * serviceOptimization
        );
      });
    const greenScore = scores.length
      ? scores.reduce((total, score) => total + score, 0) / scores.length
      : null;
    return { online, compliant, greenScore };
  }, [nodes]);

  async function submitRemediation(event) {
    event.preventDefault();
    if (!selectedNode || isSubmitting) return;
    const operation = OPERATIONS.find((item) => item.id === selectedOperation);
    const confirmed = window.confirm(
      `${operation?.label || "Run remediation"} on ${selectedNode}? The result will be recorded in the audit history.`,
    );
    if (!confirmed) return;

    setActionError("");
    setActionMessage("");
    setIsSubmitting(true);
    try {
      const result = await getJson("/api/remediation", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: selectedOperation,
          node: selectedNode,
          trigger: "operator",
        }),
      });
      setActionMessage(`${operation.label} ${result.status} on ${selectedNode}.`);
      await refresh(false);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="GreenLabOps home">
          <span className="brand-mark" aria-hidden="true">G</span>
          <span>Green<span className="brand-light">LabOps</span></span>
        </a>
        <div className="topbar-right">
          <span className="live-indicator"><span />LIVE LAB</span>
          <a className="monitoring-link" href="http://localhost:8080/nagios" target="_blank" rel="noreferrer">
            Nagios Core <span aria-hidden="true">↗</span>
          </a>
        </div>
      </header>

      <section className="page-heading">
        <div>
          <p className="eyebrow">INFRASTRUCTURE CONTROL PLANE</p>
          <h1>Operations overview</h1>
          <p className="page-description">Live health, resource efficiency, and safe recovery for your lab.</p>
        </div>
        <button className="refresh-button" type="button" onClick={() => refresh()} disabled={isRefreshing}>
          <span aria-hidden="true" className={isRefreshing ? "refresh-icon spinning" : "refresh-icon"}>↻</span>
          {isRefreshing ? "Refreshing…" : "Refresh"}
        </button>
      </section>

      {loadError && (
        <div className="alert alert-error" role="alert">
          <strong>Dashboard data unavailable</strong>
          <span>{loadError}</span>
          <button type="button" onClick={() => refresh()}>Retry</button>
        </div>
      )}

      <section className="summary-grid" aria-label="Infrastructure summary">
        <article className="summary-card">
          <div className="summary-icon icon-nodes" aria-hidden="true">▦</div>
          <div><p>Nodes online</p><strong>{summary.online}<small> / {nodes.length}</small></strong></div>
          <StatusBadge status={nodes.length > 0 && summary.online === nodes.length ? "healthy" : "warning"}>
            {nodes.length > 0 && summary.online === nodes.length ? "All online" : "Attention"}
          </StatusBadge>
        </article>
        <article className="summary-card">
          <div className="summary-icon icon-compliance" aria-hidden="true">✓</div>
          <div><p>Puppet compliant</p><strong>{summary.compliant}<small> / {summary.online}</small></strong></div>
          <span className="summary-caption">desired state</span>
        </article>
        <article className="summary-card score-card">
          <div className="summary-icon icon-score" aria-hidden="true">↗</div>
          <div><p>Average GreenOps score</p><strong>{summary.greenScore === null ? "—" : summary.greenScore.toFixed(1)}<small>{summary.greenScore === null ? "" : " / 100"}</small></strong></div>
          <span className="summary-caption">efficiency index</span>
        </article>
      </section>

      <div className="content-grid">
        <section className="panel nodes-panel">
          <div className="section-heading">
            <div><p className="eyebrow">INFRASTRUCTURE</p><h2>Lab nodes</h2></div>
            <span className="section-count">{nodes.length} provisioned</span>
          </div>
          {nodes.length ? (
            <div className="node-list">{nodes.map((node) => <NodeCard key={node.name} node={node} />)}</div>
          ) : (
            <div className="empty-state"><span aria-hidden="true">▦</span><p>No node data yet. Check that the lab has been provisioned.</p></div>
          )}
          <p className="panel-note">The GreenOps score applies the documented resource, idle, compliance, and service formula to live node measurements. It is an efficiency index, not a carbon estimate.</p>
        </section>

        <section className="panel action-panel">
          <div className="section-heading">
            <div><p className="eyebrow">CONTROLLED AUTOMATION</p><h2>Run a recovery action</h2></div>
            <span className="lock-mark" aria-label="Allowlisted actions only">⌑</span>
          </div>
          <p className="action-intro">Choose a node and a predefined operation. Every request is validated and recorded.</p>
          <form onSubmit={submitRemediation}>
            <label htmlFor="node-select">Target node</label>
            <select id="node-select" value={selectedNode} onChange={(event) => setSelectedNode(event.target.value)} required>
              {nodes.map((node) => (
                <option key={node.name} value={node.name}>
                  {node.name}
                </option>
                ))}
            </select>
            <label htmlFor="operation-select">Approved operation</label>
            <select id="operation-select" value={selectedOperation} onChange={(event) => setSelectedOperation(event.target.value)}>
              {OPERATIONS.map((operation) => <option key={operation.id} value={operation.id}>{operation.label}</option>)}
            </select>
            <p className="operation-description">{OPERATIONS.find((item) => item.id === selectedOperation)?.description}</p>
            <button className="primary-button" type="submit" disabled={!selectedNode || isSubmitting}>
              {isSubmitting ? "Running action…" : "Review and run action"}
              {!isSubmitting && <span aria-hidden="true">→</span>}
            </button>
          </form>
          {actionError && <p className="form-feedback feedback-error" role="alert">{actionError}</p>}
          {actionMessage && <p className="form-feedback feedback-success" role="status">{actionMessage}</p>}
          <div className="safety-note"><span aria-hidden="true">◇</span><span>No arbitrary commands. Actions run through the restricted Ansible controller.</span></div>
        </section>
      </div>

      <section className="panel audit-panel">
        <div className="section-heading">
          <div><p className="eyebrow">MONGODB AUTOMATION EVENTS</p><h2>Recent activity</h2></div>
          <a href="/api/automation" target="_blank" rel="noreferrer" className="text-link">View API response ↗</a>
        </div>
        {events.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Node</th><th>Operation</th><th>Result</th><th>Source</th><th>Completed</th></tr></thead>
              <tbody>{events.slice(0, 10).map((event, index) => <EventRow key={event._id || `${event.node}-${event.createdAt}-${index}`} event={event} />)}</tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state compact"><span aria-hidden="true">◷</span><p>No automation events have been recorded yet.</p></div>
        )}
      </section>

      <footer className="footer">
        <span>GreenLabOps · Local lab simulation</span>
        <span>{lastUpdated ? `Last updated ${lastUpdated.toLocaleTimeString()}` : "Waiting for live data"} · Auto-refresh every 15 seconds</span>
      </footer>
    </main>
  );
}
