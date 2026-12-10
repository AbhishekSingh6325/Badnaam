import React, { useEffect, useState } from "react";
import BrandHeader from "../components/BrandHeader";
import Footer from "../components/Footer";
import { socket } from "../socket";

export default function QrSheetPage() {
  const [baseUrl, setBaseUrl] = useState<string>(() => window.location.origin);
  const [tableCount, setTableCount] = useState<number>(6);

  useEffect(() => {
    fetch("/api/network-info")
      .then((r) => r.json())
      .then((data) => {
        if (data?.suggestedBaseUrl && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")) {
          setBaseUrl(data.suggestedBaseUrl);
        }
      })
      .catch(() => {});

    fetch("/api/table-count")
      .then((r) => r.json())
      .then((d) => {
        if (d?.tableCount) setTableCount(Number(d.tableCount));
      })
      .catch(() => {});

    const onCount = (p: { tableCount: number }) => {
      if (p?.tableCount) setTableCount(Number(p.tableCount));
    };
    socket.on("tableCountUpdated", onCount);
    return () => {
      socket.off("tableCountUpdated", onCount);
    };
  }, []);

  const cleanBase = baseUrl.trim().replace(/\/$/, "");
  const waiterUrl = `${cleanBase}/?view=waiter&scan=1`;
  const waiterQrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(waiterUrl)}`;
  const tableNumbers = Array.from({ length: tableCount }, (_, idx) => idx + 1);

  return (
    <div className="app-shell">
      <div className="no-print">
        <BrandHeader rightSlot={<button className="btn btn-green" onClick={() => window.print()}>Print QR Cards</button>} />
      </div>

      <main className="app-main">
        <div style={{ maxWidth: 960, margin: "0 auto", padding: 20 }}>
          <div className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <strong>Base URL:</strong>
              <input className="inp" style={{ minWidth: 260 }} value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
            </div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#0f766e" }}>
              Total Active Tables: {tableCount}
            </div>
          </div>

          <div className="no-print box-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16, borderLeft: "5px solid #0f766e", marginBottom: 20 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#0f766e", textTransform: "uppercase" }}>
                For Staff / Waiter Mobile Only
              </div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
                Waiter Mobile Order Pad (Alag Link)
              </div>
              <div style={{ fontSize: 13.5, color: "#475569", marginTop: 4, lineHeight: 1.5 }}>
                Har waiter jab apne mobile se yeh QR scan karega, <strong>har waiter ke liye alag-alag naya 4-digit PIN generate hokar Owner Dashboard par dikhega</strong> (Waiter #1, Waiter #2...). Owner har waiter ko uska PIN batayega.
              </div>
              <div style={{ marginTop: 8, fontSize: 13, fontWeight: 800, color: "#1d4ed8", wordBreak: "break-all" }}>
                {waiterUrl}
              </div>
            </div>
            <div style={{ textAlign: "center" }}>
              <img src={waiterQrSrc} alt="Waiter Mobile QR" style={{ width: 130, height: 130, border: "1px solid #cbd5e1", borderRadius: 8, padding: 4, background: "#fff" }} />
              <div style={{ fontSize: 11, fontWeight: 700, color: "#475569", marginTop: 4 }}>Scan on Waiter Phone</div>
            </div>
          </div>

          <div className="qr-grid">
            {tableNumbers.map((tableNo) => {
              const target = `${cleanBase}/?view=menu&table=${tableNo}&scan=1`;
              const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(target)}`;
              return (
                <div key={tableNo} className="qr-card">
                  <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 0.5, textTransform: "uppercase" }}>BADNAAM</div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#b45309", marginBottom: 6 }}>Veg &amp; Non-Veg Restaurant</div>
                  <h2 style={{ margin: "0 0 4px", fontSize: 21 }}>TABLE #{tableNo}</h2>
                  <img src={qrSrc} alt={`Table ${tableNo} QR`} style={{ width: 185, height: 185, margin: "8px 0" }} />
                  <div style={{ fontSize: 11, color: "#475569", wordBreak: "break-all" }}>{target}</div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      <div className="no-print"><Footer /></div>
    </div>
  );
}
