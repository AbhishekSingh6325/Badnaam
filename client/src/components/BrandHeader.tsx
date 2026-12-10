import React from "react";

interface BrandHeaderProps {
  rightSlot?: React.ReactNode;
}

export function FoodTypeMark({ type, showText = false }: { type: "veg" | "nonveg"; showText?: boolean }) {
  const isVeg = type === "veg";
  return (
    <span className={`food-tag ${isVeg ? "veg" : "nonveg"}`} title={isVeg ? "Veg" : "Non-Veg"}>
      <span className={`dot-box ${isVeg ? "veg" : "nonveg"}`}>
        <span className="dot" />
      </span>
      {showText && <span className="food-tag-txt">{isVeg ? "Veg" : "Non-Veg"}</span>}
    </span>
  );
}

export default function BrandHeader({ rightSlot }: BrandHeaderProps) {
  return (
    <header className="topbar">
      <div className="brand-block">
        <div className="brand-title-row">
          <span className="brand-name">Badnaam</span>
          <span className="veg-nonveg-dots" aria-hidden="true">
            <span className="dot-box veg"><span className="dot" /></span>
            <span className="dot-box nonveg"><span className="dot" /></span>
          </span>
        </div>
        <div className="brand-subtitle">Veg &amp; Non-Veg Restaurant</div>
      </div>
      {rightSlot && <div className="hdr-actions">{rightSlot}</div>}
    </header>
  );
}
