import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree";
import "./demo.css";
import "./app.css";
import "./look.css";

export const metadata: Metadata = {
  title: "Host Tracker",
  description: "Bookings, cleans and costs for your short-stay properties.",
  robots: { index: false },
  appleWebApp: { capable: true, title: "Host Tracker", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fbfaf7",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU">
      <body>
        {children}
      </body>
    </html>
  );
}
