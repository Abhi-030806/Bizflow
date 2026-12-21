import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Navigate,
  Routes,
  Route,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  TrendingUp,
  LayoutDashboard,
  Receipt,
  Package,
  Users,
  ShoppingBag,
  BookOpen,
  LogOut,
  PanelLeft,
  Menu,
  Settings,
  X,
  UserCog,
  type LucideIcon,
} from "lucide-react";
const OwnerHome = lazy(() =>
  import("./Home").then((m) => ({ default: m.OwnerHome })),
);
const ManagerHome = lazy(() =>
  import("./Home").then((m) => ({ default: m.ManagerHome })),
);
const TeamStaff = lazy(() => import("./TeamStaff"));
const Inventory = lazy(() => import("./Inventory"));
const Billing = lazy(() => import("./Billing"));
const Customers = lazy(() => import("./Customers"));
const Invoices = lazy(() => import("./Invoices"));
const Purchases = lazy(() => import("./Purchases"));
const Books = lazy(() => import("./Books"));
const CashClose = lazy(() => import("./CashClose"));
const ShopSettings = lazy(() => import("./ShopSettings"));

function PageLoadingFallback() {
  return (
    <section className="empty-box" role="status" aria-live="polite">
      Loading…
    </section>
  );
}
import { CreateShopScreen, LoginScreen, RegisterScreen } from "./AuthScreens";
import {
  errorMessage,
  loadSession,
  logout,
  type AuthUser,
  type Role,
} from "./api";

type NavEntry = readonly [path: string, label: string, icon: LucideIcon];

const ownerLinks: NavEntry[] = [
  ["", "Home", LayoutDashboard],
  ["sales", "Billing", Receipt],
  ["invoices", "Invoices", Receipt],
  ["inventory", "Inventory", Package],
  ["purchases", "Purchases", ShoppingBag],
  ["customers", "Customers", Users],
  ["books", "Books", BookOpen],
  ["team", "Team", UserCog],
];

const managerLinks: NavEntry[] = ownerLinks.filter(([path]) => path !== "books");

const employeeLinks: NavEntry[] = [
  ["billing", "Billing", Receipt],
  ["invoices", "My Bills Today", Receipt],
  ["inventory", "Stock Check", Package],
];

function navForRole(role: Role): NavEntry[] {
  if (role === "OWNER") return ownerLinks;
  if (role === "MANAGER") return managerLinks;
  return employeeLinks;
}

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "BF";
}

function pageTitleForPath(pathname: string, role: Role): string {
  if (pathname === "/billing" || pathname === "/sales") return "Billing";
  if (pathname === "/invoices")
    return role === "EMPLOYEE" ? "My Bills Today" : "Invoices";
  if (pathname === "/inventory")
    return role === "EMPLOYEE" ? "Stock Check" : "Inventory";
  if (pathname === "/purchases" || pathname === "/suppliers")
    return "Purchases";
  if (pathname === "/customers") return "Customers";
  if (pathname === "/books") return "Books";
  if (pathname === "/cash-close") return "Day Close";
  if (pathname === "/team") return "Team";
  if (pathname === "/settings") return "Settings";
  return role === "MANAGER" ? "Operations" : "Home";
}

function Sidebar({
  role,
  onLogout,
  close,
}: {
  role: Role;
  onLogout: () => Promise<void>;
  close?: () => void;
}) {
  const [mini, toggle] = useState(false);
  const items = navForRole(role);
  return (
    <aside className={mini ? "mini" : ""}>
      <div className="brand">
        <TrendingUp />
        <strong>BizFlow</strong>
        <button
          type="button"
          aria-label={
            close ? "Close menu" : mini ? "Expand sidebar" : "Collapse sidebar"
          }
          onClick={close ?? (() => toggle(!mini))}
        >
          {close ? <X /> : <PanelLeft />}
        </button>
      </div>
      <nav aria-label="Main navigation">
        {items.map(([path, label, Icon]) => (
          <NavLink
            key={path}
            end={path === ""}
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
      <button
        type="button"
        className="logout-btn"
        title="Logout"
        aria-label="Logout"
        onClick={() => {
          close?.();
          void onLogout();
        }}
      >
        <LogOut />
        <span>Logout</span>
      </button>
    </aside>
  );
}

function PlaceholderPage({
  title,
  message,
  backLabel = "Back to dashboard",
}: {
  title: string;
  message: string;
  backLabel?: string;
}) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="mt-2">{message}</p>
      <Link className="inline-block mt-4 underline" to="/">
        ← {backLabel}
      </Link>
    </section>
  );
}

export default function App() {
  const drawer = useRef<HTMLDialogElement>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [selectedShopId, setSelectedShopId] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const refreshUser = useCallback(async () => {
    setSessionError("");
    const current = await loadSession();
    setUser(current);
    if (current?.businesses.length) {
      setSelectedShopId((prev) =>
        current.businesses.some((b) => b.id === prev)
          ? prev
          : current.businesses[0].id,
      );
    }
    setChecking(false);
  }, []);

  useEffect(() => {
    let active = true;
    loadSession()
      .then((current) => {
        if (!active) return;
        setUser(current);
        if (current?.businesses.length) {
          setSelectedShopId(current.businesses[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setSessionError(errorMessage(err, "Unable to reach the server."));
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAuthenticated = useCallback(async () => {
    await refreshUser();
    navigate("/", { replace: true });
  }, [navigate, refreshUser]);

  const handleLogout = useCallback(async () => {
    try {
      await logout();
    } catch {
      // Clear local session state even if cookie was already revoked.
    }
    queryClient.clear();
    setUser(null);
    setSelectedShopId("");
    navigate("/login", { replace: true });
  }, [navigate, queryClient]);

  if (checking) {
    return (
      <div className="auth-shell">
        <section className="auth-card" role="status">
          <p>Checking your session…</p>
        </section>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="auth-shell">
        <section className="auth-card" role="alert">
          <h1>Could not load BizFlow</h1>
          <p className="alert alert-error mt-3">{sessionError}</p>
          <button
            type="button"
            className="btn btn-primary mt-4"
            onClick={() => {
              setChecking(true);
              void refreshUser().catch((err) => {
                setSessionError(errorMessage(err));
                setChecking(false);
              });
            }}
          >
            Retry
          </button>
        </section>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route
          path="/register"
          element={<RegisterScreen onAuthenticated={handleAuthenticated} />}
        />
        <Route
          path="*"
          element={<LoginScreen onAuthenticated={handleAuthenticated} />}
        />
      </Routes>
    );
  }

  if (!user.businesses.length) {
    return (
      <CreateShopScreen
        userName={user.name}
        onCreated={handleAuthenticated}
        onLogout={handleLogout}
      />
    );
  }

  const activeShop =
    user.businesses.find((b) => b.id === selectedShopId) ?? user.businesses[0];
  const role = activeShop.role;
  const isEmployee = role === "EMPLOYEE";
  const managementLinks = navForRole(role).filter(
    ([path]) =>
      path !== "" &&
      path !== "team" &&
      path !== "inventory" &&
      path !== "sales" &&
      path !== "customers" &&
      path !== "expenses" &&
      path !== "invoices" &&
      path !== "purchases" &&
      path !== "suppliers" &&
      path !== "books",
  );

  return (
    <div className="shell">
      <Sidebar role={role} onLogout={handleLogout} />
      <dialog
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <Sidebar
          role={role}
          onLogout={handleLogout}
          close={() => drawer.current?.close()}
        />
      </dialog>
      <main>
        <header className="row">
          <button
            type="button"
            className="mobile"
            aria-label="Open menu"
            onClick={() => drawer.current?.showModal()}
          >
            <Menu />
          </button>
          <h1>
            <small>
              {isEmployee ? "Staff workspace · " : ""}
              {activeShop.name}
            </small>
            {pageTitleForPath(location.pathname, role)}
          </h1>
          <div className="header-actions">
            {user.businesses.length > 1 && (
              <select
                aria-label="Active shop"
                value={activeShop.id}
                onChange={(e) => setSelectedShopId(e.target.value)}
              >
                {user.businesses.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.name} ({shop.role})
                  </option>
                ))}
              </select>
            )}
            {role === "OWNER" && (
              <Link
                to="/settings"
                className="header-icon-link"
                aria-label="Shop & Receipt Settings"
                title="Shop & Receipt Settings"
              >
                <Settings size={16} aria-hidden />
              </Link>
            )}
            <span className="avatar" title={`${user.name} (${role})`}>
              {initials(user.name)}
            </span>
          </div>
        </header>

        <Suspense fallback={<PageLoadingFallback />}>
        {isEmployee ? (
          <Routes>
            <Route path="/" element={<Navigate to="/billing" replace />} />
            <Route path="/home" element={<Navigate to="/billing" replace />} />
            <Route path="/cash-close" element={<Navigate to="/billing" replace />} />
            <Route
              path="/billing"
              element={
                <Billing
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                  userId={user.id}
                />
              }
            />
            <Route
              path="/invoices"
              element={
                <Invoices
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/inventory"
              element={
                <Inventory
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/expenses"
              element={<Navigate to="/invoices?addExpense=1" replace />}
            />
            <Route
              path="/customers"
              element={
                <Customers
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Page unavailable"
                  message="This page is not available for staff accounts."
                  backLabel="Back to Billing"
                />
              }
            />
          </Routes>
        ) : (
          <Routes>
            <Route
              path="/"
              element={
                role === "OWNER" ? (
                  <OwnerHome
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                ) : (
                  <ManagerHome
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                )
              }
            />
            <Route
              path="/sales"
              element={
                <Billing
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                  userId={user.id}
                />
              }
            />
            <Route
              path="/customers"
              element={
                <Customers
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/expenses"
              element={<Navigate to="/?addExpense=1" replace />}
            />
            <Route
              path="/cash-close"
              element={
                <CashClose businessId={activeShop.id} role={role} />
              }
            />
            <Route
              path="/team"
              element={
                <TeamStaff
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  currentRole={role}
                />
              }
            />
            <Route
              path="/invoices"
              element={
                <Invoices
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/inventory"
              element={
                <Inventory
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  role={role}
                />
              }
            />
            <Route
              path="/purchases"
              element={
                <Purchases
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  initialTab="BILLS"
                />
              }
            />
            <Route
              path="/suppliers"
              element={
                <Purchases
                  businessId={activeShop.id}
                  businessName={activeShop.name}
                  initialTab="SUPPLIERS"
                />
              }
            />
            {role === "OWNER" && (
              <Route
                path="/books"
                element={
                  <Books
                    businessId={activeShop.id}
                    businessName={activeShop.name}
                  />
                }
              />
            )}
            {role === "OWNER" && (
              <Route
                path="/settings"
                element={<ShopSettings businessId={activeShop.id} />}
              />
            )}
            {managementLinks.map(([path, label]) => (
              <Route
                key={path}
                path={path}
                element={
                  <PlaceholderPage
                    title={label}
                    message={
                      path === "settings"
                        ? `Shop settings for ${activeShop.name} are planned for a future phase.`
                        : "Planned for a future phase."
                    }
                  />
                }
              />
            ))}
            <Route
              path="*"
              element={
                <PlaceholderPage
                  title="Page unavailable"
                  message="You do not have access to this page or it does not exist."
                />
              }
            />
          </Routes>
        )}
        </Suspense>

        <footer>
          {isEmployee
            ? `${activeShop.name} · Staff workspace`
            : `${activeShop.name} · Live data · INR`}
        </footer>
      </main>
    </div>
  );
}
