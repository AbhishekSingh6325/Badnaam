import React, { useCallback, useEffect, useMemo, useState } from "react";
import BrandHeader, { FoodTypeMark } from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";
import { MenuItem, OrderLineItem, OrderStatus, PortionKey, TableState } from "../types";
import { resolveItemFoodType } from "./MenuPage";

const STAFF_TOKEN_KEY = "qr_pos_staff_token";
const WAITER_DEV_KEY = "qr_pos_waiter_device_id";
const WAITER_NAME_KEY = "qr_pos_waiter_name";

function getOrCreateWaiterDeviceId(): string {
  let id = localStorage.getItem(WAITER_DEV_KEY) || "";
  if (!id) {
    id = "WDEV-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(WAITER_DEV_KEY, id);
  }
  return id;
}

interface WaiterOrderPageProps {
  ownerMode?: boolean;
}

export default function WaiterOrderPage({ ownerMode = false }: WaiterOrderPageProps) {
  const isWaiterQrScan = !ownerMode && new URLSearchParams(window.location.search).get("scan") === "1";

  const [staffToken, setStaffToken] = useState<string>(() => {
    if (isWaiterQrScan) {
      sessionStorage.removeItem(STAFF_TOKEN_KEY);
      return "";
    }
    return sessionStorage.getItem(STAFF_TOKEN_KEY) || sessionStorage.getItem("qr_pos_owner_token") || "";
  });
  const [showLogin, setShowLogin] = useState<boolean>(() => !staffToken);
  const [waiterDeviceId] = useState<string>(() => getOrCreateWaiterDeviceId());
  const [waiterName, setWaiterName] = useState<string>(() => localStorage.getItem(WAITER_NAME_KEY) || "");
  const [waiterSessionId, setWaiterSessionId] = useState<string>(() => sessionStorage.getItem("qr_pos_waiter_session_id") || "");
  const [waiterLabel, setWaiterLabel] = useState<string>(() => sessionStorage.getItem("qr_pos_waiter_label") || "");
  const [pinInput, setPinInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [qrScanNotice, setQrScanNotice] = useState("");

  const [selectedTable, setSelectedTable] = useState<number>(() => {
    const tParam = Number(new URLSearchParams(window.location.search).get("table"));
    return Number.isFinite(tParam) && tParam >= 1 && tParam <= 100 ? tParam : 1;
  });
  const [tables, setTables] = useState<TableState[]>([]);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(false);

  // Manual bill adjustment state
  const [adjLabel, setAdjLabel] = useState("");
  const [adjAmount, setAdjAmount] = useState("");
  const [adjMode, setAdjMode] = useState<"add" | "discount">("add");

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}) => ({ ...extra, "x-staff-token": staffToken }),
    [staffToken]
  );

  const lockStaff = useCallback((msg = "") => {
    setStaffToken("");
    setWaiterSessionId("");
    sessionStorage.removeItem(STAFF_TOKEN_KEY);
    sessionStorage.removeItem("qr_pos_waiter_session_id");
    setLoginError(msg);
    setShowLogin(true);
  }, []);

  const loadData = useCallback(async () => {
    if (!staffToken) return;
    const [tRes, mRes, cRes] = await Promise.all([
      fetch("/api/tables", { headers: authHeaders() }),
      fetch("/api/menu"),
      fetch("/api/categories")
    ]);
    if (tRes.status === 401) {
      lockStaff("Session locked. Enter Waiter or Owner PIN.");
      return;
    }
    if (tRes.ok) setTables(await tRes.json());
    if (mRes.ok) setMenu(await mRes.json());
    if (cRes.ok) setCategories(await cRes.json());
  }, [authHeaders, lockStaff, staffToken]);

  useEffect(() => {
    if (isWaiterQrScan) {
      fetch("/api/waiter/qr-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: waiterDeviceId,
          waiterName: localStorage.getItem(WAITER_NAME_KEY) || ""
        })
      })
        .then((r) => r.json())
        .then((d) => {
          if (d?.label) setWaiterLabel(d.label);
          if (d?.message) setQrScanNotice(d.message);
          const url = new URL(window.location.href);
          url.searchParams.delete("scan");
          window.history.replaceState({}, "", url.toString());
        })
        .catch(() => {});
    }
  }, [isWaiterQrScan, waiterDeviceId]);

  useEffect(() => {
    if (!staffToken) {
      setShowLogin(true);
      return;
    }
    fetch("/api/staff/verify", { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d.authenticated) {
          if (d.sessionId) {
            setWaiterSessionId(d.sessionId);
            sessionStorage.setItem("qr_pos_waiter_session_id", d.sessionId);
          }
          setShowLogin(false);
          loadData();
        } else {
          lockStaff("Session expired. Owner se naya PIN lein.");
        }
      })
      .catch(() => setShowLogin(true));
  }, [authHeaders, loadData, lockStaff, staffToken]);

  useEffect(() => {
    const refresh = () => {
      if (staffToken) loadData();
    };
    const onMenu = (m: MenuItem[]) => setMenu(m);
    const onCats = (c: string[]) => setCategories(c);

    const onSessionRemoved = (payload: { sessionId?: string; deviceId?: string; all?: boolean; reason?: string }) => {
      if (ownerMode) return;
      const isMe =
        Boolean(payload?.all) ||
        (payload?.sessionId && waiterSessionId && payload.sessionId === waiterSessionId) ||
        (payload?.deviceId && waiterDeviceId && payload.deviceId === waiterDeviceId);
      if (isMe) {
        lockStaff(payload?.reason || "Session timeout! Owner ne aapko remove kar diya hai.");
      }
    };

    const onSessionsUpdated = (list: { id: string; deviceId: string }[]) => {
      if (ownerMode || !staffToken || !Array.isArray(list)) return;
      const stillExists = list.some(
        (s) => (waiterSessionId && s.id === waiterSessionId) || (waiterDeviceId && s.deviceId === waiterDeviceId)
      );
      if (!stillExists) {
        lockStaff("Session timeout! Owner ne aapka session remove kar diya hai.");
      }
    };

    socket.on("newOrder", refresh);
    socket.on("tableUpdated", refresh);
    socket.on("menuUpdated", onMenu);
    socket.on("categoriesUpdated", onCats);
    socket.on("waiterSessionRemoved", onSessionRemoved);
    socket.on("waiterSessionsUpdated", onSessionsUpdated);

    return () => {
      socket.off("newOrder", refresh);
      socket.off("tableUpdated", refresh);
      socket.off("menuUpdated", onMenu);
      socket.off("categoriesUpdated", onCats);
      socket.off("waiterSessionRemoved", onSessionRemoved);
      socket.off("waiterSessionsUpdated", onSessionsUpdated);
    };
  }, [loadData, lockStaff, ownerMode, staffToken, waiterDeviceId, waiterSessionId]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = waiterName.trim();
    if (cleanName) localStorage.setItem(WAITER_NAME_KEY, cleanName);

    const res = await fetch("/api/staff/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pin: pinInput.trim(),
        deviceId: waiterDeviceId,
        waiterName: cleanName
      })
    });
    const data = await res.json();
    setPinInput("");
    if (res.ok && data.token) {
      sessionStorage.setItem(STAFF_TOKEN_KEY, data.token);
      if (data.sessionId) {
        setWaiterSessionId(data.sessionId);
        sessionStorage.setItem("qr_pos_waiter_session_id", data.sessionId);
      }
      if (data.waiterLabel) {
        setWaiterLabel(data.waiterLabel);
        sessionStorage.setItem("qr_pos_waiter_label", data.waiterLabel);
      }
      setStaffToken(data.token);
      setShowLogin(false);
      setLoginError("");
    } else {
      setLoginError(data.error || "Invalid PIN");
    }
  }

  const currentTable = useMemo(
    () => tables.find((t) => t.tableNo === selectedTable) || null,
    [selectedTable, tables]
  );

  const allCategories = useMemo(
    () => ["All", ...new Set([...categories, ...menu.map((m) => m.category).filter(Boolean)])],
    [categories, menu]
  );

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((m) => {
      const catOk = selectedCategory === "All" || m.category === selectedCategory;
      const searchOk = !q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [menu, search, selectedCategory]);

  function changeQty(dishId: number, portion: PortionKey, delta: number) {
    const key = `${dishId}__${portion}`;
    setCart((prev) => {
      const next = (prev[key] || 0) + delta;
      const copy = { ...prev };
      if (next <= 0) delete copy[key];
      else copy[key] = next;
      return copy;
    });
  }

  const cartStats = useMemo(() => {
    let count = 0;
    let total = 0;
    const payload: { id: number; portion: PortionKey; qty: number }[] = [];
    const detailed: {
      key: string;
      dishId: number;
      name: string;
      portion: PortionKey;
      unitPrice: number;
      qty: number;
      lineTotal: number;
    }[] = [];

    for (const [key, qty] of Object.entries(cart)) {
      const [idStr, portionRaw] = key.split("__");
      const portion = portionRaw as PortionKey;
      const item = menu.find((m) => m.id === Number(idStr) && m.available);
      if (!item || qty <= 0) continue;

      let unitPrice = item.fullPrice;
      if (portion === "half" && item.hasHalf && item.halfPrice) unitPrice = item.halfPrice;
      else if (portion === "medium" && item.hasMedium && item.mediumPrice) unitPrice = item.mediumPrice;

      const lineTotal = unitPrice * qty;
      count += qty;
      total += lineTotal;
      payload.push({ id: item.id, portion, qty });
      detailed.push({
        key,
        dishId: item.id,
        name: item.name,
        portion,
        unitPrice,
        qty,
        lineTotal
      });
    }
    return { count, total, payload, detailed };
  }, [cart, menu]);

  async function bookTableOrder() {
    if (cartStats.payload.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/staff/order", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ tableNo: selectedTable, items: cartStats.payload })
      });
      if (res.status === 401) return lockStaff();
      const data = await res.json();
      if (res.ok && data.success) {
        setCart({});
        loadData();
      } else {
        alert(data.error || "Could not place order");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManualBillUpdate(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(adjAmount);
    if (!num || num <= 0) return;
    const finalAmt = adjMode === "discount" ? -Math.abs(num) : Math.abs(num);
    const label = adjLabel.trim() || (adjMode === "discount" ? "Discount" : "Extra Charge / Item");

    const res = await fetch(`/api/table/${selectedTable}/manual-bill`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ label, amount: finalAmt })
    });
    if (res.status === 401) return lockStaff();
    if (res.ok) {
      setAdjLabel("");
      setAdjAmount("");
      loadData();
    } else {
      const d = await res.json();
      alert(d.error || "Failed to update bill");
    }
  }

  async function updateOrderStatus(orderId: string, status: OrderStatus) {
    if (status === "rejected" && !confirm(`Cancel/Reject ${orderId}?`)) return;
    const res = await fetch(`/api/order/${selectedTable}/${orderId}`, {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ status })
    });
    if (res.status === 401) return lockStaff();
    if (res.ok) loadData();
  }

  function formatLine(item: OrderLineItem): string {
    const showPortion = item.portion && item.portion !== "Single" && item.portion !== "Regular";
    return `${item.name}${showPortion ? ` (${item.portion})` : ""} x${item.qty}`;
  }

  return (
    <div className="app-shell">
      {showLogin && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", textTransform: "uppercase" }}>
              Badnaam • Waiter &amp; Staff POS
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>Staff Login</div>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>
              {ownerMode
                ? "Enter Owner PIN"
                : qrScanNotice || "Owner ke dashboard par dikh raha current Waiter PIN dalein"}
            </div>
            <form onSubmit={handleLogin}>
              {!ownerMode && (
                <input
                  className="inp"
                  style={{ width: "100%", marginTop: 10, textAlign: "center" }}
                  placeholder="Apna Naam (e.g. Ramesh) — Optional"
                  value={waiterName}
                  onChange={(e) => setWaiterName(e.target.value)}
                />
              )}
              <input
                className="pin-input"
                type="password"
                inputMode="numeric"
                maxLength={16}
                placeholder="••••"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                required
              />
              <button className="btn" style={{ width: "100%", padding: 12, fontSize: 15 }} type="submit">
                Open Waiter Order Pad
              </button>
            </form>
            <div className="pin-err">{loginError}</div>
          </div>
        </div>
      )}

      <BrandHeader
        rightSlot={
          ownerMode ? (
            <>
              <span className="table-badge">Owner Order Pad</span>
              <a className="btn btn-dark" href="/">← Back to Owner</a>
              <button className="btn btn-red" onClick={() => lockStaff()}>Lock</button>
            </>
          ) : (
            <>
              <span className="table-badge">{waiterLabel ? `${waiterLabel} POS` : "Waiter Mobile POS"}</span>
              <button className="btn btn-red" onClick={() => lockStaff()}>Lock</button>
            </>
          )
        }
      />

      <main className="app-main">
        <div className="container-narrow">
          <div className="box-card">
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 10 }}>1. Select Table to Book / Order</div>
            <div className="waiter-table-grid">
              {(tables.length > 0 ? tables.map((t) => t.tableNo) : [1, 2, 3, 4, 5, 6]).map((tNo) => {
                const tObj = tables.find((x) => x.tableNo === tNo);
                const isBooked = Boolean(tObj && (tObj.status === "occupied" || tObj.pinActive));
                const isSelected = selectedTable === tNo;
                return (
                  <button
                    key={tNo}
                    type="button"
                    className={`wt-btn ${isSelected ? "selected" : ""} ${isBooked ? "booked" : "free"}`}
                    onClick={() => setSelectedTable(tNo)}
                  >
                    <div style={{ fontWeight: 800, fontSize: 15 }}>Table #{tNo}</div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, marginTop: 2 }}>
                      {isBooked ? `BOOKED • ₹${tObj?.total || 0}` : "FREE"}
                    </div>
                  </button>
                );
              })}
            </div>

            {currentTable && (
              <div
                style={{
                  marginTop: 12,
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: currentTable.status === "occupied" || currentTable.pinActive ? "#fff7ed" : "#f0fdf4",
                  border: "1px solid #fed7aa",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8
                }}
              >
                <div>
                  <strong>Table #{selectedTable} Status:</strong>{" "}
                  <span style={{ fontWeight: 800, color: currentTable.status === "occupied" || currentTable.pinActive ? "#c2410c" : "#15803d" }}>
                    {currentTable.status === "occupied" || currentTable.pinActive ? "BOOKED / OCCUPIED" : "AVAILABLE"}
                  </span>
                  {currentTable.pinActive && currentTable.pin && (
                    <span style={{ marginLeft: 10, fontSize: 12.5, fontWeight: 800, color: "#1d4ed8" }}>
                      (Table PIN: {currentTable.pin})
                    </span>
                  )}
                </div>
                <div style={{ fontWeight: 800, fontSize: 16, color: "#0f766e" }}>
                  Running Bill: ₹{currentTable.total}
                </div>
              </div>
            )}
          </div>

          <div className="box-card">
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>
              2. Manual Bill Update — Table #{selectedTable} (Add Extra / Discount)
            </div>
            <form className="form-row" style={{ marginBottom: 0 }} onSubmit={handleManualBillUpdate}>
              <select className="inp" value={adjMode} onChange={(e) => setAdjMode(e.target.value as "add" | "discount")}>
                <option value="add">+ Add Charge / Custom Item</option>
                <option value="discount">− Discount / Less</option>
              </select>
              <input
                className="inp"
                placeholder={adjMode === "discount" ? "Reason (e.g. Discount)" : "Item / Note (e.g. Water Bottle / Extra)"}
                value={adjLabel}
                onChange={(e) => setAdjLabel(e.target.value)}
                style={{ flex: 2, minWidth: 160 }}
              />
              <input
                className="inp"
                type="number"
                min={1}
                placeholder="Amount ₹"
                value={adjAmount}
                onChange={(e) => setAdjAmount(e.target.value)}
                required
                style={{ width: 110 }}
              />
              <button className="btn btn-teal" type="submit">Update Bill</button>
            </form>
          </div>

          <div style={{ fontWeight: 800, fontSize: 16, margin: "14px 0 8px" }}>
            3. Add Menu Items for Table #{selectedTable}
          </div>

          <input
            className="inp"
            style={{ width: "100%", marginBottom: 10 }}
            placeholder="Search dish..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          <div className="cats">
            {allCategories.map((c) => (
              <button
                key={c}
                className={`cat-btn ${selectedCategory === c ? "active" : ""}`}
                onClick={() => setSelectedCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="menu-grid">
            {filteredMenu.map((item) => {
              const showHalf = Boolean(item.hasHalf && item.halfPrice);
              const showMed = Boolean(item.hasMedium && item.mediumPrice);
              const hasSizes = showHalf || showMed;

              if (hasSizes) {
                const halfQty = cart[`${item.id}__half`] || 0;
                const medQty = cart[`${item.id}__medium`] || 0;
                const fullQty = cart[`${item.id}__full`] || 0;

                return (
                  <div key={item.id} className="dish-card">
                    <div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{item.category}</div>
                      <div className="dish-title-line">
                        <span style={{ fontSize: 16, fontWeight: 700 }}>{item.name}</span>
                        <FoodTypeMark type={resolveItemFoodType(item)} showText />
                      </div>
                      {!item.available && <div style={{ fontSize: 12, color: "#dc2626", fontWeight: 700 }}>Out of Stock</div>}
                    </div>
                    {item.available && (
                      <div className="portion-actions">
                        {showHalf && (
                          <div className="portion-group">
                            <span style={{ fontSize: 12, fontWeight: 700 }}>Half</span>
                            {halfQty > 0 ? (
                              <>
                                <button className="qty-btn" onClick={() => changeQty(item.id, "half", -1)}>−</button>
                                <span style={{ minWidth: 18, textAlign: "center", fontWeight: 800 }}>{halfQty}</span>
                                <button className="qty-btn" onClick={() => changeQty(item.id, "half", 1)}>+</button>
                              </>
                            ) : (
                              <button className="qty-btn half" onClick={() => changeQty(item.id, "half", 1)}>+ ₹{item.halfPrice}</button>
                            )}
                          </div>
                        )}
                        {showMed && (
                          <div className="portion-group">
                            <span style={{ fontSize: 12, fontWeight: 700 }}>Med</span>
                            {medQty > 0 ? (
                              <>
                                <button className="qty-btn" onClick={() => changeQty(item.id, "medium", -1)}>−</button>
                                <span style={{ minWidth: 18, textAlign: "center", fontWeight: 800 }}>{medQty}</span>
                                <button className="qty-btn" onClick={() => changeQty(item.id, "medium", 1)}>+</button>
                              </>
                            ) : (
                              <button className="qty-btn med" onClick={() => changeQty(item.id, "medium", 1)}>+ ₹{item.mediumPrice}</button>
                            )}
                          </div>
                        )}
                        <div className="portion-group">
                          <span style={{ fontSize: 12, fontWeight: 700 }}>Full</span>
                          {fullQty > 0 ? (
                            <>
                              <button className="qty-btn" onClick={() => changeQty(item.id, "full", -1)}>−</button>
                              <span style={{ minWidth: 18, textAlign: "center", fontWeight: 800 }}>{fullQty}</span>
                              <button className="qty-btn" onClick={() => changeQty(item.id, "full", 1)}>+</button>
                            </>
                          ) : (
                            <button className="qty-btn full" onClick={() => changeQty(item.id, "full", 1)}>+ ₹{item.fullPrice}</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              const singleQty = cart[`${item.id}__single`] || 0;
              return (
                <div key={item.id} className="dish-card single-row">
                  <div>
                    <div style={{ fontSize: 12, color: "#64748b" }}>{item.category}</div>
                    <div className="dish-title-line">
                      <span style={{ fontSize: 16, fontWeight: 700 }}>{item.name}</span>
                      <FoodTypeMark type={resolveItemFoodType(item)} showText />
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#0f766e" }}>₹{item.fullPrice}</div>
                  </div>
                  {item.available && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {singleQty > 0 ? (
                        <>
                          <button className="qty-btn" onClick={() => changeQty(item.id, "single", -1)}>−</button>
                          <span style={{ minWidth: 18, textAlign: "center", fontWeight: 800 }}>{singleQty}</span>
                          <button className="qty-btn" onClick={() => changeQty(item.id, "single", 1)}>+</button>
                        </>
                      ) : (
                        <button className="qty-btn half" onClick={() => changeQty(item.id, "single", 1)}>+ Add</button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {currentTable && currentTable.orders.length > 0 && (
            <div className="box-card" style={{ marginTop: 18 }}>
              <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 8 }}>
                Table #{selectedTable} Current Orders &amp; Bill Entries
              </div>
              {[...currentTable.orders].reverse().map((o) => {
                const isRej = o.status === "rejected";
                return (
                  <div key={o.orderId} className="order-row" style={{ opacity: isRej ? 0.6 : 1 }}>
                    <div>
                      <div style={{ fontWeight: 700, textDecoration: isRej ? "line-through" : "none" }}>
                        {o.items.map(formatLine).join(", ")}
                      </div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>
                        {o.orderId} • {o.amount < 0 ? `-₹${Math.abs(o.amount)}` : `₹${o.amount}`} • {o.createdAt}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span className={`status-pill ${o.status}`}>{o.status}</span>
                      {!isRej && (
                        <button className="act b-rej" onClick={() => updateOrderStatus(o.orderId, "rejected")}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <div className="bottom-fixed-dock">
        <div className="cart-bar-dock">
          {cartStats.detailed.length > 0 && (
            <div className={`cart-items-list ${cartExpanded ? "expanded" : ""}`}>
              <div className="cart-items-hdr" onClick={() => setCartExpanded((prev) => !prev)}>
                <span>Table #{selectedTable} Items ({cartStats.count}) — Tap to {cartExpanded ? "Collapse" : "View / Edit"}</span>
                <button
                  type="button"
                  className="cart-clear-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCart({});
                    setCartExpanded(false);
                  }}
                >
                  Clear All
                </button>
              </div>
              <div className="cart-items-scroll">
                {cartStats.detailed.map((ci) => {
                  const portionLabel =
                    ci.portion === "half" ? " (Half)" : ci.portion === "medium" ? " (Med)" : ci.portion === "full" ? " (Full)" : "";
                  return (
                    <div key={ci.key} className="cart-line-row">
                      <div className="cart-line-info">
                        <span className="cart-line-name">
                          {ci.name}
                          {portionLabel}
                        </span>
                        <span className="cart-line-price">
                          ₹{ci.unitPrice} × {ci.qty} = <strong>₹{ci.lineTotal}</strong>
                        </span>
                      </div>
                      <div className="cart-line-ctrls">
                        <button type="button" className="c-qty-btn" onClick={() => changeQty(ci.dishId, ci.portion, -1)}>
                          −
                        </button>
                        <span className="c-qty-val">{ci.qty}</span>
                        <button type="button" className="c-qty-btn" onClick={() => changeQty(ci.dishId, ci.portion, 1)}>
                          +
                        </button>
                        <button
                          type="button"
                          className="c-del-btn"
                          title="Remove item"
                          onClick={() => changeQty(ci.dishId, ci.portion, -ci.qty)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="cart-action-row">
            <div style={{ fontSize: 13.5, fontWeight: 700 }}>
              Table #{selectedTable} • {cartStats.count} items • <span style={{ color: "#fbbf24" }}>₹{cartStats.total}</span>
            </div>
            <button
              className="btn btn-green"
              style={{ padding: "10px 16px", fontSize: 13.5 }}
              disabled={cartStats.count === 0 || submitting}
              onClick={bookTableOrder}
            >
              {submitting ? "Booking..." : `Book Table #${selectedTable} & Send Order`}
            </button>
          </div>
        </div>

        <Footer permanentBottom />
      </div>
    </div>
  );
}
