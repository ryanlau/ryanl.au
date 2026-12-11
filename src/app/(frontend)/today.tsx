// today's date on the visitor's own clock. the page is pre-rendered and can't know it, so the
// script fills it in while the browser is still parsing, before the first paint: no blank, no
// flash. suppressHydrationWarning tells react to keep the text it finds there.
const fill = `document.getElementById('today').textContent = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })`

export const Today = () => (
  <>
    <span id="today" suppressHydrationWarning>
      {''}
    </span>
    <script dangerouslySetInnerHTML={{ __html: fill }} />
  </>
)
