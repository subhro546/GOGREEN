import type { Metadata } from "next";
import { Inter, Playfair_Display, Geist, Carrois_Gothic_SC } from "next/font/google";
import Script from "next/script";
import { Suspense } from "react";
import "./globals.css";
import { Providers } from "../../components/Providers";
import AnnouncementTicker from "../../components/AnnouncementTicker";
import TopBar from "../../components/TopBar";
import NavigationProgress from "../../components/NavigationProgress";
import DeferredGlobalWidgets from "../../components/DeferredGlobalWidgets";
import LoginPromptModal from "../../components/LoginPromptModal";
import { MetaPixelRouteTracker } from "../../components/MetaPixelTracker";
import { META_PIXEL_ID } from "../lib/metaPixel";
import { cn } from "@/lib/utils";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  display: "swap",
});

const carroisGothic = Carrois_Gothic_SC({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

export const metadata: Metadata = {
  title: "GOGREEN Nursery - Premium Plants for Your Home",
  description: "Shop beautiful, premium plants and gardening accessories at GOGREEN Nursery. Elevate your space with nature.",
  icons: {
    icon: [
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
      <body
        className={`${inter.variable} ${playfair.variable} ${carroisGothic.variable} antialiased min-h-screen flex flex-col relative`}
      >
        {/* Meta Pixel Code — deferred until browser idle to protect TBT */}
        <Script id="meta-pixel" strategy="lazyOnload">
          {`!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${META_PIXEL_ID}');
fbq('track', 'PageView');`}
        </Script>
        <noscript
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `<img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1" alt="" />`,
          }}
        />
        <Providers>
          <DeferredGlobalWidgets />
          <LoginPromptModal />
          <Suspense fallback={null}>
            <NavigationProgress />
            <MetaPixelRouteTracker />
          </Suspense>
          <AnnouncementTicker />
          <TopBar />
          <div className="relative z-10 flex flex-col min-h-screen">
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
