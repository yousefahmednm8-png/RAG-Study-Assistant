import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { PreferencesProvider } from "@/components/preferences-provider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  weight: ["400", "500"],
  style: ["normal", "italic"],
});

const antiFlash = `
(function(){try{
  var t=localStorage.getItem('rag-theme');
  var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  var r=document.documentElement;
  r.classList.toggle('dark',d);
  r.classList.toggle('light',!d);
  r.style.colorScheme=d?'dark':'light';
  var l=localStorage.getItem('rag-lang');
  if(l==='ar'){r.lang='ar';r.dir='rtl';}
  else{r.lang='en';r.dir='ltr';}
  r.classList.add('js');
}catch(e){}})();
`;

export const metadata: Metadata = {
  title: "Study Desk — RAG Study Assistant",
  description: "Ask questions about your study documents and read answers grounded in cited sources.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: antiFlash }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <PreferencesProvider>{children}</PreferencesProvider>
      </body>
    </html>
  );
}
