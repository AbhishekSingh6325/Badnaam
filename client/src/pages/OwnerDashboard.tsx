import React, { useCallback, useEffect, useMemo, useState } from "react";
import BrandHeader, { FoodTypeMark } from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";
import { FinalBillLine, FoodType, GeoSettings, MenuItem, OrderLineItem, OrderStatus, SettledBill, TableState, WaiterSession } from "../types";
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
  const [menuSearch, setMenuSearch] = useState("");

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

  // Final Bill Modal & Receipt states
  const [billingTable, setBillingTable] = useState<TableState | null>(null);
  const [billDraftItems, setBillDraftItems] = useState<FinalBillLine[]>([]);
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [discountValue, setDiscountValue] = useState<string>("");
  const [paymentMode, setPaymentMode] = useState<string>("Cash");
  const [settlingBusy, setSettlingBusy] = useState<boolean>(false);
  const [receiptBill, setReceiptBill] = useState<SettledBill | null>(null);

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

  const filteredOwnerMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    if (!q) return menuList;
    return menuList.filter(
      (m) => m.name.toLowerCase().includes(q) || String(m.category || "").toLowerCase().includes(q)
    );
  }, [menuList, menuSearch]);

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

  function consolidateTableItems(t: TableState): FinalBillLine[] {
    const map = new Map<string, FinalBillLine>();
    for (const o of t.orders) {
      if (o.status === "rejected") continue;
      for (const it of o.items) {
        const portion = it.portion || "Single";
        const rate = Math.round(Number(it.price || 0));
        const qty = Number(it.qty || 1);
        const key = `${it.name}__${portion}__${rate}`;
        const prev = map.get(key);
        if (prev) {
          prev.qty += qty;
          prev.amount = prev.rate * prev.qty;
        } else {
          map.set(key, {
            name: it.name,
            portion,
            rate,
            qty,
            amount: rate * qty
          });
        }
      }
    }
    return Array.from(map.values());
  }

  async function rejectSingleItem(tableNo: number, item: FinalBillLine, rejectAll = false) {
    const label = formatItemTitle(item);
    const msg = rejectAll
      ? `Table #${tableNo} se "${label}" (x${item.qty}) poora reject karein?`
      : `Table #${tableNo} se "${label}" ki 1 qty kam/reject karein?`;
    if (!confirm(msg)) return;

    const res = await fetch(`/api/table/${tableNo}/reject-item`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        name: item.name,
        portion: item.portion,
        price: item.rate,
        rejectQty: 1,
        rejectAll
      })
    });
    if (res.status === 401) lockOwner();
  }

  function openBillModal(t: TableState) {
    const items = consolidateTableItems(t);
    setBillingTable(t);
    setBillDraftItems(items);
    setDiscountType("flat");
    setDiscountValue("");
    setPaymentMode("Cash");
  }

  function updateDraftRate(idx: number, rawVal: string) {
    const num = Math.max(0, Math.round(Number(rawVal || 0)));
    setBillDraftItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, rate: num, amount: num * row.qty } : row))
    );
  }

  function updateDraftQty(idx: number, rawVal: string) {
    const num = Math.max(0, Math.round(Number(rawVal || 0)));
    setBillDraftItems((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, qty: num, amount: row.rate * num } : row))
    );
  }

  const draftSubtotal = useMemo(
    () => billDraftItems.reduce((sum, it) => sum + Number(it.rate || 0) * Number(it.qty || 0), 0),
    [billDraftItems]
  );

  const draftDiscountAmount = useMemo(() => {
    const val = Math.max(0, Number(discountValue || 0));
    if (discountType === "percent") {
      return Math.min(draftSubtotal, Math.round((draftSubtotal * Math.min(100, val)) / 100));
    }
    return Math.min(draftSubtotal, Math.round(val));
  }, [discountType, discountValue, draftSubtotal]);

  const draftGrandTotal = Math.max(0, draftSubtotal - draftDiscountAmount);

  async function confirmSettleBill() {
    if (!billingTable || settlingBusy) return;
    setSettlingBusy(true);
    try {
      const res = await fetch(`/api/table/${billingTable.tableNo}/settle`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          items: billDraftItems.filter((i) => i.qty > 0),
          discountType,
          discountValue: Number(discountValue || 0),
          paymentMode
        })
      });
      if (res.status === 401) {
        lockOwner();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setBillingTable(null);
        if (data.bill && data.bill.total > 0) {
          setReceiptBill(data.bill);
        }
      }
    } finally {
      setSettlingBusy(false);
    }
  }

  function formatItemTitle(i: { name: string; portion?: string }): string {
    const showPortion = i.portion && i.portion !== "Single" && i.portion !== "Regular";
    return `${i.name}${showPortion ? ` (${i.portion})` : ""}`;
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

      {billingTable && (
        <div className="overlay" style={{ background: "rgba(15, 23, 42, 0.85)" }}>
          <div className="bill-modal-box">
            <div className="receipt-header">
              <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 0.6 }}>BADNAAM</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#d97706", textTransform: "uppercase" }}>
                Veg &amp; Non-Veg Restaurant • Final Bill Preview
              </div>
              <div style={{ fontSize: 12.5, color: "#475569", marginTop: 4 }}>
                Table #{billingTable.tableNo} • {new Date().toLocaleDateString("en-IN")} {new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
              </div>
            </div>

            {billDraftItems.length > 0 ? (
              <div style={{ maxHeight: 270, overflowY: "auto", marginTop: 10 }}>
                <table className="receipt-edit-table">
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left" }}>Item</th>
                      <th style={{ textAlign: "right", width: 78 }}>Rate (₹)</th>
                      <th style={{ textAlign: "center", width: 58 }}>Qty</th>
                      <th style={{ textAlign: "right", width: 72 }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billDraftItems.map((it, idx) => (
                      <tr key={`${it.name}-${it.portion}-${idx}`}>
                        <td style={{ textAlign: "left", fontWeight: 700, fontSize: 13 }}>{formatItemTitle(it)}</td>
                        <td style={{ textAlign: "right" }}>
                          <input
                            type="number"
                            min={0}
                            className="bill-num-inp"
                            value={it.rate}
                            onChange={(e) => updateDraftRate(idx, e.target.value)}
                          />
                        </td>
                        <td style={{ textAlign: "center" }}>
                          <input
                            type="number"
                            min={0}
                            className="bill-num-inp"
                            style={{ width: 48, textAlign: "center" }}
                            value={it.qty}
                            onChange={(e) => updateDraftQty(idx, e.target.value)}
                          />
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 800, color: "#0f172a" }}>
                          ₹{it.rate * it.qty}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: "14px 0", color: "#64748b", fontSize: 13 }}>
                No billable items on this table (₹0). Confirm to free Table #{billingTable.tableNo}.
              </div>
            )}

            <div className="bill-summary-box">
              <div className="bill-sum-row">
                <span>Subtotal</span>
                <strong>₹{draftSubtotal}</strong>
              </div>

              <div className="bill-sum-row" style={{ gap: 6, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700 }}>Discount</span>
                <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                  <select
                    className="bill-num-inp"
                    style={{ width: 64, padding: "5px 4px" }}
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as "flat" | "percent")}
                  >
                    <option value="flat">₹ Flat</option>
                    <option value="percent">% Off</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    placeholder="0"
                    className="bill-num-inp"
                    style={{ width: 76 }}
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                  />
                </div>
              </div>

              {draftDiscountAmount > 0 && (
                <div className="bill-sum-row" style={{ color: "#16a34a" }}>
                  <span>Discount Applied</span>
                  <strong>- ₹{draftDiscountAmount}</strong>
                </div>
              )}

              <div className="bill-sum-row" style={{ marginTop: 4 }}>
                <span style={{ fontWeight: 700 }}>Payment Mode</span>
                <select
                  className="bill-num-inp"
                  style={{ width: 110, padding: "5px 6px" }}
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI / QR</option>
                  <option value="Card">Card</option>
                </select>
              </div>

              <div className="bill-grand-row">
                <span>Grand Total</span>
                <span>₹{draftGrandTotal}</span>
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-dark"
                style={{ flex: 1 }}
                onClick={() => setBillingTable(null)}
                disabled={settlingBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-green"
                style={{ flex: 2, fontSize: 14 }}
                onClick={confirmSettleBill}
                disabled={settlingBusy}
              >
                {settlingBusy ? "Settling..." : `Confirm & Free Table #${billingTable.tableNo}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {receiptBill && (
        <div className="overlay" style={{ background: "rgba(15, 23, 42, 0.85)" }}>
          <div className="bill-modal-box printable-receipt">
            <div className="receipt-header">
              <div style={{ fontSize: 20, fontWeight: 900, letterSpacing: 0.8 }}>BADNAAM</div>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#b45309", textTransform: "uppercase" }}>
                Veg &amp; Non-Veg Restaurant
              </div>
              <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
                Bill No: <strong>{receiptBill.billId}</strong> • Table #{receiptBill.tableNo}
              </div>
              <div style={{ fontSize: 11.5, color: "#64748b" }}>
                {new Date(receiptBill.settledAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} • Paid via {receiptBill.paymentMode || "Cash"}
              </div>
            </div>

            <table className="receipt-edit-table" style={{ marginTop: 10 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Item</th>
                  <th style={{ textAlign: "right" }}>Rate</th>
                  <th style={{ textAlign: "center" }}>Qty</th>
                  <th style={{ textAlign: "right" }}>Amt</th>
                </tr>
              </thead>
              <tbody>
                {(receiptBill.items || []).map((it, i) => (
                  <tr key={i}>
                    <td style={{ textAlign: "left" }}>{formatItemTitle(it)}</td>
                    <td style={{ textAlign: "right" }}>₹{it.rate}</td>
                    <td style={{ textAlign: "center" }}>x{it.qty}</td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>₹{it.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="bill-summary-box">
              <div className="bill-sum-row">
                <span>Subtotal</span>
                <span>₹{receiptBill.subtotal ?? receiptBill.total}</span>
              </div>
              {Number(receiptBill.discountAmount || 0) > 0 && (
                <div className="bill-sum-row" style={{ color: "#16a34a" }}>
                  <span>Discount</span>
                  <span>- ₹{receiptBill.discountAmount}</span>
                </div>
              )}
              <div className="bill-grand-row">
                <span>NET PAID</span>
                <span>₹{receiptBill.total}</span>
              </div>
            </div>

            <div style={{ fontSize: 12, color: "#166534", fontWeight: 700, marginTop: 8 }}>
              ✓ Table #{receiptBill.tableNo} Settled &amp; Freed
            </div>

            <div className="no-print" style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button type="button" className="btn btn-dark" style={{ flex: 1 }} onClick={() => window.print()}>
                Print Bill
              </button>
              <button type="button" className="btn" style={{ flex: 1 }} onClick={() => setReceiptBill(null)}>
                Done
              </button>
            </div>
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

                    {(() => {
                      const itemRows = consolidateTableItems(t);
                      const activeOrders = t.orders.filter((o) => o.status !== "rejected");
                      const latestStatus = activeOrders.length > 0 ? activeOrders[activeOrders.length - 1].status : null;

                      if (itemRows.length === 0) {
                        return <div style={{ color: "#64748b", fontSize: 13 }}>No active orders</div>;
                      }

                      return (
                        <div>
                          <div className="item-bill-table-wrap">
                            <table className="item-bill-table">
                              <thead>
                                <tr>
                                  <th>Item</th>
                                  <th style={{ textAlign: "right" }}>Rate</th>
                                  <th style={{ textAlign: "center" }}>Qty</th>
                                  <th style={{ textAlign: "right" }}>Amt</th>
                                  <th style={{ textAlign: "center" }}>Reject</th>
                                </tr>
                              </thead>
                              <tbody>
                                {itemRows.map((row, rIdx) => (
                                  <tr key={`${row.name}-${row.portion}-${row.rate}-${rIdx}`}>
                                    <td className="ib-name">{formatItemTitle(row)}</td>
                                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>₹{row.rate}</td>
                                    <td style={{ textAlign: "center", fontWeight: 800 }}>x{row.qty}</td>
                                    <td style={{ textAlign: "right", fontWeight: 800, color: "#0f766e", whiteSpace: "nowrap" }}>
                                      ₹{row.amount}
                                    </td>
                                    <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>
                                      <div style={{ display: "inline-flex", gap: 3 }}>
                                        {row.qty > 1 && (
                                          <button
                                            type="button"
                                            className="ib-rej-btn"
                                            title="Reject 1 qty"
                                            onClick={() => rejectSingleItem(t.tableNo, row, false)}
                                          >
                                            -1
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="ib-rej-btn all"
                                          title="Reject item"
                                          onClick={() => rejectSingleItem(t.tableNo, row, true)}
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>

                          {activeOrders.length > 0 && (
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                              <span style={{ fontSize: 11.5, color: "#475569", fontWeight: 700 }}>
                                Status: <b style={{ color: "#0f172a" }}>{(latestStatus || "pending").toUpperCase()}</b>
                              </span>
                              <div style={{ display: "flex", gap: 5 }}>
                                <button
                                  type="button"
                                  className="act b-prep"
                                  style={{ padding: "5px 8px", fontSize: 11.5 }}
                                  onClick={() => {
                                    activeOrders.forEach((o) => setOrderStatus(t.tableNo, o.orderId, "preparing"));
                                  }}
                                >
                                  Preparing
                                </button>
                                <button
                                  type="button"
                                  className="act b-serv"
                                  style={{ padding: "5px 8px", fontSize: 11.5 }}
                                  onClick={() => {
                                    activeOrders.forEach((o) => setOrderStatus(t.tableNo, o.orderId, "served"));
                                  }}
                                >
                                  Served
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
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
                      onClick={() => openBillModal(t)}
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

            <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
                <input
                  className="inp"
                  style={{ flex: 1, width: "100%" }}
                  placeholder="Search menu dish or category..."
                  value={menuSearch}
                  onChange={(e) => setMenuSearch(e.target.value)}
                />
                {menuSearch && (
                  <button type="button" className="act b-rej" onClick={() => setMenuSearch("")}>
                    Clear
                  </button>
                )}
              </div>
              {filteredOwnerMenu.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: 13.5, padding: "8px 0" }}>
                  No matching dish found for "{menuSearch}".
                </div>
              ) : (
                filteredOwnerMenu.map((m) => {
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
              }))}
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
