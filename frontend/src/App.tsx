import { lazy, Suspense, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Routes,
  Route,
  useNavigate,
  useLocation,
} from "react-router-dom";
import {
  TrendingUp,
  LayoutDashboard,
  Receipt,
  Package,
  Users,
  Truck,
  ShoppingBag,
  Wallet,
  ChartColumn,
  Sparkles,
  Settings,
  LogOut,
  PanelLeft,
  Menu,
  X,
  Search,
  Bell,
} from "lucide-react";
import { Stats, Overview } from "./Overview";
import Transactions from "./Transactions";
const Report = lazy(() => import("./Report"));
const links = [
  ["", "Dashboard", LayoutDashboard],
  ["sales", "Sales & Billing", Receipt],
  ["inventory", "Inventory", Package],
  ["customers", "Customers", Users],
  ["suppliers", "Suppliers", Truck],
  ["purchases", "Purchases", ShoppingBag],
  ["expenses", "Expenses", Wallet],
  ["analytics", "Analytics", ChartColumn],
  ["insights", "Smart Insights", Sparkles],
  ["settings", "Settings", Settings],
  ["logout", "Logout", LogOut],
] as const;
function Sidebar({ close }: { close?: () => void }) {
  const [mini, toggle] = useState(false);
  return (
    <aside className={mini ? "mini" : ""}>
      <div className="brand">
        <TrendingUp />
        <strong>BizFlow</strong>
        <button
          aria-label={
            close ? "Close menu" : mini ? "Expand sidebar" : "Collapse sidebar"
          }
          onClick={close ?? (() => toggle(!mini))}
        >
          {close ? <X /> : <PanelLeft />}
        </button>
      </div>
      <nav>
        {links.map(([path, label, Icon]) => (
          <NavLink
            key={path}
            title={label}
            aria-label={label}
            to={"/" + path}
            onClick={close}
          >
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <section className="promo">
        <Sparkles />
        <h2>Smart Business Insights</h2>
        <p>Spot trends in your shop.</p>
        <Link onClick={close} to="/insights">
          Explore Insights
        </Link>
      </section>
    </aside>
  );
}
export default function App() {
  const drawer = useRef<HTMLDialogElement>(null),
    [query, search] = useState(""),
    navigate = useNavigate(),
    location = useLocation();
  return (
    <div className="shell">
      <Sidebar />
      <dialog
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <Sidebar close={() => drawer.current?.close()} />
      </dialog>
      <main>
        <header className="row">
          <button
            className="mobile"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <h1>
            <small>Welcome back,</small>Anmol 👋
          </h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              document.getElementById("transactions")?.scrollIntoView();
            }}
          >
            <Search size={17} />
            <input
              type="search"
              aria-label="Search transactions"
              placeholder="Search transactions…"
              maxLength={100}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                if (location.pathname !== "/") navigate("/");
              }}
            />
          </form>
          <details>
            <summary aria-label="Notifications">
              <Bell size={20} />
            </summary>
            <section>
              12 products low on stock
              <br />
              <Link to="/inventory">View inventory ↗</Link>
            </section>
          </details>
          <span className="avatar">AG</span>
        </header>
        <Routes>
          <Route
            path="/"
            element={
              <div className="dashboard">
                <div className="stack">
                  <Stats />
                  <Suspense fallback={<section>Loading sales…</section>}>
                    <Report />
                  </Suspense>
                  <Transactions query={query} />
                </div>
                <Overview />
              </div>
            }
          />
          {links.slice(1).map(([path, label]) => (
            <Route
              key={path}
              path={path}
              element={
                <section>
                  <h2>{label}</h2>
                  <p>
                    {path === "logout"
                      ? "Demo mode. No account is signed in."
                      : "Planned for a future phase."}
                  </p>
                  <Link to="/">← Back to dashboard</Link>
                </section>
              }
            />
          ))}
          <Route
            path="*"
            element={<Link to="/">Page unavailable. Return to dashboard</Link>}
          />
        </Routes>
        <footer>Sample data · Weekly overview · INR</footer>
      </main>
    </div>
  );
}
