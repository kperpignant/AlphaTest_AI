export function ResultSummary({
  summary,
}: {
  summary: {
    total: number;
    passed: number;
    failed: number;
    passedPercent: number;
    failedPercent: number;
  };
}) {
  return (
    <div className="stack" style={{ gap: "0.35rem", minWidth: 200, flex: "1 1 200px" }}>
      <div className="meter" aria-hidden>
        <span
          style={{
            width: `${summary.passedPercent}%`,
            background: "var(--ok)",
          }}
        />
        <span
          style={{
            width: `${summary.failedPercent}%`,
            background: "var(--danger)",
          }}
        />
      </div>
      <div className="row">
        <span className="badge ok">{summary.passedPercent}% passed</span>
        <span className="badge fail">{summary.failedPercent}% failed</span>
        <span className="muted small">
          {summary.passed}/{summary.total} passed · {summary.failed}/{summary.total} failed
        </span>
      </div>
    </div>
  );
}
