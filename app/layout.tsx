import type { Metadata, Viewport } from "next";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/800.css";
import "./demo.css";
import "./app.css";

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
  themeColor: "#f6f4ef",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU">
      <body>
        <main className="wrap">{children}</main>
      </body>
    </html>
  );
}
