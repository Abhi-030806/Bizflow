export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export const reports = {
  Weekly: [
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    [8500, 12700, 14300, 11000, 15700, 9400, 13800],
    [1800, 2700, 3200, 2300, 3300, 1950, 3000],
  ],
  Monthly: [
    ["Week 1", "Week 2", "Week 3", "Week 4", "Week 5"],
    [74200, 85400, 81600, 92400, 24900],
    [15000, 18250, 15400, 22000, 4600],
  ],
  Yearly: [
    [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ],
    [245, 284, 302, 276, 310, 352, 298, 337, 360, 392, 352, 358.5].map(
      (n) => n * 1000,
    ),
    [48, 52, 62, 57, 64, 78, 65, 70, 79, 84, 71, 75].map((n) => n * 1000),
  ],
} as const;
export type Period = keyof typeof reports;
export function series(period: Period) {
  const [labels, sales, profit] = reports[period];
  return labels.map((day, i) => ({ day, Sales: sales[i], Profit: profit[i] }));
}
const products: [string, string, number, number, string][] = [
  ["Amul Milk", "Dairy", 10, 56, "Paid"],
  ["Maggi Noodles", "Snacks", 20, 15, "Paid"],
  ["Fortune Oil", "Grocery", 5, 145, "Credit"],
  ["Tata Salt", "Grocery", 10, 28, "Pending"],
  ["Parle-G", "Snacks", 12, 10, "Paid"],
  ["India Gate Rice", "Grocery", 3, 420, "Credit"],
  ["Britannia Cake", "Snacks", 4, 30, "Pending"],
  ["Amul Butter", "Dairy", 2, 60, "Paid"],
  ["Toor Dal", "Grocery", 6, 130, "Paid"],
];
export const records = products.map(
  ([Product, Category, Qty, Price, Status], i) => ({
    Invoice: "BF-" + (1089 - i),
    Product,
    Category,
    Qty,
    Price,
    Total: Price * Qty,
    Status,
    Date: "2026-12-" + (15 - Math.floor(i / 2)),
  }),
);
export type Column = keyof (typeof records)[number];
export function selectRows(
  rows: typeof records,
  query: string,
  status: string,
  key: Column,
  direction: number,
) {
  return rows
    .filter(
      (r) =>
        (status === "All" || r.Status === status) &&
        Object.values(r)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) => direction * (a[key] === b[key] ? 0 : a[key] > b[key] ? 1 : -1),
    );
}
