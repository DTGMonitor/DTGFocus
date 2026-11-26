/**
 * Perigee Manage tab: the five states render, and credits cannot be confirmed without
 * typing the exact total (spec v9 section 5, MANAGE-BEHAVIOUR). Also checks the Set
 * trigger dialog starts with an empty trigger value, and the time control summary.
 * All values below are fixtures, not real figures.
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { Overview, CostSheet } from "@/components/Perigee/ManageTab";
import { SetTriggerDialog } from "@/components/Perigee/AnalysisTab";
import TimeControl from "@/components/Perigee/TimeControl";
import { tokens } from "@/components/Perigee/theme";

const t = tokens(false);
const base = { needs: [], history: [], tiles: {} };

describe("Manage overview states", () => {
  test("all good: up to date, nothing needs you", () => {
    render(<Overview t={t} manage={{ ...base, state: "good" }} onPlan={() => {}} />);
    expect(screen.getByTestId("manage-state-good")).toHaveTextContent("Up to date");
    expect(screen.getByText("Nothing needs you.")).toBeInTheDocument();
    expect(screen.queryByText("Needs you")).not.toBeInTheDocument();
  });

  test("decisions waiting: one row per decision", () => {
    const needs = [
      { id: "ref", title: "Choose a reference point", reason: "Values are relative until then", button: "Choose" },
      { id: "failed", title: "[n] failed pairs", reason: "Retry costs credits", button: "Retry" },
    ];
    render(<Overview t={t} manage={{ ...base, state: "decisions", needs }} onPlan={() => {}} />);
    expect(screen.getByTestId("manage-state-decisions")).toHaveTextContent("2 decisions waiting");
    expect(screen.getByText("Choose a reference point")).toBeInTheDocument();
    expect(screen.getByText("[n] failed pairs")).toBeInTheDocument();
  });

  test("in progress: shows progress and that the user can leave", () => {
    render(<Overview t={t} manage={{ ...base, state: "running", progress: 40 }} onPlan={() => {}} />);
    expect(screen.getByTestId("manage-state-running")).toHaveTextContent("You can leave this page");
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("Notify me when done")).toBeInTheDocument();
  });

  test("problem: red card says no credits were spent and offers a retry", () => {
    const onRetry = jest.fn();
    render(<Overview t={t} manage={{ ...base, state: "problem", problem: { title: "Collect failed", detail: "The data source did not answer." } }} onPlan={() => {}} onRetry={onRetry} />);
    expect(screen.getByTestId("manage-state-problem")).toHaveTextContent("No credits were spent");
    fireEvent.click(screen.getByText("Try again now"));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe("Confirming a cost", () => {
  const plan = { id: "p1", title: "Extend back", credits: 12, passes: 6, newPairs: 12, reusedPairs: 4, before: 100, after: 88, changesAllVelocities: true };

  test("confirm stays disabled until the exact total is typed", () => {
    const onConfirm = jest.fn();
    render(<CostSheet t={t} plan={plan} onCancel={() => {}} onConfirm={onConfirm} />);
    const confirm = screen.getByText("Confirm 12 credits");
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Typed total"), { target: { value: "11" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Typed total"), { target: { value: "12" } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith({ planId: "p1", typedTotal: 12 });
    expect(screen.getByText("Every velocity in this folder will change.")).toBeInTheDocument();
  });

  test("cancel sends nothing", () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    render(<CostSheet t={t} plan={plan} onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByText("Cancel"));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("Set trigger", () => {
  test("trigger value starts empty and Save is disabled", () => {
    render(<SetTriggerDialog t={t} item={{ id: "a", name: "Point [n]", series: [] }} onCancel={() => {}} onSave={() => {}} />);
    expect(screen.getByLabelText("Trigger value")).toHaveValue("");
    expect(screen.getByText("Save")).toBeDisabled();
  });
});

describe("Time control", () => {
  test("summarises days and passes in the selection", () => {
    const passes = ["2026-01-01", "2026-01-13", "2026-01-25"].map((date) => ({ date }));
    render(<TimeControl t={t} passes={passes} value={{ mode: "last", amount: 30, unit: "days", cursor: null }} onChange={() => {}} />);
    expect(screen.getByTestId("time-summary")).toHaveTextContent("30 d · 3 passes");
  });

  test("says so when there are no passes", () => {
    render(<TimeControl t={t} passes={[]} value={{ mode: "last", amount: 6, unit: "months", cursor: null }} onChange={() => {}} />);
    expect(screen.getByTestId("time-summary")).toHaveTextContent("No passes yet");
  });
});
