import React, { useCallback, useEffect, useState } from "react";
import BrandHeader from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";
import { AccountsSummary } from "../types";

const OWNER_TOKEN_KEY = "qr_pos_owner_token";

export default function AccountsPage() {
  const [ownerToken, setOwnerToken] = useState<string>(() => sessionStorage.getItem(OWNER_TOKEN_KEY) || "");
  const [showLogin, setShowLogin] = useState<boolean>(() => !sessionStorage.getItem(OWNER_TOKEN_KEY));
  const [loginPin, setLoginPin] = useState("");
  const [loginError, setLoginError] = useState("");

  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<AccountsSummary | null>(null);

  const [entryType, setEntryType] = useState<"salary" | "expense">("expense");
  const [entryCategory, setEntryCategory] = useState("Raw Material / Ration");
  const [entryTitle, setEntryTitle] = useState("");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryDate, setEntryDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}) => ({ ...extra, "x-owner-token": ownerToken }),
    [ownerToken]
  );

  const lockOwner = useCallback((msg = "") => {
    setOwnerToken("");
    sessionStorage.removeItem(OWNER_TOKEN_KEY);
    setLoginError(msg);
    setShowLogin(true);
  }, []);

  const loadAccounts = useCallback(
    async (dateStr = selectedDate) => {
      if (!ownerToken) return;
      const res = await fetch(`/api/accounts?date=${encodeURIComponent(dateStr)}`, {
        headers: authHeaders()
      });
      if (res.status === 401) {
        lockOwner("Session locked. Enter Owner PIN.");
        return;
      }
      if (res.ok) {
        const data: AccountsSummary = await res.json();
        setSummary(data);
        if (!dateStr && data.todayStr) {
          setSelectedDate(data.todayStr);
          setEntryDate(data.todayStr);
        }
      }
    },
    [authHeaders, lockOwner, ownerToken, selectedDate]
  );

  useEffect(() => {
    if (!ownerToken) {
      setShowLogin(true);
      return;
    }
    fetch("/api/owner/verify", { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated) {
          setShowLogin(false);
          loadAccounts(selectedDate);
        } else {
          lockOwner();
        }
      })
      .catch(() => setShowLogin(true));
  }, [authHeaders, loadAccounts, lockOwner, ownerToken, selectedDate]);

  useEffect(() => {
    const refresh = () => {
      if (ownerToken) loadAccounts(selectedDate);
    };
    socket.on("newOrder", refresh);
    socket.on("tableUpdated", refresh);
    socket.on("tableSettled", refresh);
    socket.on("accountsUpdated", refresh);

    return () => {
      socket.off("newOrder", refresh);
      socket.off("tableUpdated", refresh);
      socket.off("tableSettled", refresh);
      socket.off("accountsUpdated", refresh);
    };
  }, [loadAccounts, ownerToken, selectedDate]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/owner/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: loginPin.trim() })
    });
    const data = await res.json();
    setLoginPin("");
    if (res.ok && data.token) {
      sessionStorage.setItem(OWNER_TOKEN_KEY, data.token);
      setOwnerToken(data.token);
      setShowLogin(false);
      setLoginError("");
    } else {
      setLoginError(data.error || "Invalid Owner PIN");
    }
  }

  async function handleAddEntry(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(entryAmount);
    if (!entryTitle.trim() || !amt || amt <= 0) return;

    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        type: entryType,
        category: entryType === "salary" ? "Staff Salary" : entryCategory,
        title: entryTitle.trim(),
        amount: amt,
        date: entryDate
      })
    });
    if (res.status === 401) return lockOwner();
    if (res.ok) {
      setEntryTitle("");
      setEntryAmount("");
      loadAccounts(selectedDate);
    } else {
      const err = await res.json();
      alert(err.error || "Failed to save entry");
    }
  }

  async function handleDeleteEntry(id: string) {
    if (!confirm("Delete this entry?")) return;
    const res = await fetch(`/api/expenses/${id}`, {
      method: "DELETE",
      headers: authHeaders()
    });
    if (res.status === 401) return lockOwner();
    if (res.ok) loadAccounts(selectedDate);
  }

  const dStats = summary?.dateStats;
  const oStats = summary?.overallStats;
  const isDateProfit = (dStats?.netProfit ?? 0) >= 0;
  const isOverallProfit = (oStats?.netProfit ?? 0) >= 0;

  return (
    <div className="app-shell">
      {showLogin && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", textTransform: "uppercase" }}>
              Badnaam • Sales &amp; Accounts
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>Owner Login Required</div>
            <form onSubmit={handleLogin}>
              <input
                className="pin-input"
                type="password"
                inputMode="numeric"
                maxLength={16}
                placeholder="••••"
                value={loginPin}
                onChange={(e) => setLoginPin(e.target.value)}
                required
              />
              <button className="btn" style={{ width: "100%", padding: 12, fontSize: 15 }} type="submit">
                Open Accounts &amp; P&amp;L
              </button>
            </form>
            <div className="pin-err">{loginError}</div>
          </div>
        </div>
      )}

      <BrandHeader
        rightSlot={
          <>
            <a className="btn btn-dark" href="/">Live Tables</a>
            <button className="btn btn-red" onClick={() => lockOwner()}>Lock</button>
          </>
        }
      />

      <main className="app-main">
        <div className="container">
          <div className="box-card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 800 }}>Daily Sales, Salary, Expense &amp; Profit/Loss</div>
              <div style={{ fontSize: 13, color: "#64748b" }}>
                Aaj ka total order/sale, staff salary, kharcha aur net profit/loss report
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label style={{ fontSize: 13, fontWeight: 700 }}>Date:</label>
              <input
                className="inp"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setEntryDate(e.target.value);
                }}
              />
            </div>
          </div>

          {/* Selected Date / Today Cards */}
          <div className="section-title">Report for {selectedDate} {selectedDate === summary?.todayStr ? "(Today)" : ""}</div>
          <div className="kpi-grid">
            <div className="kpi-card blue">
              <div className="kpi-lbl">Total Order / Sale ({selectedDate})</div>
              <div className="kpi-val">₹{dStats?.totalRevenue ?? 0}</div>
              <div className="kpi-sub">
                Settled Bills: ₹{dStats?.settledSales ?? 0} • Live Running: ₹{dStats?.runningSales ?? 0}
              </div>
            </div>

            <div className="kpi-card amber">
              <div className="kpi-lbl">Staff Salary ({selectedDate})</div>
              <div className="kpi-val">₹{dStats?.salaryTotal ?? 0}</div>
              <div className="kpi-sub">Paid / Logged staff salaries</div>
            </div>

            <div className="kpi-card rose">
              <div className="kpi-lbl">Other Expenses ({selectedDate})</div>
              <div className="kpi-val">₹{dStats?.expenseTotal ?? 0}</div>
              <div className="kpi-sub">Ration, Gas, Rent, Maintenance etc.</div>
            </div>

            <div className={`kpi-card ${isDateProfit ? "green" : "red"}`}>
              <div className="kpi-lbl">{isDateProfit ? "Net Profit" : "Net Loss"} ({selectedDate})</div>
              <div className="kpi-val">
                {isDateProfit ? `+₹${dStats?.netProfit ?? 0}` : `-₹${Math.abs(dStats?.netProfit ?? 0)}`}
              </div>
              <div className="kpi-sub">
                Sale ₹{dStats?.totalRevenue ?? 0} − Outflow ₹{dStats?.totalOutflow ?? 0}
              </div>
            </div>
          </div>

          {/* Overall Totals Strip */}
          <div className="box-card" style={{ marginTop: 12, background: "#0f172a", color: "#fff" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#fbbf24", textTransform: "uppercase", marginBottom: 8 }}>
              Overall Cumulative Summary (All Dates)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>Total Revenue</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>₹{oStats?.totalRevenue ?? 0}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>Total Salary</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#fcd34d" }}>₹{oStats?.salaryTotal ?? 0}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>Total Expenses</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#fca5a5" }}>₹{oStats?.expenseTotal ?? 0}</div>
              </div>
              <div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>Overall {isOverallProfit ? "Profit" : "Loss"}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: isOverallProfit ? "#4ade80" : "#f87171" }}>
                  {isOverallProfit ? `+₹${oStats?.netProfit ?? 0}` : `-₹${Math.abs(oStats?.netProfit ?? 0)}`}
                </div>
              </div>
            </div>
          </div>

          {/* Add Salary or Expense Form */}
          <div className="section-title">Add Salary or Expense Entry</div>
          <div className="box-card">
            <form className="form-row" style={{ marginBottom: 0 }} onSubmit={handleAddEntry}>
              <select
                className="inp"
                value={entryType}
                onChange={(e) => {
                  const val = e.target.value as "salary" | "expense";
                  setEntryType(val);
                  if (val === "salary") setEntryCategory("Staff Salary");
                  else setEntryCategory("Raw Material / Ration");
                }}
              >
                <option value="expense">Expense (Kharcha)</option>
                <option value="salary">Staff Salary</option>
              </select>

              {entryType === "expense" && (
                <select className="inp" value={entryCategory} onChange={(e) => setEntryCategory(e.target.value)}>
                  <option value="Raw Material / Ration">Raw Material / Ration</option>
                  <option value="Gas / Fuel">Gas / Fuel</option>
                  <option value="Rent / Electricity">Rent / Electricity</option>
                  <option value="Cleaning / Maintenance">Cleaning / Maintenance</option>
                  <option value="Other Expense">Other Expense</option>
                </select>
              )}

              <input
                className="inp"
                placeholder={entryType === "salary" ? "Staff Name (e.g. Ramesh Waiter)" : "Expense Detail (e.g. Chicken & Paneer)"}
                value={entryTitle}
                onChange={(e) => setEntryTitle(e.target.value)}
                required
                style={{ flex: 2, minWidth: 180 }}
              />

              <input
                className="inp"
                type="number"
                min={1}
                placeholder="Amount ₹"
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                required
                style={{ width: 120 }}
              />

              <input
                className="inp"
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
              />

              <button className="btn btn-green" type="submit">+ Add Entry</button>
            </form>
          </div>

          {/* Two-column lists: Settled Bills & Salary/Expense Entries */}
          <div className="accounts-two-col">
            <div className="box-card">
              <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 10 }}>
                Settled Bills ({selectedDate})
              </div>
              {!dStats?.bills || dStats.bills.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: 13.5 }}>Is date par abhi koi settled bill nahi hai.</div>
              ) : (
                dStats.bills.map((b) => (
                  <div key={b.billId} className="order-row">
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        Table #{b.tableNo} • {b.billId}
                      </div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {b.itemsSummary || `${b.ordersCount} order(s)`}
                      </div>
                    </div>
                    <div style={{ fontWeight: 800, color: "#0f766e", fontSize: 15 }}>₹{b.total}</div>
                  </div>
                ))
              )}
            </div>

            <div className="box-card">
              <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 10 }}>
                Salary &amp; Expense Entries ({selectedDate})
              </div>
              {!dStats?.expenses || dStats.expenses.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: 13.5 }}>Is date par koi salary ya expense entry nahi hai.</div>
              ) : (
                dStats.expenses.map((ex) => (
                  <div key={ex.id} className="order-row">
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {ex.title}{" "}
                        <span className={`status-pill ${ex.type === "salary" ? "preparing" : "rejected"}`}>
                          {ex.type === "salary" ? "Salary" : ex.category}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{ex.date} • {ex.id}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ fontWeight: 800, color: "#dc2626", fontSize: 15 }}>-₹{ex.amount}</span>
                      <button className="act b-del" onClick={() => handleDeleteEntry(ex.id)}>Delete</button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
