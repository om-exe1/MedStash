import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

interface ReservationQrCodeProps {
  value: string;
  size?: number;
  label?: string;
}

export const ReservationQrCode: React.FC<ReservationQrCodeProps> = ({
  value,
  size = 156,
  label = "Reservation Pickup QR Code",
}) => {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: {
        dark: "#0B1F3A",
        light: "#FFFFFF",
      },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl(null);
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="mx-auto rounded-xl bg-white/90 border border-slate-200 flex items-center justify-center text-[11px] font-semibold text-slate-500 animate-pulse"
      >
        Generating QR...
      </div>
    );
  }

  return (
    <div className="inline-block bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
      <img
        src={dataUrl}
        alt={label}
        width={size}
        height={size}
        style={{ imageRendering: "pixelated" }}
        className="block rounded-lg"
      />
    </div>
  );
};
