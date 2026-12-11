import React from "react";

interface FooterProps {
  withCartOffset?: boolean;
  permanentBottom?: boolean;
}

export default function Footer({ withCartOffset = false, permanentBottom = false }: FooterProps) {
  return (
    <footer className={`site-footer ${withCartOffset ? "with-cart" : ""} ${permanentBottom ? "permanent-bottom" : ""}`}>
      <div className="footer-inner">
        <span>
          Developed by <strong>Abhigraphics &amp; IT</strong>
        </span>
        <span className="footer-sep">•</span>
        <a className="footer-phone" href="tel:8858115318">
          Contact: 8858115318
        </a>
      </div>
    </footer>
  );
}
