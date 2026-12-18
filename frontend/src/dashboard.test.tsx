// @vitest-environment jsdom
import { expect, it } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Transactions from "./Transactions";
import { series, money, selectRows, records } from "./data";
it("matches weekly cards", () => {
  const rows = series("Weekly");
  expect(rows.reduce((a, b) => a + b.Sales, 0)).toBe(85400);
  expect(rows.reduce((a, b) => a + b.Profit, 0)).toBe(18250);
  expect(series("Monthly")).toHaveLength(5);
  expect(series("Yearly")).toHaveLength(12);
  expect(money(123456)).toBe("₹1,23,456");
});
it("sorts amounts numerically", () =>
  expect(selectRows(records, "", "All", "Total", 1)[0].Total).toBe(120));
it("paginates, retains status across searches and reports empty results", async () => {
  const client = new QueryClient();
  const view = (query: string) => (
    <QueryClientProvider client={client}>
      <Transactions query={query} />
    </QueryClientProvider>
  );
  const { rerender } = render(view(""));
  fireEvent.click(await screen.findByText("Next"));
  expect(screen.getByText("5–8 of 9")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Payment status"), {
    target: { value: "Credit" },
  });
  rerender(view("milk"));
  expect(screen.getByText(/No matching/)).toBeTruthy();
  rerender(view("bf-1087"));
  expect(screen.getByText("Fortune Oil")).toBeTruthy();
});
