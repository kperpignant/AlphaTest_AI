import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ResultSummary } from "./ResultSummary";
import {
  CASE_PRIORITIES,
  CASE_STATUSES,
  CASE_TYPES,
  formatLabel,
  formatWhen,
  type CasePriority,
  type CaseStatus,
  type CaseType,
} from "../lib/types";

export function SuiteView({
  projectId,
  suiteId,
  onBack,
  onOpenCase,
  onNewCase,
  onOpenRun,
}: {
  projectId: Id<"projects">;
  suiteId: Id<"suites">;
  onBack: () => void;
  onOpenCase: (testCaseId: Id<"testCases">) => void;
  onNewCase: () => void;
  onOpenRun: (testRunId: Id<"testRuns">) => void;
}) {
  const project = useQuery(api.projects.get, { projectId });
  const suite = useQuery(api.suites.get, { suiteId });
  const members = useQuery(api.projects.listMembers, { projectId });
  const report = useQuery(api.testRuns.suiteReport, { suiteId });
  const assign = useMutation(api.testRuns.assignGoldenPath);
  const updateSuite = useMutation(api.suites.update);
  const removeSuite = useMutation(api.suites.remove);
  const [type, setType] = useState<CaseType | "">("");
  const [priority, setPriority] = useState<CasePriority | "">("");
  const [status, setStatus] = useState<CaseStatus | "">("");
  const [selected, setSelected] = useState<Id<"users">[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [suiteName, setSuiteName] = useState("");
  const [suiteDescription, setSuiteDescription] = useState("");

  const assigneeKey = (suite?.assigneeIds ?? []).join(",");
  useEffect(() => {
    setSelected(assigneeKey ? (assigneeKey.split(",") as Id<"users">[]) : []);
  }, [suiteId, assigneeKey]);

  const filterArgs = useMemo(
    () => ({
      suiteId,
      ...(type ? { type } : {}),
      ...(priority ? { priority } : {}),
      ...(status ? { status } : {}),
    }),
    [suiteId, type, priority, status],
  );

  const cases = useQuery(api.testCases.listBySuite, filterArgs);

  function togglePerson(userId: Id<"users">) {
    setSelected((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  }

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await assign({ suiteId, userIds: selected });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign suite");
    } finally {
      setBusy(false);
    }
  }

  async function handleRename(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await updateSuite({
        suiteId,
        name: suiteName,
        description: suiteDescription,
      });
      setEditingMeta(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename suite");
    }
  }

  return (
    <div className="stack">
      <div className="crumbs">
        <button type="button" onClick={onBack}>
          {project?.name ?? "Project"}
        </button>
        <span className="muted">/</span>
        <span>{suite?.name ?? "Suite"}</span>
      </div>

      <div className="row spread">
        <div>
          <div className="row">
            <button type="button" className="btn secondary" onClick={onBack}>
              Back
            </button>
            <h1>{suite?.name ?? "Suite"}</h1>
          </div>
          <p className="muted" style={{ margin: "0.35rem 0 0" }}>
            {suite?.description || "Test cases in this suite"}
          </p>
          {suite ? (
            <p className="muted small" style={{ margin: "0.35rem 0 0" }}>
              Created {formatWhen(suite.createdAt)}
              {suite.creatorName ? ` by ${suite.creatorName}` : ""}
            </p>
          ) : null}
        </div>
        <div className="row">
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setSuiteName(suite?.name ?? "");
              setSuiteDescription(suite?.description ?? "");
              setEditingMeta(true);
            }}
          >
            Rename
          </button>
          <button
            type="button"
            className="btn danger"
            onClick={() => {
              if (
                !window.confirm(
                  `Delete suite “${suite?.name ?? ""}”? This permanently removes all cases, attachments, and suite runs. This cannot be undone.`,
                )
              ) {
                return;
              }
              void removeSuite({ suiteId })
                .then(onBack)
                .catch((err: Error) => setError(err.message));
            }}
          >
            Delete
          </button>
          <button type="button" className="btn" onClick={onNewCase}>
            New case
          </button>
        </div>
      </div>

      {error ? <div className="error">{error}</div> : null}

      {editingMeta ? (
        <form className="panel stack" onSubmit={handleRename}>
          <h2>Rename suite</h2>
          <label className="label">
            Name
            <input
              value={suiteName}
              onChange={(e) => setSuiteName(e.target.value)}
              required
            />
          </label>
          <label className="label">
            Description
            <textarea
              value={suiteDescription}
              onChange={(e) => setSuiteDescription(e.target.value)}
            />
          </label>
          <div className="row">
            <button type="submit" className="btn">
              Save
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setEditingMeta(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      <form className="panel stack" onSubmit={handleAssign}>
        <h2>Assign this suite</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Pick the people who should run this suite. Each person gets their own
          test run with every case; their results are collected below.
        </p>
        <div className="person-picker">
          {(members ?? []).map((member) => {
            const isSelected = selected.includes(member.userId);
            const name = member.user?.name ?? member.user?.email ?? "Member";
            const email = member.user?.name ? member.user.email : undefined;
            return (
              <button
                key={member.userId}
                type="button"
                className={`person-chip${isSelected ? " selected" : ""}`}
                aria-pressed={isSelected}
                onClick={() => togglePerson(member.userId)}
              >
                <span className="person-chip-title">
                  {isSelected ? "✓ " : ""}
                  {name}
                </span>
                {email ? (
                  <span className="person-chip-email muted small">{email}</span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div>
          <button type="submit" className="btn" disabled={busy}>
            {busy ? "Assigning…" : "Assign and collect results"}
          </button>
        </div>
      </form>

      <div className="panel stack">
        <h2>Collected results</h2>
        {report === undefined ? (
          <p className="muted">Loading…</p>
        ) : report === null || report.runs.length === 0 ? (
          <div className="empty">
            No one has been assigned this suite yet.
          </div>
        ) : (
          <>
            <ResultSummary summary={report.aggregate} />
            <ul className="list">
              {report.runs.map((run) => (
                <li key={run._id}>
                  <button
                    type="button"
                    className="list-item"
                    onClick={() => onOpenRun(run._id)}
                  >
                    <div>
                      <strong>{run.assignee?.name ?? run.assignee?.email ?? run.name}</strong>
                      <div className="muted small">
                        {formatLabel(run.status)} · {run.summary.passedPercent}% passed ·{" "}
                        {run.summary.failedPercent}% failed
                      </div>
                    </div>
                    <span className="badge">
                      {run.summary.passed}/{run.summary.total}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="panel row">
        <label className="label">
          Type
          <select
            value={type}
            onChange={(e) => setType(e.target.value as CaseType | "")}
          >
            <option value="">All</option>
            {CASE_TYPES.map((t) => (
              <option key={t} value={t}>
                {formatLabel(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Priority
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as CasePriority | "")}
          >
            <option value="">All</option>
            {CASE_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {formatLabel(p)}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Status
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as CaseStatus | "")}
          >
            <option value="">All</option>
            {CASE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {formatLabel(s)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="panel stack">
        <h2>Cases</h2>
        {cases === undefined ? (
          <p className="muted">Loading…</p>
        ) : cases.length === 0 ? (
          <div className="empty">No cases match these filters.</div>
        ) : (
          <ul className="list">
            {cases.map((c) => (
              <li key={c._id}>
                <button
                  type="button"
                  className="list-item"
                  onClick={() => onOpenCase(c._id)}
                >
                  <div>
                    <strong>{c.title}</strong>
                    <div className="muted small">
                      {formatLabel(c.type)} · {formatLabel(c.priority)}
                    </div>
                  </div>
                  <span
                    className={`badge ${
                      c.status === "passed"
                        ? "ok"
                        : c.status === "failed"
                          ? "fail"
                          : c.status === "blocked"
                            ? "warn"
                            : ""
                    }`}
                  >
                    {formatLabel(c.status)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
