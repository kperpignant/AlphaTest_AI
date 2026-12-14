import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { formatWhen } from "../lib/types";

export function AdminPanel({
  onOpenProject,
}: {
  onOpenProject?: (projectId: Id<"projects">) => void;
}) {
  const projects = useQuery(api.projects.listAllForAdmin, {});
  const setAiToolsHidden = useMutation(api.projects.setAiToolsHidden);
  const setArchived = useMutation(api.projects.setArchived);
  const removeProject = useMutation(api.projects.remove);

  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [filter, setFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return (projects ?? [])
      .filter((p) => (showArchived ? true : !p.archivedAt))
      .filter((p) =>
        term
          ? p.name.toLowerCase().includes(term) ||
            p.key.toLowerCase().includes(term)
          : true,
      );
  }, [projects, showArchived, filter]);

  async function run(
    id: Id<"projects">,
    fn: () => Promise<unknown>,
  ) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = (projects ?? []).filter((p) => !p.archivedAt).length;
  const archivedCount = (projects ?? []).filter((p) => p.archivedAt).length;

  return (
    <div className="panel stack admin-panel">
      <div className="row spread">
        <div>
          <h2 style={{ margin: 0 }}>Admin — all projects</h2>
          <p className="muted small" style={{ margin: "0.25rem 0 0" }}>
            Super-admin tools. Manage every project, toggle AI features, archive
            or delete.
          </p>
        </div>
        <span className="badge accent">super admin</span>
      </div>

      <div className="row spread">
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by name or key"
          style={{ maxWidth: 280 }}
        />
        <label className="row" style={{ gap: "0.5rem", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          <span className="small">
            Show archived ({archivedCount})
          </span>
        </label>
      </div>

      {error ? <div className="error">{error}</div> : null}

      {projects === undefined ? (
        <p className="muted">Loading projects…</p>
      ) : visible.length === 0 ? (
        <div className="empty">
          {activeCount === 0
            ? "No projects yet."
            : "No projects match this filter."}
        </div>
      ) : (
        <ul className="list">
          {visible.map((p) => {
            const busy = busyId === p._id;
            return (
              <li key={p._id}>
                <div className="admin-project list-item" style={{ cursor: "default" }}>
                  <div className="stack" style={{ gap: "0.35rem", flex: 1 }}>
                    <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
                      <strong>{p.name}</strong>
                      <span className="mono badge">{p.key}</span>
                      {p.archivedAt ? (
                        <span className="badge warn">archived</span>
                      ) : null}
                      {p.aiToolsHidden ? (
                        <span className="badge">AI hidden</span>
                      ) : null}
                    </div>
                    <div className="muted small">
                      {p.counts.suites} suites · {p.counts.cases} cases ·{" "}
                      {p.counts.runs} runs · {p.counts.members} members (
                      {p.counts.admins} admin)
                    </div>
                    <div className="muted small">
                      Created {formatWhen(p.createdAt)}
                      {p.creatorName ? ` by ${p.creatorName}` : ""}
                      {p.archivedAt
                        ? ` · archived ${formatWhen(p.archivedAt)}`
                        : ""}
                    </div>
                  </div>

                  <div
                    className="row"
                    style={{ gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}
                  >
                    <label
                      className="row small"
                      style={{ gap: "0.35rem", cursor: "pointer" }}
                    >
                      <input
                        type="checkbox"
                        checked={p.aiToolsHidden}
                        disabled={busy}
                        onChange={(e) =>
                          void run(p._id, () =>
                            setAiToolsHidden({
                              projectId: p._id,
                              hidden: e.target.checked,
                            }),
                          )
                        }
                      />
                      Hide AI
                    </label>
                    {onOpenProject ? (
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => onOpenProject(p._id)}
                      >
                        Open
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={busy}
                      onClick={() =>
                        void run(p._id, () =>
                          setArchived({
                            projectId: p._id,
                            archived: !p.archivedAt,
                          }),
                        )
                      }
                    >
                      {p.archivedAt ? "Restore" : "Archive"}
                    </button>
                    <button
                      type="button"
                      className="btn danger"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Delete project “${p.name}”? This permanently removes all suites, cases, attachments, and runs. This cannot be undone.`,
                          )
                        ) {
                          return;
                        }
                        void run(p._id, () =>
                          removeProject({ projectId: p._id }),
                        );
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
