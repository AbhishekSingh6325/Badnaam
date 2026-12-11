import React, { useCallback, useEffect, useMemo, useState } from "react";
import BrandHeader, { FoodTypeMark } from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";
import { FoodType, GeoSettings, MenuItem, OrderLineItem, PortionKey, TableState } from "../types";

const DEVICE_KEY = "qr_pos_device_token";

function getOrCreateDeviceToken(): string {
  let token = localStorage.getItem(DEVICE_KEY);
  if (!token) {
    token = `DEV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(DEVICE_KEY, token);
  }
  return token;
}

export function resolveItemFoodType(item: MenuItem): FoodType {
  if (item.foodType === "nonveg" || item.foodType === "veg") return item.foodType;
  const lower = String(item.name || "").toLowerCase();
  const nonVegWords = ["chicken", "mutton", "fish", "prawn", "egg", "keema", "kebab", "seekh"];
  return nonVegWords.some((w) => lower.includes(w)) ? "nonveg" : "veg";
}

export default function MenuPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const tableNo = useMemo(() => {
    const raw = Number(params.get("table"));
    return raw >= 1 && raw <= 100 ? raw : 1;
  }, [params]);

  const deviceToken = useMemo(() => getOrCreateDeviceToken(), []);
  const sessionKey = `qr_pos_session_t${tableNo}`;
  const timedOutKey = `qr_pos_timed_out_t${tableNo}`;

  const [sessionId, setSessionId] = useState<string>(() => localStorage.getItem(sessionKey) || "");
  const [isTimedOut, setIsTimedOut] = useState<boolean>(() => localStorage.getItem(timedOutKey) === "1");
  const [timeoutBillTotal, setTimeoutBillTotal] = useState<number | null>(null);

  const [showPinModal, setShowPinModal] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [activePin, setActivePin] = useState<string | null>(null);

  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [showVeg, setShowVeg] = useState(true);
  const [showNonVeg, setShowNonVeg] = useState(true);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [tableData, setTableData] = useState<TableState | null>(null);

  const [geoInfo, setGeoInfo] = useState<GeoSettings>({ enabled: true, configured: false, maxDistanceMeters: 50 });
  const [locError, setLocError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cartExpanded, setCartExpanded] = useState(false);

  const triggerTimeout = useCallback(
    (billTotal: number | null = null) => {
      setIsTimedOut(true);
      setTimeoutBillTotal(billTotal);
      localStorage.setItem(timedOutKey, "1");
      localStorage.removeItem(sessionKey);
      setSessionId("");
      setActivePin(null);
      setShowPinModal(false);
      setCart({});
    },
    [sessionKey, timedOutKey]
  );

  const requestAccess = useCallback(
    async (enteredPin = "", isScan = false) => {
      const res = await fetch(`/api/tables/${tableNo}/access`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pin: enteredPin,
          sessionId: isScan ? "" : localStorage.getItem(sessionKey) || "",
          deviceToken,
          fromQrScan: isScan
        })
      });
      const data = await res.json();

      if (res.status === 440 || data.sessionTimedOut) {
        triggerTimeout();
        return;
      }

      if (res.ok && data.verified) {
        localStorage.removeItem(timedOutKey);
        setIsTimedOut(false);
        setSessionId(data.sessionId);
        localStorage.setItem(sessionKey, data.sessionId);
        setActivePin(data.pin);
        setShowPinModal(false);
        setPinError("");
        setTableData(data.table);
      } else {
        localStorage.removeItem(sessionKey);
        setSessionId("");
        setActivePin(null);
        setShowPinModal(true);
        setPinError(enteredPin ? data.error || "Galat PIN" : "");
      }
    },
    [deviceToken, sessionKey, tableNo, timedOutKey, triggerTimeout]
  );

  useEffect(() => {
    const isFreshScan = params.get("scan") === "1";
    if (isFreshScan) {
      localStorage.removeItem(timedOutKey);
      localStorage.removeItem(sessionKey);
      setIsTimedOut(false);
      setSessionId("");
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("scan");
        window.history.replaceState({}, "", cleanUrl.toString());
      } catch {
        // ignore
      }
    }

    Promise.all([fetch("/api/menu"), fetch("/api/categories"), fetch("/api/geo")]).then(async ([mRes, cRes, gRes]) => {
      if (mRes.ok) setMenu(await mRes.json());
      if (cRes.ok) setCategories(await cRes.json());
      if (gRes.ok) setGeoInfo(await gRes.json());
    });

    if (localStorage.getItem(timedOutKey) === "1" && !isFreshScan) {
      triggerTimeout();
      return;
    }

    requestAccess("", isFreshScan);
  }, [params, requestAccess, sessionKey, timedOutKey, triggerTimeout]);

  useEffect(() => {
    const onMenu = (updated: MenuItem[]) => setMenu(updated);
    const onCats = (updated: string[]) => setCategories(updated);
    const onGeo = (g: GeoSettings) => setGeoInfo(g);
    const onNewOrder = ({ table }: { table: TableState }) => {
      if (table && table.tableNo === tableNo && table.sessionId === sessionId) setTableData(table);
    };
    const onTableUpdated = (table: TableState) => {
      if (!table || table.tableNo !== tableNo) return;
      if (!table.pinActive && sessionId) {
        triggerTimeout();
        return;
      }
      if (table.sessionId === sessionId) setTableData(table);
    };
    const onSessionTimedOut = (payload: { tableNo: number; expiredSessionId: string | null; expiredDeviceToken: string | null; billTotal: number }) => {
      if (payload.tableNo !== tableNo) return;
      const matchesMe =
        (payload.expiredDeviceToken && payload.expiredDeviceToken === deviceToken) ||
        (sessionId && payload.expiredSessionId && sessionId === payload.expiredSessionId);
      if (matchesMe) triggerTimeout(payload.billTotal);
    };

    socket.on("menuUpdated", onMenu);
    socket.on("categoriesUpdated", onCats);
    socket.on("geoUpdated", onGeo);
    socket.on("newOrder", onNewOrder);
    socket.on("tableUpdated", onTableUpdated);
    socket.on("sessionTimedOut", onSessionTimedOut);

    return () => {
      socket.off("menuUpdated", onMenu);
      socket.off("categoriesUpdated", onCats);
      socket.off("geoUpdated", onGeo);
      socket.off("newOrder", onNewOrder);
      socket.off("tableUpdated", onTableUpdated);
      socket.off("sessionTimedOut", onSessionTimedOut);
    };
  }, [deviceToken, sessionId, tableNo, triggerTimeout]);

  const allCategories = useMemo(
    () => ["All", ...new Set([...categories, ...menu.map((m) => m.category).filter(Boolean)])],
    [categories, menu]
  );

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((m) => {
      const catOk = selectedCategory === "All" || m.category === selectedCategory;
      const searchOk = !q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      const isNonVeg = resolveItemFoodType(m) === "nonveg";
      const dietOk = (isNonVeg && showNonVeg) || (!isNonVeg && showVeg);
      return catOk && searchOk && dietOk;
    });
  }, [menu, search, selectedCategory, showVeg, showNonVeg]);

  function changeQty(dishId: number, portion: PortionKey, delta: number) {
    if (isTimedOut) {
      triggerTimeout();
      return;
    }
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

  function getGps(): Promise<{ lat: number; lng: number } | { error: string }> {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve({ error: "GPS supported nahi hai." });
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve({ error: "Location permission allow karein." }),
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }

  async function placeOrder() {
    if (isTimedOut || cartStats.payload.length === 0 || submitting) return;
    setSubmitting(true);

    try {
      let locationPayload: { lat: number; lng: number } | null = null;
      if (geoInfo.enabled && geoInfo.configured) {
        const pos = await getGps();
        if ("error" in pos) {
          setLocError(pos.error);
          alert(pos.error);
          return;
        }
        locationPayload = pos;
      }

      const res = await fetch("/api/order", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-token": deviceToken },
        body: JSON.stringify({ tableNo, items: cartStats.payload, sessionId, deviceToken, location: locationPayload })
      });
      const data = await res.json();

      if (res.status === 440 || res.status === 401 || data.sessionTimedOut || data.sessionExpired) {
        triggerTimeout();
        return;
      }

      if (res.ok && data.success) {
        setLocError("");
        setCart({});
        const tRes = await fetch(`/api/tables/${tableNo}`, {
          headers: { "x-session-id": sessionId, "x-device-token": deviceToken }
        });
        if (tRes.ok) setTableData(await tRes.json());
      } else {
        const msg = data.error || "Could not place order";
        if (res.status === 403) setLocError(msg);
        alert(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  function formatLine(item: OrderLineItem): string {
    const showPortion = item.portion && item.portion !== "Single" && item.portion !== "Regular";
    return `${item.name}${showPortion ? ` (${item.portion})` : ""} x${item.qty}`;
  }

  const activeOrders = useMemo(() => (tableData?.orders || []).filter((o) => o.status !== "rejected"), [tableData]);

  return (
    <div className="app-shell">
      {isTimedOut && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", textTransform: "uppercase", letterSpacing: 0.6 }}>
              Badnaam • Veg &amp; Non-Veg Restaurant
            </div>
            <div style={{ fontSize: 38, marginTop: 10, lineHeight: 1 }}>🙏</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 8, color: "#0f172a" }}>
              Thank You for Dining With Us!
            </div>
            <div style={{ fontSize: 14.5, color: "#475569", margin: "10px 0 16px", lineHeight: 1.55 }}>
              {timeoutBillTotal && timeoutBillTotal > 0
                ? `Your bill of ₹${timeoutBillTotal} has been settled. We hope you enjoyed your meal. Please visit us again soon!`
                : "We hope you enjoyed your time at Badnaam. Please visit us again soon!"}
            </div>
            <div style={{ background: "#fefce8", border: "1px dashed #f59e0b", borderRadius: 10, padding: 11, fontSize: 12.5, fontWeight: 700, color: "#92400e" }}>
              To place a new order, kindly scan the QR code on Table #{tableNo}.
            </div>
          </div>
        </div>
      )}

      {showPinModal && !isTimedOut && (
        <div className="overlay">
          <div className="modal-box">
            <div style={{ fontSize: 12, fontWeight: 800, color: "#d97706", textTransform: "uppercase" }}>Badnaam • Veg &amp; Non-Veg Restaurant</div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>Table #{tableNo} PIN Required</div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (pinInput.trim()) {
                  requestAccess(pinInput.trim(), false);
                  setPinInput("");
                }
              }}
            >
              <input className="pin-input" type="tel" maxLength={4} inputMode="numeric" placeholder="••••" value={pinInput} onChange={(e) => setPinInput(e.target.value)} required />
              <button className="btn" style={{ width: "100%", padding: 13, fontSize: 16 }} type="submit">Unlock Table Menu</button>
            </form>
            <div className="pin-err">{pinError}</div>
          </div>
        </div>
      )}

      <BrandHeader
        rightSlot={
          <div className="hdr-table-stack">
            <span className="table-badge">Table #{tableNo}</span>
            {activePin && <span className="pin-pill">PIN: {activePin}</span>}
          </div>
        }
      />

      <main className="app-main">
        <div className="container-narrow">
          {activePin && (
            <div className="pin-notice">
              Table #{tableNo} PIN: <strong>{activePin}</strong>
            </div>
          )}

          {locError && <div className="loc-alert">{locError}</div>}

          {activeOrders.length > 0 && (
            <div className="active-banner">
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, color: "#92400e" }}>
                <span>{activeOrders.length} Active Order(s)</span>
                <span>₹{tableData?.total || 0}</span>
              </div>
              <div style={{ fontSize: 13, color: "#78350f", marginTop: 4 }}>
                {[...activeOrders].reverse().map((o) => `${o.orderId}: ${o.status.toUpperCase()}`).join(" • ")}
              </div>
            </div>
          )}

          <input className="inp" style={{ width: "100%", marginBottom: 10 }} placeholder="Search dish..." value={search} onChange={(e) => setSearch(e.target.value)} />

          <div className="diet-filter-bar">
            <label className={`diet-check ${showVeg ? "veg-active" : ""}`}>
              <input type="checkbox" checked={showVeg} onChange={(e) => setShowVeg(e.target.checked)} />
              <FoodTypeMark type="veg" showText />
            </label>
            <label className={`diet-check ${showNonVeg ? "nonveg-active" : ""}`}>
              <input type="checkbox" checked={showNonVeg} onChange={(e) => setShowNonVeg(e.target.checked)} />
              <FoodTypeMark type="nonveg" showText />
            </label>
          </div>

          <div className="cats">
            {allCategories.map((c) => (
              <button key={c} className={`cat-btn ${selectedCategory === c ? "active" : ""}`} onClick={() => setSelectedCategory(c)}>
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
                        <span style={{ fontSize: 17, fontWeight: 700 }}>{item.name}</span>
                        <FoodTypeMark type={resolveItemFoodType(item)} showText />
                      </div>
                      <div className="price-tags">
                        {showHalf && <span className="price-chip">Half: ₹{item.halfPrice}</span>}
                        {showMed && <span className="price-chip">Medium: ₹{item.mediumPrice}</span>}
                        <span className="price-chip">Full: ₹{item.fullPrice}</span>
                      </div>
                      {!item.available && <div style={{ fontSize: 12, color: "#dc2626", fontWeight: 600 }}>Out of Stock</div>}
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
                      <span style={{ fontSize: 17, fontWeight: 700 }}>{item.name}</span>
                      <FoodTypeMark type={resolveItemFoodType(item)} showText />
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 800, color: "#0f766e" }}>₹{item.fullPrice}</div>
                    {!item.available && <div style={{ fontSize: 12, color: "#dc2626", fontWeight: 600 }}>Out of Stock</div>}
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

          <div className="box-card" style={{ marginTop: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 16 }}>Table Orders</span>
              <span style={{ fontWeight: 800, color: "#0f766e" }}>Running Bill: ₹{tableData?.total || 0}</span>
            </div>
            {!tableData?.orders || tableData.orders.length === 0 ? (
              <div style={{ color: "#64748b", fontSize: 14 }}>No orders placed yet.</div>
            ) : (
              [...tableData.orders].reverse().map((order) => {
                const isRej = order.status === "rejected";
                return (
                  <div key={order.orderId} className="order-row" style={{ opacity: isRej ? 0.65 : 1 }}>
                    <div>
                      <div style={{ fontWeight: 700, textDecoration: isRej ? "line-through" : "none" }}>{order.items.map(formatLine).join(", ")}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{order.orderId} • ₹{order.amount} • {order.createdAt}</div>
                    </div>
                    <span className={`status-pill ${order.status}`}>{order.status}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </main>

      <div className="bottom-fixed-dock">
        <div className="cart-bar-dock">
          {cartStats.detailed.length > 0 && (
            <div className={`cart-items-list ${cartExpanded ? "expanded" : ""}`}>
              <div className="cart-items-hdr" onClick={() => setCartExpanded((prev) => !prev)}>
                <span>Selected Items ({cartStats.count}) — Tap to {cartExpanded ? "Collapse" : "View / Edit"}</span>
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
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {cartStats.count} items • <span style={{ color: "#fbbf24" }}>₹{cartStats.total}</span>
            </div>
            <button
              className="btn btn-green"
              style={{ padding: "10px 18px", fontSize: 14 }}
              disabled={cartStats.count === 0 || isTimedOut || submitting}
              onClick={placeOrder}
            >
              {submitting ? "Sending..." : "Place Order"}
            </button>
          </div>
        </div>

        <Footer permanentBottom />
      </div>
    </div>
  );
}
