import React, { useCallback, useEffect, useMemo, useState } from "react";
import BrandHeader, { FoodTypeMark } from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";
import { FoodType, GeoSettings, MenuItem, OrderLineItem, OrderStatus, TableState, WaiterSession } from "../types";
import { resolveItemFoodType } from "./MenuPage";

const OWNER_TOKEN_KEY = "qr_pos_owner_token";

export default function OwnerDashboard() {
  const [ownerToken, setOwnerToken] = useState<string>(() => sessionStorage.getItem(OWNER_TOKEN_KEY) || "");
  const [showLogin, setShowLogin] = useState<boolean>(() => !sessionStorage.getItem(OWNER_TOKEN_KEY));
  const [loginPin, setLoginPin] = useState("");
  const [loginError, setLoginError] = useState("");

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [tables, setTables] = useState<TableState[]>([]);
  const [menuList, setMenuList] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [geo, setGeo] = useState<GeoSettings>({ enabled: true, configured: false, maxDistanceMeters: 50 });
  const [radiusInput, setRadiusInput] = useState("50");
  const [waiterSessions, setWaiterSessions] = useState<WaiterSession[]>([]);

  const [newCat, setNewCat] = useState("");

  const [dishName, setDishName] = useState("");
  const [dishCat, setDishCat] = useState("Main Course");
  const [foodType, setFoodType] = useState<FoodType>("veg");
  const [hasHalf, setHasHalf] = useState(false);
  const [halfPrice, setHalfPrice] = useState("");
  const [hasMedium, setHasMedium] = useState(false);
  const [mediumPrice, setMediumPrice] = useState("");
  const [fullPrice, setFullPrice] = useState("");

  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editCat, setEditCat] = useState("");
  const [editFoodType, setEditFoodType] = useState<FoodType>("veg");
  const [editHasHalf, setEditHasHalf] = useState(false);
  const [editHalfPrice, setEditHalfPrice] = useState("");
  const [editHasMedium, setEditHasMedium] = useState(false);
  const [editMediumPrice, setEditMediumPrice] = useState("");
  const [editFullPrice, setEditFullPrice] = useState("");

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

  const loadDashboard = useCallback(async () => {
    if (!ownerToken) return;
    const [tRes, mRes, cRes, gRes, wpRes] = await Promise.all([
      fetch("/api/tables", { headers: authHeaders() }),
      fetch("/api/menu"),
      fetch("/api/categories"),
      fetch("/api/geo"),
      fetch("/api/owner/waiter-sessions", { headers: authHeaders() })
    ]);
    if (tRes.status === 401) {
      lockOwner("Session locked. Enter Owner PIN.");
      return;
    }
    if (tRes.ok) setTables(await tRes.json());
    if (mRes.ok) setMenuList(await mRes.json());
    if (cRes.ok) {
      const cats: string[] = await cRes.json();
      setCategories(cats);
      if (cats.length > 0 && !cats.includes(dishCat)) setDishCat(cats[0]);
    }
    if (gRes.ok) {
      const g: GeoSettings = await gRes.json();
      setGeo(g);
      setRadiusInput(String(g.maxDistanceMeters || 50));
    }
    if (wpRes.ok) {
      const list: WaiterSession[] = await wpRes.json();
      setWaiterSessions(Array.isArray(list) ? list : []);
    }
  }, [authHeaders, dishCat, lockOwner, ownerToken]);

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
          loadDashboard();
        } else {
          lockOwner();
        }
      })
      .catch(() => setShowLogin(true));
  }, [authHeaders, loadDashboard, lockOwner, ownerToken]);

  const playBeep = useCallback(() => {
    if (!soundEnabled) return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  useEffect(() => {
    const onNewOrder = () => {
      playBeep();
      if (ownerToken) loadDashboard();
    };
    const onTableUpdated = () => {
      if (ownerToken) loadDashboard();
    };
    const onMenuUpdated = (m: MenuItem[]) => setMenuList(m);
    const onCategoriesUpdated = (c: string[]) => setCategories(c);
    const onGeoUpdated = (g: GeoSettings) => {
      setGeo(g);
      setRadiusInput(String(g.maxDistanceMeters || 50));
    };
    const onWaiterSessionsUpdated = (list: WaiterSession[]) => {
      if (Array.isArray(list)) setWaiterSessions(list);
    };

    socket.on("newOrder", onNewOrder);
    socket.on("tableUpdated", onTableUpdated);
    socket.on("menuUpdated", onMenuUpdated);
    socket.on("categoriesUpdated", onCategoriesUpdated);
    socket.on("geoUpdated", onGeoUpdated);
    socket.on("waiterSessionsUpdated", onWaiterSessionsUpdated);

    return () => {
      socket.off("newOrder", onNewOrder);
      socket.off("tableUpdated", onTableUpdated);
      socket.off("menuUpdated", onMenuUpdated);
      socket.off("categoriesUpdated", onCategoriesUpdated);
      socket.off("geoUpdated", onGeoUpdated);
      socket.off("waiterSessionsUpdated", onWaiterSessionsUpdated);
    };
  }, [loadDashboard, ownerToken, playBeep]);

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

  const allCategories = useMemo(
    () => [...new Set([...categories, ...menuList.map((m) => m.category).filter(Boolean)])],
    [categories, menuList]
  );

  async function toggleGeo() {
    const res = await fetch("/api/geo", {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ enabled: !geo.enabled })
    });
    if (res.status === 401) return lockOwner();
    if (res.ok) setGeo(await res.json());
  }

  async function saveRadius() {
    const val = Number(radiusInput);
    if (!val || val < 10) return;
    const res = await fetch("/api/geo", {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ maxDistanceMeters: val })
    });
    if (res.status === 401) return lockOwner();
    if (res.ok) setGeo(await res.json());
  }

  function captureRestaurantLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await fetch("/api/geo", {
          method: "PATCH",
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ enabled: true, lat: pos.coords.latitude, lng: pos.coords.longitude })
        });
        if (res.status === 401) return lockOwner();
        if (res.ok) setGeo(await res.json());
      },
      () => {},
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const name = newCat.trim();
    if (!name) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name })
    });
    if (res.status === 401) return lockOwner();
    if (res.ok) {
      const data = await res.json();
      setCategories(data.categories || [...categories, name]);
      setDishCat(name);
      setNewCat("");
    }
  }

  async function handleAddDish(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/menu", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        name: dishName,
        category: dishCat,
        foodType,
        hasHalf,
        halfPrice: hasHalf && halfPrice ? Number(halfPrice) : null,
        hasMedium,
        mediumPrice: hasMedium && mediumPrice ? Number(mediumPrice) : null,
        fullPrice: Number(fullPrice)
      })
    });
    if (res.status === 401) return lockOwner();
    if (!res.ok) {
      const err = await res.json();
      alert(err.error || "Could not add dish");
      return;
    }
    setDishName("");
    setHasHalf(false);
    setHalfPrice("");
    setHasMedium(false);
    setMediumPrice("");
    setFullPrice("");
  }

  function startEdit(item: MenuItem) {
    setEditingItem(item);
    setEditName(item.name);
    setEditCat(item.category);
    setEditFoodType(resolveItemFoodType(item));
    setEditHasHalf(Boolean(item.hasHalf));
    setEditHalfPrice(item.halfPrice ? String(item.halfPrice) : "");
    setEditHasMedium(Boolean(item.hasMedium));
    setEditMediumPrice(item.mediumPrice ? String(item.mediumPrice) : "");
    setEditFullPrice(String(item.fullPrice));
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem) return;
    const res = await fetch(`/api/menu/${editingItem.id}`, {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        name: editName,
        category: editCat,
        foodType: editFoodType,
        hasHalf: editHasHalf,
        halfPrice: editHasHalf && editHalfPrice ? Number(editHalfPrice) : null,
        hasMedium: editHasMedium,
        mediumPrice: editHasMedium && editMediumPrice ? Number(editMediumPrice) : null,
        fullPrice: Number(editFullPrice)
      })
    });
    if (res.status === 401) return lockOwner();
    if (!res.ok) {
      const err = await res.json();
      alert(err.error || "Update failed");
      return;
    }
    setEditingItem(null);
  }

  async function toggleDishStock(item: MenuItem) {
    const res = await fetch(`/api/menu/${item.id}`, {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ available: !item.available })
    });
    if (res.status === 401) lockOwner();
  }

  async function deleteDish(id: number) {
    if (!confirm("Delete this dish?")) return;
    const res = await fetch(`/api/menu/${id}`, {
      method: "DELETE",
      headers: authHeaders()
    });
    if (res.status === 401) lockOwner();
  }

  async function setOrderStatus(tableNo: number, orderId: string, status: OrderStatus) {
    if (status === "rejected" && !confirm(`Reject order ${orderId}?`)) return;
    const res = await fetch(`/api/order/${tableNo}/${orderId}`, {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ status })
    });
    if (res.status === 401) lockOwner();
  }

  function openOwnerOrderPad(tableNo: number) {
    window.location.href = `/?view=owner-order&table=${tableNo}`;
  }

  async function settleTable(tableNo: number) {
    if (!confirm(`Settle bill & free Table #${tableNo}?`)) return;
    const res = await fetch(`/api/table/${tableNo}/settle`, {
      method: "POST",
      headers: authHeaders()
    });
    if (res.status === 401) lockOwner();
  }

  function formatLine(i: OrderLineItem): string {
    const showPortion = i.portion && i.portion !== "Single" && i.portion !== "Regular";
    return `${i.name}${showPortion ? ` (${i.portion})` : ""} x${i.qty}`;
  }

  return (
    <div className="app-shell">
      {showLogin && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", textTransform: "uppercase" }}>Badnaam • Veg &amp; Non-Veg Restaurant</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>Owner Login</div>
            <form onSubmit={handleLogin}>
              <input className="pin-input" type="password" inputMode="numeric" maxLength={16} placeholder="••••" value={loginPin} onChange={(e) => setLoginPin(e.target.value)} required />
              <button className="btn" style={{ width: "100%", padding: 12, fontSize: 15 }} type="submit">Unlock Dashboard</button>
            </form>
            <div className="pin-err">{loginError}</div>
          </div>
        </div>
      )}

      <BrandHeader
        rightSlot={
          <>
            <a className="btn btn-green" href="/?view=accounts">Sales &amp; P&amp;L</a>
            <a className="btn btn-dark" href="/?view=qr" target="_blank" rel="noreferrer">Print QRs &amp; Waiter Link</a>
            <button
              className={`btn ${soundEnabled ? "btn-green" : ""}`}
              onClick={() => {
                setSoundEnabled(true);
                try {
                  const ctx = new AudioContext();
                  const osc = ctx.createOscillator();
                  osc.connect(ctx.destination);
                  osc.start();
                  osc.stop(ctx.currentTime + 0.15);
                } catch {
                  // ignore
                }
              }}
            >
              {soundEnabled ? "Alert Sound Active ✓" : "Enable Order Alert Sound"}
            </button>
            <button className="btn btn-red" onClick={() => lockOwner()}>Lock</button>
          </>
        }
      />

      <main className="app-main">
        <div className="container">
          {waiterSessions.length > 0 && (
            <div
              className="box-card"
              style={{
                borderLeft: "5px solid #0f766e",
                background: "#f0fdfa"
              }}
            >
              <div>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#0f766e", textTransform: "uppercase", letterSpacing: 0.5 }}>
                  Waiter Mobile Sessions &amp; PINs
                </div>
                <div style={{ fontSize: 13.5, color: "#334155", marginTop: 2 }}>
                  Waiter ne QR scan kiya hai — unhe unka PIN batayein (PIN dalne ke baad yahan Active dikhega):
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 10, marginTop: 12 }}>
                {waiterSessions.map((ws) => (
                  <div
                    key={ws.id}
                    style={{
                      background: "#fff",
                      border: "1px solid #99f6e4",
                      borderRadius: 10,
                      padding: "10px 12px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14, color: "#0f172a" }}>{ws.label}</div>
                      <div style={{ fontSize: 11.5, color: "#64748b" }}>
                        {ws.generatedAt} • {ws.verified ? "Logged In" : "Waiting for PIN"}
                      </div>
                      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                        <button
                          type="button"
                          className="act b-edit"
                          onClick={async () => {
                            const res = await fetch("/api/owner/waiter-sessions", {
                              method: "POST",
                              headers: authHeaders({ "Content-Type": "application/json" }),
                              body: JSON.stringify({ sessionId: ws.id })
                            });
                            if (res.status === 401) return lockOwner();
                            if (res.ok) {
                              const d = await res.json();
                              if (Array.isArray(d.sessions)) setWaiterSessions(d.sessions);
                            }
                          }}
                        >
                          New PIN
                        </button>
                        <button
                          type="button"
                          className="act b-del"
                          onClick={async () => {
                            const res = await fetch(`/api/owner/waiter-sessions/${ws.id}`, {
                              method: "DELETE",
                              headers: authHeaders()
                            });
                            if (res.status === 401) return lockOwner();
                            if (res.ok) {
                              const d = await res.json();
                              if (Array.isArray(d.sessions)) setWaiterSessions(d.sessions);
                            }
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    {!ws.verified ? (
                      <div
                        style={{
                          background: "#0f172a",
                          color: "#fbbf24",
                          fontSize: 20,
                          fontWeight: 900,
                          letterSpacing: 2.5,
                          padding: "8px 13px",
                          borderRadius: 9
                        }}
                      >
                        {ws.pin}
                      </div>
                    ) : (
                      <div
                        style={{
                          background: "#dcfce7",
                          color: "#166534",
                          border: "1px solid #86efac",
                          fontSize: 12,
                          fontWeight: 800,
                          padding: "6px 10px",
                          borderRadius: 8
                        }}
                      >
                        Active
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="box-card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 10 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 15 }}>Restaurant Location Check (GPS Radius)</div>
                <div style={{ fontSize: 13, color: "#475569", marginTop: 2 }}>
                  {!geo.enabled ? "Location check OFF" : !geo.configured ? "Restaurant location not set" : `Radius: ${geo.maxDistanceMeters}m`}
                </div>
              </div>
              <button className={`act ${geo.enabled ? "b-serv" : "b-rej"}`} onClick={toggleGeo}>
                {geo.enabled ? "Location Check: ON" : "Location Check: OFF"}
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 10 }}>
              <button className="btn btn-teal" onClick={captureRestaurantLocation}>Set Current Location as Restaurant</button>
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                Radius (m):{" "}
                <input className="inp" type="number" min={10} max={5000} value={radiusInput} onChange={(e) => setRadiusInput(e.target.value)} style={{ width: 90, padding: "7px 9px" }} />
              </label>
              <button className="act b-prep" onClick={saveRadius}>Save Radius</button>
            </div>
          </div>

          <div className="section-title">Live Tables (1–{tables.length || 6})</div>
          <div className="tables-grid">
            {tables.map((t) => {
              const isOcc = t.status === "occupied" || t.pinActive;
              const canSettle = t.orders.length > 0 || t.pinActive;

              return (
                <div key={t.tableNo} className={`t-card ${isOcc ? "occupied" : ""}`}>
                  <div>
                    <div className="t-top">
                      <span className="t-num">Table #{t.tableNo}</span>
                      <span className={`badge ${isOcc ? "occupied" : "free"}`}>
                        {t.status === "occupied" ? "Running" : t.pinActive ? "Scanned" : "Free"}
                      </span>
                    </div>

                    {t.pinActive ? (
                      <div className="pin-bar">
                        <span>PIN: <span className="pin-code">{t.pin}</span></span>
                        <span style={{ fontSize: 11, color: "#1e40af", fontWeight: 700 }}>Active</span>
                      </div>
                    ) : (
                      <div className="pin-bar off"><span>PIN: OFF</span></div>
                    )}

                    <div className="t-bill">Total Bill: ₹{t.total}</div>

                    {t.orders.length > 0 ? (
                      t.orders.map((o) => {
                        const isRej = o.status === "rejected";
                        return (
                          <div key={o.orderId} className={`ord-item ${isRej ? "rejected" : ""}`}>
                            <div><strong>{o.orderId}</strong> ({o.createdAt}) — <b>{o.status.toUpperCase()}</b></div>
                            <div style={{ marginTop: 3, textDecoration: isRej ? "line-through" : "none" }}>
                              {o.items.map(formatLine).join(", ")} (₹{o.amount})
                            </div>
                            {!isRej && (
                              <div className="btn-row">
                                <button className="act b-prep" onClick={() => setOrderStatus(t.tableNo, o.orderId, "preparing")}>Preparing</button>
                                <button className="act b-serv" onClick={() => setOrderStatus(t.tableNo, o.orderId, "served")}>Served</button>
                                <button className="act b-rej" onClick={() => setOrderStatus(t.tableNo, o.orderId, "rejected")}>Reject</button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div style={{ color: "#64748b", fontSize: 13 }}>No active orders</div>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                    <button
                      type="button"
                      className="act b-edit"
                      style={{ flex: 1, padding: "10px 8px", fontSize: 12.5 }}
                      onClick={() => openOwnerOrderPad(t.tableNo)}
                    >
                      ± Manual Bill
                    </button>
                    <button
                      className="b-settle"
                      style={{ flex: 2, marginTop: 0 }}
                      disabled={!canSettle}
                      onClick={() => settleTable(t.tableNo)}
                    >
                      Settle Bill &amp; Free
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="section-title">Category &amp; Menu Control</div>
          <div className="box-card">
            <form className="form-row" style={{ paddingBottom: 14, borderBottom: "1px solid #e2e8f0" }} onSubmit={handleAddCategory}>
              <input className="inp" placeholder="New Category (e.g. Snacks, Chinese)" value={newCat} onChange={(e) => setNewCat(e.target.value)} required style={{ minWidth: 220 }} />
              <button className="btn btn-teal" type="submit">+ Add Category</button>
            </form>

            <form className="form-row" onSubmit={handleAddDish}>
              <input className="inp" placeholder="Dish name" value={dishName} onChange={(e) => setDishName(e.target.value)} required style={{ flex: 2, minWidth: 180 }} />

              <label className={`check-lbl ${foodType === "veg" ? "veg-box" : ""}`}>
                <input type="checkbox" checked={foodType === "veg"} onChange={() => setFoodType("veg")} />
                <span className="dot-box veg"><span className="dot" /></span>
                Veg
              </label>

              <label className={`check-lbl ${foodType === "nonveg" ? "nonveg-box" : ""}`}>
                <input type="checkbox" checked={foodType === "nonveg"} onChange={() => setFoodType("nonveg")} />
                <span className="dot-box nonveg"><span className="dot" /></span>
                Non-Veg
              </label>

              <select className="inp" value={dishCat} onChange={(e) => setDishCat(e.target.value)} style={{ minWidth: 150 }}>
                {allCategories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>

              <label className="check-lbl">
                <input type="checkbox" checked={hasHalf} onChange={(e) => { setHasHalf(e.target.checked); if (!e.target.checked) setHalfPrice(""); }} />
                Half
              </label>
              {hasHalf && <input className="inp" type="number" min={1} placeholder="Half ₹" value={halfPrice} onChange={(e) => setHalfPrice(e.target.value)} required style={{ width: 95 }} />}

              <label className="check-lbl">
                <input type="checkbox" checked={hasMedium} onChange={(e) => { setHasMedium(e.target.checked); if (!e.target.checked) setMediumPrice(""); }} />
                Medium
              </label>
              {hasMedium && <input className="inp" type="number" min={1} placeholder="Medium ₹" value={mediumPrice} onChange={(e) => setMediumPrice(e.target.value)} required style={{ width: 105 }} />}

              <input className="inp" type="number" min={1} placeholder={hasHalf || hasMedium ? "Full Price ₹" : "Price ₹"} value={fullPrice} onChange={(e) => setFullPrice(e.target.value)} required style={{ width: 110 }} />
              <button className="btn" type="submit">+ Add Dish</button>
            </form>

            {editingItem && (
              <div className="edit-panel">
                <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 8 }}>Edit Dish</div>
                <form className="form-row" style={{ marginBottom: 0 }} onSubmit={handleSaveEdit}>
                  <input className="inp" value={editName} onChange={(e) => setEditName(e.target.value)} required style={{ flex: 2, minWidth: 170 }} />

                  <label className={`check-lbl ${editFoodType === "veg" ? "veg-box" : ""}`}>
                    <input type="checkbox" checked={editFoodType === "veg"} onChange={() => setEditFoodType("veg")} />
                    <span className="dot-box veg"><span className="dot" /></span>
                    Veg
                  </label>

                  <label className={`check-lbl ${editFoodType === "nonveg" ? "nonveg-box" : ""}`}>
                    <input type="checkbox" checked={editFoodType === "nonveg"} onChange={() => setEditFoodType("nonveg")} />
                    <span className="dot-box nonveg"><span className="dot" /></span>
                    Non-Veg
                  </label>

                  <select className="inp" value={editCat} onChange={(e) => setEditCat(e.target.value)} style={{ minWidth: 140 }}>
                    {allCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>

                  <label className="check-lbl">
                    <input type="checkbox" checked={editHasHalf} onChange={(e) => { setEditHasHalf(e.target.checked); if (!e.target.checked) setEditHalfPrice(""); }} />
                    Half
                  </label>
                  {editHasHalf && <input className="inp" type="number" min={1} placeholder="Half ₹" value={editHalfPrice} onChange={(e) => setEditHalfPrice(e.target.value)} required style={{ width: 95 }} />}

                  <label className="check-lbl">
                    <input type="checkbox" checked={editHasMedium} onChange={(e) => { setEditHasMedium(e.target.checked); if (!e.target.checked) setEditMediumPrice(""); }} />
                    Medium
                  </label>
                  {editHasMedium && <input className="inp" type="number" min={1} placeholder="Medium ₹" value={editMediumPrice} onChange={(e) => setEditMediumPrice(e.target.value)} required style={{ width: 105 }} />}

                  <input className="inp" type="number" min={1} placeholder={editHasHalf || editHasMedium ? "Full Price ₹" : "Price ₹"} value={editFullPrice} onChange={(e) => setEditFullPrice(e.target.value)} required style={{ width: 110 }} />
                  <button className="btn" type="submit">Save</button>
                  <button className="act b-rej" type="button" onClick={() => setEditingItem(null)}>Cancel</button>
                </form>
              </div>
            )}

            <div>
              {menuList.map((m) => {
                const resolvedType = resolveItemFoodType(m);
                const parts: string[] = [];
                if (m.hasHalf && m.halfPrice) parts.push(`Half ₹${m.halfPrice}`);
                if (m.hasMedium && m.mediumPrice) parts.push(`Med ₹${m.mediumPrice}`);
                parts.push(m.hasHalf || m.hasMedium ? `Full ₹${m.fullPrice}` : `₹${m.fullPrice}`);

                return (
                  <div key={m.id} className="m-row">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{m.name}</strong>
                      <FoodTypeMark type={resolvedType} showText />
                      <span>—</span>
                      <span style={{ color: "#0f766e", fontWeight: 700 }}>{parts.join(" / ")}</span>
                      <span style={{ color: "#64748b", fontSize: 12 }}>({m.category})</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button className="act b-edit" onClick={() => startEdit(m)}>Edit</button>
                      <button className={`act ${m.available ? "b-serv" : "b-prep"}`} onClick={() => toggleDishStock(m)}>
                        {m.available ? "In Stock" : "Out of Stock"}
                      </button>
                      <button className="act b-del" onClick={() => deleteDish(m.id)}>Delete</button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
