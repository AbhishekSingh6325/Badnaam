import React, { useCallback, useEffect, useState } from "react";
import BrandHeader from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";

const DEV_TOKEN_KEY = "qr_pos_dev_token";

export default function AdminPage() {
  const [devToken, setDevToken] = useState<string>(() => sessionStorage.getItem(DEV_TOKEN_KEY) || "");
  const [showLogin, setShowLogin] = useState<boolean>(() => !sessionStorage.getItem(DEV_TOKEN_KEY));
  const [pinInput, setPinInput] = useState("");
  const [loginError, setLoginError] = useState("");

  const [tableCount, setTableCount] = useState<number>(6);
  const [customTableCount, setCustomTableCount] = useState<string>("6");
  const [busyTable, setBusyTable] = useState(false);

  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [newAdminPin, setNewAdminPin] = useState("");
  const [busyPins, setBusyPins] = useState(false);

  const [resetMenuToo, setResetMenuToo] = useState(false);
  const [resetTablesToSix, setResetTablesToSix] = useState(false);
  const [busyReset, setBusyReset] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}) => ({ ...extra, "x-developer-token": devToken }),
    [devToken]
  );

  const lockAdmin = useCallback((msg = "") => {
    setDevToken("");
    sessionStorage.removeItem(DEV_TOKEN_KEY);
    setLoginError(msg);
    setShowLogin(true);
  }, []);

  const fetchInfo = useCallback(async () => {
    try {
      const res = await fetch("/api/table-count");
      if (res.ok) {
        const d = await res.json();
        const cnt = Number(d.tableCount) || 6;
        setTableCount(cnt);
        setCustomTableCount(String(cnt));
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!devToken) {
      setShowLogin(true);
      return;
    }
    fetch("/api/developer/verify", { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated) {
          setShowLogin(false);
          const cnt = Number(d.tableCount) || 6;
          setTableCount(cnt);
          setCustomTableCount(String(cnt));
        } else {
          lockAdmin();
        }
      })
      .catch(() => setShowLogin(true));
  }, [authHeaders, devToken, lockAdmin]);

  useEffect(() => {
    const onCount = (payload: { tableCount: number }) => {
      if (payload?.tableCount) {
        setTableCount(payload.tableCount);
        setCustomTableCount(String(payload.tableCount));
      }
    };
    socket.on("tableCountUpdated", onCount);
    return () => {
      socket.off("tableCountUpdated", onCount);
    };
  }, []);

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/developer/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: pinInput.trim() })
    });
    const data = await res.json();
    setPinInput("");
    if (res.ok && data.token) {
      sessionStorage.setItem(DEV_TOKEN_KEY, data.token);
      setDevToken(data.token);
      setShowLogin(false);
      setLoginError("");
      fetchInfo();
    } else {
      setLoginError(data.error || "Galat Admin Password / PIN!");
    }
  }

  async function handleChangePins(e: React.FormEvent) {
    e.preventDefault();
    if (!newOwnerPin.trim() && !newAdminPin.trim()) {
      setStatusBanner({ type: "err", text: "Kam se kam ek naya password/PIN (Owner ya Admin) dalein." });
      return;
    }
    setBusyPins(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/developer/pins", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          newOwnerPin: newOwnerPin.trim(),
          newAdminPin: newAdminPin.trim()
        })
      });
      if (res.status === 401) return lockAdmin("Session expired. Login again.");
      const data = await res.json();
      if (res.ok && data.success) {
        setNewOwnerPin("");
        setNewAdminPin("");
        if (data.adminChanged) {
          lockAdmin(data.message);
        } else {
          setStatusBanner({ type: "ok", text: data.message });
        }
      } else {
        setStatusBanner({ type: "err", text: data.error || "Password update failed" });
      }
    } finally {
      setBusyPins(false);
    }
  }

  async function handleAddTables(addBy: number) {
    if (busyTable) return;
    setBusyTable(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/developer/tables", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action: "add", addBy })
      });
      if (res.status === 401) return lockAdmin("Session expired. Login again.");
      const data = await res.json();
      if (res.ok && data.success) {
        setTableCount(data.tableCount);
        setCustomTableCount(String(data.tableCount));
        setStatusBanner({ type: "ok", text: data.message });
      } else {
        setStatusBanner({ type: "err", text: data.error || "Table update failed" });
      }
    } finally {
      setBusyTable(false);
    }
  }

  async function handleSetExactTables(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(customTableCount);
    if (!num || num < 1 || num > 100 || busyTable) return;
    setBusyTable(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/developer/tables", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action: "set", totalTables: num })
      });
      if (res.status === 401) return lockAdmin("Session expired. Login again.");
      const data = await res.json();
      if (res.ok && data.success) {
        setTableCount(data.tableCount);
        setCustomTableCount(String(data.tableCount));
        setStatusBanner({ type: "ok", text: data.message });
      } else {
        setStatusBanner({ type: "err", text: data.error || "Table update failed" });
      }
    } finally {
      setBusyTable(false);
    }
  }

  async function handleFactoryReset() {
    if (busyReset) return;
    if (!confirm("Kya aap sure hain? Saare tables, bills, aaj ki sales, salary, expenses aur profit/loss sab 0 ho jayenge!")) {
      return;
    }
    setBusyReset(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/developer/reset", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          resetMenu: resetMenuToo,
          resetTables: resetTablesToSix
        })
      });
      if (res.status === 401) return lockAdmin("Session expired. Login again.");
      const data = await res.json();
      if (res.ok && data.success) {
        setTableCount(data.tableCount);
        setCustomTableCount(String(data.tableCount));
        setStatusBanner({ type: "ok", text: data.message });
      } else {
        setStatusBanner({ type: "err", text: data.error || "Reset failed" });
      }
    } finally {
      setBusyReset(false);
    }
  }

  return (
    <div className="app-shell">
      {showLogin && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#dc2626", textTransform: "uppercase", letterSpacing: 0.6 }}>
              Abhi-Admin • Developer Control Panel
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>Admin Login</div>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>
              Enter Admin Password / PIN (default 9999)
            </div>
            <form onSubmit={handleAdminLogin}>
              <input
                className="pin-input"
                type="password"
                maxLength={16}
                placeholder="••••"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                required
              />
              <button className="btn" style={{ width: "100%", padding: 12, fontSize: 15 }} type="submit">
                Unlock Abhi-Admin
              </button>
            </form>
            <div className="pin-err">{loginError}</div>
          </div>
        </div>
      )}

      <BrandHeader
        rightSlot={
          <>
            <span className="table-badge">Abhi-Admin</span>
            <a className="btn btn-dark" href="/" target="_blank" rel="noreferrer">Owner View</a>
            <a className="btn btn-teal" href="/?view=qr" target="_blank" rel="noreferrer">QR Sheet</a>
            <button className="btn btn-red" onClick={() => lockAdmin()}>Lock</button>
          </>
        }
      />

      <main className="app-main">
        <div className="container-narrow">
          <div className="box-card" style={{ borderLeft: "5px solid #2563eb" }}>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Abhi-Admin Remote Control Panel</div>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 3 }}>
              Direct Link (kahin se bhi open karein):{" "}
              <strong style={{ color: "#1d4ed8" }}>{window.location.origin}/abhi-admin</strong>{" "}
              ya <strong style={{ color: "#1d4ed8" }}>{window.location.origin}/?view=abhi-admin</strong>
            </div>
          </div>

          {statusBanner && (
            <div
              className="box-card"
              style={{
                background: statusBanner.type === "ok" ? "#ecfdf5" : "#fef2f2",
                border: `1px solid ${statusBanner.type === "ok" ? "#6ee7b7" : "#fca5a5"}`,
                color: statusBanner.type === "ok" ? "#065f46" : "#991b1b",
                fontWeight: 700
              }}
            >
              {statusBanner.text}
            </div>
          )}

          {/* Section 1: Change Owner & Admin Password / PIN */}
          <div className="box-card" style={{ borderLeft: "5px solid #7c3aed" }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#4c1d95" }}>
              1. Change Owner &amp; Admin Password / PIN
            </div>
            <div style={{ fontSize: 13, color: "#475569", marginTop: 3, marginBottom: 12 }}>
              Yahan se aap Owner Dashboard ka PIN aur is Abhi-Admin page ka Password/PIN kabhi bhi change kar sakte hain (4–16 characters).
            </div>

            <form className="form-row" style={{ marginBottom: 0 }} onSubmit={handleChangePins}>
              <input
                className="inp"
                type="password"
                minLength={4}
                maxLength={16}
                placeholder="New Owner PIN / Password"
                value={newOwnerPin}
                onChange={(e) => setNewOwnerPin(e.target.value)}
                style={{ flex: 1, minWidth: 180 }}
              />
              <input
                className="inp"
                type="password"
                minLength={4}
                maxLength={16}
                placeholder="New Abhi-Admin Password"
                value={newAdminPin}
                onChange={(e) => setNewAdminPin(e.target.value)}
                style={{ flex: 1, minWidth: 180 }}
              />
              <button className="btn" type="submit" disabled={busyPins}>
                {busyPins ? "Saving..." : "Update Passwords"}
              </button>
            </form>
          </div>

          {/* Section 2: Table Count Control (+ Table Badhane Ka Button) */}
          <div className="box-card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 17, fontWeight: 800 }}>2. Restaurant Tables Control (Table Badhayein)</div>
                <div style={{ fontSize: 13.5, color: "#475569", marginTop: 2 }}>
                  Abhi restaurant mein total <strong style={{ color: "#0f766e", fontSize: 16 }}>{tableCount} Tables</strong> (Table #1 se #{tableCount}) active hain.
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn btn-green"
                  disabled={busyTable}
                  onClick={() => handleAddTables(1)}
                >
                  +1 Table Badhayein
                </button>
                <button
                  type="button"
                  className="btn btn-teal"
                  disabled={busyTable}
                  onClick={() => handleAddTables(2)}
                >
                  +2 Tables Badhayein
                </button>
              </div>
            </div>

            <form className="form-row" style={{ marginBottom: 0, paddingTop: 10, borderTop: "1px solid #e2e8f0" }} onSubmit={handleSetExactTables}>
              <label style={{ fontSize: 13.5, fontWeight: 700 }}>
                Total Tables Set Karein (1–100):
              </label>
              <input
                className="inp"
                type="number"
                min={1}
                max={100}
                value={customTableCount}
                onChange={(e) => setCustomTableCount(e.target.value)}
                style={{ width: 100 }}
                required
              />
              <button className="btn" type="submit" disabled={busyTable}>
                Update Total Tables
              </button>
            </form>
          </div>

          {/* Section 3: Factory Reset Button (Only on Abhi-Admin Page) */}
          <div className="box-card" style={{ borderLeft: "5px solid #dc2626" }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#991b1b" }}>
              3. System Factory Reset (Sab 0 Karein)
            </div>
            <div style={{ fontSize: 13.5, color: "#475569", marginTop: 4, lineHeight: 1.5 }}>
              Is button par click karne par saare running tables, PINs, bills, aaj ki sales, staff salary, expenses aur profit/loss sab <strong>0</strong> ho jayenge aur system bilkul naya shuru ho jayega.
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={resetMenuToo}
                  onChange={(e) => setResetMenuToo(e.target.checked)}
                />
                Menu dishes ko bhi default par reset karein (uncheck rakhne par dishes safe rahengi)
              </label>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={resetTablesToSix}
                  onChange={(e) => setResetTablesToSix(e.target.checked)}
                />
                Total tables ko bhi wapas 6 par reset karein
              </label>
            </div>

            <button
              type="button"
              className="btn btn-red"
              style={{ marginTop: 14, padding: "12px 20px", fontSize: 14.5 }}
              disabled={busyReset}
              onClick={handleFactoryReset}
            >
              {busyReset ? "Resetting System..." : "Reset All Data to 0"}
            </button>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
