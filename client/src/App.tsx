import React from "react";
import AccountsPage from "./pages/AccountsPage";
import AdminPage from "./pages/AdminPage";
import MenuPage from "./pages/MenuPage";
import OwnerDashboard from "./pages/OwnerDashboard";
import QrSheetPage from "./pages/QrSheetPage";
import WaiterOrderPage from "./pages/WaiterOrderPage";

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  const path = window.location.pathname.replace(/\/+$/, "").toLowerCase();
  const hasTable = params.has("table");

  if (view === "abhi-admin" || path === "/abhi-admin") return <AdminPage />;
  if (view === "qr" || path === "/qr") return <QrSheetPage />;
  if (view === "owner-order") return <WaiterOrderPage ownerMode />;
  if (view === "waiter" || path === "/waiter") return <WaiterOrderPage />;
  if (view === "accounts" || path === "/accounts") return <AccountsPage />;
  if (view === "menu" || hasTable) return <MenuPage />;
  return <OwnerDashboard />;
}
