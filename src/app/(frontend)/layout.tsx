import Script from 'next/script'
import React from 'react'

import './styles.css'

// crt is off unless it was turned on; boot animation once per visit.
// runs before first paint so the page never flashes the wrong look.
const boot = `(() => {
  const root = document.documentElement;
  let on = false, booted = false;
  try {
    on = localStorage.getItem('crt') === 'on';
    booted = sessionStorage.getItem('booted') === '1';
    sessionStorage.setItem('booted', '1');
  } catch {}
  if (on) root.classList.add('crt');
  if (on && !booted) root.classList.add('boot');
  // decide on the shader version now, before the first paint, so a refresh never flashes the
  // plain page while crt.js loads (crt.js takes it back if webgl doesn't actually work)
  try {
    if (!/(^|[?&])crt=css\\b/.test(location.search) && document.createElement('canvas').getContext('webgl2')) {
      root.classList.add('gl');
    }
  } catch {}
})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the boot script adds classes to <html> before react hydrates
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        {children}
        <button className="toggle" id="toggle" type="button" aria-pressed="false">
          crt: off
        </button>
        <div className="fx" aria-hidden="true">
          <div className="roll" />
        </div>
        <canvas id="crt" aria-hidden="true" />
        <Script src="/crt.js" strategy="afterInteractive" />
      </body>
    </html>
  )
}
