import React, { useState } from "react";
import { WEB_APP_URL } from "../../constants/api-params";
import { DealView, reportSteps } from "./deal-report-state";
import "./DealReportPanel.scss";

type DealReportPanelProps = {
  view: DealView | null;
  onCreateCompany: (name: string, country: string) => void;
  onStart: (quantity: number, destinationCountry: string) => void;
  onRecheck: (reportId: string) => void;
};

export function DealReportPanel({ view, onCreateCompany, onStart, onRecheck }: DealReportPanelProps): React.ReactElement {
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [quantity, setQuantity] = useState("100");
  const [destination, setDestination] = useState("");

  if (!view) {
    return (
      <section className="sd-deal-report">
        <p>Loading the deal report</p>
      </section>
    );
  }
  if (view.kind === "not-pro") {
    return (
      <section className="sd-deal-report">
        <h2>Deal Reports are part of Safe Deal Pro</h2>
        <a href={`${WEB_APP_URL}/pro/pricing`} target="_blank" rel="noreferrer">
          Upgrade
        </a>
      </section>
    );
  }
  if (view.kind === "no-company") {
    return (
      <form
        className="sd-deal-report"
        onSubmit={(event) => {
          event.preventDefault();
          onCreateCompany(name, country);
        }}
      >
        <label>
          Company name
          <input aria-label="Company name" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          Country
          <input aria-label="Country" value={country} onChange={(event) => setCountry(event.target.value)} />
        </label>
        <button type="submit">Save company</button>
      </form>
    );
  }
  if (view.kind === "ready") {
    return (
      <form
        className="sd-deal-report"
        onSubmit={(event) => {
          event.preventDefault();
          onStart(Number(quantity), destination);
        }}
      >
        <p>{`${view.quota.limit - view.quota.used} / ${view.quota.limit} reports left this month`}</p>
        <label>
          Quantity
          <input aria-label="Quantity" value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <label>
          Destination country
          <input aria-label="Destination country" value={destination} onChange={(event) => setDestination(event.target.value)} />
        </label>
        <button type="submit">Analyze this deal</button>
      </form>
    );
  }
  if (view.kind === "running") {
    return (
      <ol className="sd-deal-report">
        {reportSteps().map((step) => (
          <li key={step}>{step === view.step ? `${step} (current)` : step}</li>
        ))}
      </ol>
    );
  }
  if (view.kind === "done") {
    return (
      <section className="sd-deal-report">
        <h2>{view.report.verdict}</h2>
        <p>{`Confidence ${view.report.verdictConfidence ?? 0}`}</p>
        <p>{`Trust ${view.report.trustLevel ?? ""}`}</p>
        <p>{`Quality ${view.report.qualityLevel ?? ""}`}</p>
        <p>{view.report.summary}</p>
        <p>{`${view.quota.limit - view.quota.used} / ${view.quota.limit} reports left this month`}</p>
        <a href={`${WEB_APP_URL}/reports/${view.report.id}`} target="_blank" rel="noreferrer">
          Open full report
        </a>
        <button type="button" onClick={() => onRecheck(view.report.id)}>
          Re-check
        </button>
      </section>
    );
  }
  if (view.kind === "failed") {
    return (
      <section className="sd-deal-report">
        <p>{view.error}</p>
        <button type="button" onClick={() => onRecheck(view.reportId)}>
          Retry
        </button>
      </section>
    );
  }
  return (
    <section className="sd-deal-report">
      <p>{`${view.quota.used} / ${view.quota.limit} used, resets on ${view.quota.resetsOn}`}</p>
    </section>
  );
}
