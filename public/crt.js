// ryanlau(1): the crt. draws the (invisible) page into a texture and runs it through
// a shader, with a css-only fallback. loaded after the page is interactive.
;(() => {
  const $ = (s) => document.querySelector(s)
  const root = document.documentElement

  const toggle = $('#toggle')
  const screen = $('.screen')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const isOn = () => root.classList.contains('crt')
  const save = (on) => {
    try {
      localStorage.setItem('crt', on ? 'on' : 'off')
    } catch {}
  }

  // ------------------------------------------------------------------
  // real crt: draw the (invisible) page into a texture, run a shader over it.
  // ?crt=css shows the css-only version instead.
  // ------------------------------------------------------------------
  const VERT = `#version 300 es
    out vec2 vUv;
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      vUv = p;
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`

  // pass 1: the beam. reads the page one scanline at a time and excites the phosphor,
  // which keeps some of its previous glow (persistence).
  const FRAG_BEAM = `#version 300 es
    precision highp float;
    uniform sampler2D uText;
    uniform sampler2D uPrev;
    uniform vec2 uRes;
    uniform float uDpr;
    uniform float uTime;
    uniform float uMotion;
    uniform float uDecay;
    in vec2 vUv;
    out vec4 outColor;

    // barrel distortion: the screen pixel at uv shows the page at curve(uv)
    vec2 curve(vec2 uv) {
      uv = uv * 2.0 - 1.0;
      vec2 o = abs(uv.yx) / vec2(9.0, 7.0);
      uv += uv * o * o;
      return uv * 0.5 + 0.5;
    }
    // noise without sin(): the sin-based hash loses precision at large screen coordinates
    // on real gpus and turns into visible blotches in dark areas
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    // one scanline, in linear light. the line itself runs straight across the screen at a
    // fixed row (sx is screen x); what it shows is the curved picture of the page. it averages
    // the strip of the page the line covers, so thin strokes never fall between lines.
    float scanline(float row, float sx, float period) {
      vec2 p = curve(vec2(sx, (row + 0.5) * period / uRes.y));
      float dy = period / (3.0 * uRes.y);
      float dx = 0.6 * uDpr / uRes.x;
      float v = texture(uText, p - vec2(0.0, dy)).r * 0.2
              + texture(uText, p - vec2(dx, 0.0)).r * 0.15
              + texture(uText, p).r * 0.3
              + texture(uText, p + vec2(dx, 0.0)).r * 0.15
              + texture(uText, p + vec2(0.0, dy)).r * 0.2;
      return pow(v, 2.2);
    }
    // the beam's vertical profile: bright lines spread wider than dim ones. on low-density
    // screens the lines are coarse, so the beam is widened to keep the gaps soft.
    float beam(float level, float d) {
      float w = mix(0.26, 0.46, sqrt(level)) * mix(1.3, 1.0, clamp(uDpr - 1.0, 0.0, 1.0));
      return exp(-0.5 * d * d / (w * w));
    }

    void main() {
      // one scanline per css pixel, a whole number of device pixels, running straight across the
      // screen. if the lines followed the curve they'd tilt slightly towards the corners and beat
      // against the pixel grid into broad moire bands; only the picture they show is curved.
      float period = max(2.0, floor(uDpr + 0.5));
      float y = vUv.y * uRes.y / period;
      float row = floor(y);
      float f = y - row - 0.5;
      float x = vUv.x + (hash(vec2(row, floor(uTime * 24.0))) - 0.5) * 0.35 * uDpr / uRes.x * uMotion;
      float near = scanline(row, x, period);
      float next = scanline(row + (f < 0.0 ? -1.0 : 1.0), x, period);
      float e = near * beam(near, abs(f)) + next * beam(next, 1.0 - abs(f));
      // the glow is stored as its square root: an 8-bit buffer then keeps the detail in dark
      // tones instead of collapsing them into a few visible steps
      float prev = texture(uPrev, vUv).r;
      outColor = vec4(sqrt(max(e, prev * prev * uDecay)), 0.0, 0.0, 1.0);
    }`

  // pass 2: the glass. phosphor colour, halation, mask, vignette, reflection, noise.
  const FRAG_GLASS = `#version 300 es
    precision highp float;
    uniform sampler2D uPhosphor;
    uniform vec2 uRes;
    uniform float uDpr;
    uniform float uTime;
    uniform float uPower;
    uniform float uMotion;
    in vec2 vUv;
    out vec4 outColor;

    const vec3 GREEN = vec3(0.1, 1.0, 0.28); // p1-ish green, in linear light

    // noise without sin(): the sin-based hash loses precision at large screen coordinates
    // on real gpus and turns into visible blotches in dark areas
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      float t = uTime * uMotion;
      float period = max(2.0, floor(uDpr + 0.5));

      float e = texture(uPhosphor, vUv).r;
      e *= e; // stored as sqrt, see the beam pass

      // an energised but empty screen still glows faintly, in the same scanlines. like the
      // scanlines, the phosphor grid is locked to the device pixels so it can't form moire
      vec2 cell = gl_FragCoord.xy / period;
      float f = fract(cell.y) - 0.5;
      float idle = 0.0022 * exp(-0.5 * f * f / 0.1) * (0.7 + 0.6 * hash(floor(cell)));

      // the gaps between phosphor columns: plain to see in the empty glow, lighter over text
      // so they never chop letters apart
      float cx = fract(cell.x);
      float gapDepth = mix(0.5, 0.2, smoothstep(0.02, 0.3, e));
      float mask = mix(1.0 - gapDepth, 1.0, smoothstep(0.0, 0.3, cx) * smoothstep(1.0, 0.7, cx));

      float energy = (e * 2.2 + idle) * mask;

      // the refresh band rolling down, and a little mains flicker
      float band = exp(-pow((fract(t / 9.0) * 1.6 - 0.3 - (1.0 - vUv.y)) * 5.0, 2.0)) * uMotion;
      energy *= (1.0 + band * 0.22) * (1.0 - 0.02 * uMotion * (0.5 + 0.5 * sin(t * 113.0)));
      energy += band * 0.003;

      // very bright phosphor washes out towards white, with a soft shoulder
      vec3 col = GREEN * energy + vec3(0.5, 0.7, 0.55) * max(energy - 1.1, 0.0) * 0.35;
      col = 1.0 - exp(-col * 1.25);

      vec2 v = vUv - 0.5;
      col *= 1.0 - 0.55 * pow(dot(v, v) * 2.0, 1.3);
      col *= uPower;
      col = pow(col, vec3(1.0 / 2.2));

      // the glass itself: black is never quite black, it has grain and catches the room
      vec2 r = (vUv - vec2(0.1, 0.95)) * vec2(1.2, 2.0);
      float reflection = 0.03 * exp(-dot(r, r) * 2.5);
      float grain = (hash(gl_FragCoord.xy + fract(t * 7.0) * 91.0) - 0.5) * 0.025;
      col += (vec3(0.006, 0.009, 0.007) + vec3(reflection) * 0.8 + GREEN * grain) * uPower;

      // dither every channel by about one shade so dark gradients don't band on 8-bit screens
      vec3 dither = vec3(
        hash(gl_FragCoord.xy + 0.13) + hash(gl_FragCoord.xy + 7.31),
        hash(gl_FragCoord.xy + 3.71) + hash(gl_FragCoord.xy + 11.9),
        hash(gl_FragCoord.xy + 5.17) + hash(gl_FragCoord.xy + 17.3)
      ) - 1.0;
      outColor = vec4(col + dither / 255.0, 1.0);
    }`

  const createCrt = (canvas) => {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    })
    if (!gl) return null
    const shader = (type, src) => {
      const sh = gl.createShader(type)
      gl.shaderSource(sh, src)
      gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh))
      return sh
    }
    const program = (frag, names) => {
      const prog = gl.createProgram()
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT))
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag))
      gl.linkProgram(prog)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
      return { prog, u: Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)])) }
    }
    const beamPass = program(FRAG_BEAM, [
      'uText',
      'uPrev',
      'uRes',
      'uDpr',
      'uTime',
      'uMotion',
      'uDecay',
    ])
    const glassPass = program(FRAG_GLASS, [
      'uPhosphor',
      'uRes',
      'uDpr',
      'uTime',
      'uPower',
      'uMotion',
    ])
    gl.bindVertexArray(gl.createVertexArray())

    const texture = (mipmaps) => {
      const tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
      )
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return tex
    }
    const textTex = texture(false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    // the phosphor's glow lives in two framebuffers: read last frame's, write this frame's
    const phosphor = [0, 1].map(() => ({ tex: texture(false), fbo: gl.createFramebuffer() }))
    let readIdx = 0

    const page = document.createElement('canvas')
    const ctx = page.getContext('2d')
    const mask = document.createElement('canvas')
    const mctx = mask.getContext('2d')
    const sel = getSelection()
    let dpr = 1,
      runs = [],
      hover = null,
      focus = null
    let running = false,
      dirty = true,
      last = 0,
      lastDraw = 0,
      scrolledAt = -Infinity
    let power = 1,
      from = 1,
      to = 1,
      startedAt = 0,
      duration = 1,
      done = null
    const t0 = performance.now()

    const size = () => {
      // render at the screen's real density (phones are 3x), and at least 2x: on 1x screens the
      // browser scales it down, which keeps text smooth instead of chunky
      dpr = Math.min(Math.max(devicePixelRatio || 1, 2), 3)
      canvas.width = page.width = mask.width = Math.round(innerWidth * dpr)
      canvas.height = page.height = mask.height = Math.round(innerHeight * dpr)
      gl.viewport(0, 0, canvas.width, canvas.height)
      for (const p of phosphor) {
        gl.bindTexture(gl.TEXTURE_2D, p.tex)
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          canvas.width,
          canvas.height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        )
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.fbo)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.tex, 0)
        gl.clearColor(0, 0, 0, 1)
        gl.clear(gl.COLOR_BUFFER_BIT)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }

    // every visible character of the page, where the browser laid it out
    // the page's text as runs: stretches of one text node on one line, at the exact place the
    // browser laid them out. drawing whole runs, not letter by letter, lets the canvas space the
    // letters itself, exactly like the page (safari rounds each letter to a whole pixel otherwise)
    const collect = () => {
      runs = []
      const range = document.createRange()
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const ascent = new Map()
      for (let node; (node = walk.nextNode());) {
        const el = node.parentElement
        if (!el || el.closest('script, style, .fx')) continue
        const text = node.textContent
        if (!text.trim()) continue
        const cs = getComputedStyle(el)
        const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        if (!ascent.has(font)) {
          ctx.font = font
          const m = ctx.measureText('M')
          ascent.set(font, m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent * 1.2)
        }
        const link = el.closest('a, button')
        const fixed = !!el.closest('.toggle')
        const style = {
          font,
          ascent: ascent.get(font),
          link,
          fixed,
          bold: !!el.closest('b, h2'),
          dim: !!el.closest('.dim, .toggle'),
          under: !!el.closest('u, a'),
        }
        let run = null
        for (let i = 0; i < text.length; i++) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const r = range.getBoundingClientRect()
          if (!r.width) continue // collapsed whitespace
          const top = r.top + (fixed ? 0 : scrollY)
          if (!run || Math.abs(top - run.y) > 1) {
            run = { ...style, text: '', x: r.left, y: top, w: 0, h: r.height }
            runs.push(run)
          }
          run.text += text[i]
          run.w = r.right - run.x
        }
      }
      dirty = true
    }

    const paint = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, page.width, page.height)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.textBaseline = 'alphabetic'
      const active = hover || focus
      for (const run of runs) {
        const y = run.fixed ? run.y : run.y - scrollY
        if (y > innerHeight || y + run.h < 0) continue
        const inverse = run.link && run.link === active
        if (inverse) {
          ctx.fillStyle = 'rgb(225,225,225)'
          ctx.fillRect(run.x - 0.5, y, run.w + 1, run.h)
        }
        if (!run.text.trim()) continue
        const v = inverse ? 0 : run.bold ? 255 : run.dim ? 135 : 205
        ctx.fillStyle = `rgb(${v},${v},${v})`
        ctx.font = run.font
        ctx.fillText(run.text, run.x, y + run.ascent)
        if (run.under && !inverse) ctx.fillRect(run.x, y + run.ascent + 2, run.w, 1)
      }
      // the real text selection, drawn the way a terminal does: inverse video
      const rects = selectionRects()
      if (rects.length) {
        mctx.setTransform(1, 0, 0, 1, 0, 0)
        mctx.clearRect(0, 0, mask.width, mask.height)
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        mctx.fillStyle = 'rgb(215,215,215)'
        for (const r of rects) mctx.fillRect(r.left, r.top, r.width, r.height)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalCompositeOperation = 'difference'
        ctx.drawImage(mask, 0, 0)
        ctx.globalCompositeOperation = 'source-over'
      }
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, textTex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, page)
      dirty = false
    }

    const frame = (now) => {
      if (!running) return
      requestAnimationFrame(frame)
      const moving = !still.matches
      const powering = power !== to
      if (!moving && !dirty && !powering) return
      // idle: ~30fps is plenty for a crt. when the page changes (scroll, hover), draw right away
      if (moving && !dirty && now - last < 33) return
      last = now
      if (powering) {
        const k = Math.min(1, (now - startedAt) / (duration * 1000))
        power = from + (to - from) * k * k * (3 - 2 * k)
        if (k >= 1) {
          power = to
          const cb = done
          done = null
          cb?.()
          if (!running) return
        }
      }
      const dt = Math.min(now - (lastDraw || now), 100)
      lastDraw = now
      if (dirty) paint()
      const time = (now - t0) / 1000
      const read = phosphor[readIdx],
        write = phosphor[1 - readIdx]

      // beam -> phosphor (glow halves about every 40ms, like a medium-persistence green tube)
      gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo)
      gl.useProgram(beamPass.prog)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, textTex)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, read.tex)
      gl.uniform1i(beamPass.u.uText, 0)
      gl.uniform1i(beamPass.u.uPrev, 1)
      gl.uniform2f(beamPass.u.uRes, canvas.width, canvas.height)
      gl.uniform1f(beamPass.u.uDpr, dpr)
      gl.uniform1f(beamPass.u.uTime, time)
      gl.uniform1f(beamPass.u.uMotion, moving ? 1 : 0)
      // no afterglow while scrolling, or moving text leaves ghost copies behind
      const settled = now - scrolledAt > 250
      gl.uniform1f(beamPass.u.uDecay, moving && settled ? Math.pow(0.5, dt / 40) : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)

      // phosphor -> glass -> screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.useProgram(glassPass.prog)
      gl.bindTexture(gl.TEXTURE_2D, write.tex)
      gl.uniform1i(glassPass.u.uPhosphor, 1)
      gl.uniform2f(glassPass.u.uRes, canvas.width, canvas.height)
      gl.uniform1f(glassPass.u.uDpr, dpr)
      gl.uniform1f(glassPass.u.uTime, time)
      gl.uniform1f(glassPass.u.uPower, power)
      gl.uniform1f(glassPass.u.uMotion, moving ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      readIdx = 1 - readIdx
    }

    const animatePower = (target, seconds, then) => {
      from = power
      to = target
      startedAt = performance.now()
      duration = still.matches ? 0.0001 : seconds
      done = then
    }

    // selected text, as boxes around each selected run of characters
    const selectionRects = () => {
      const out = []
      for (let i = 0; i < sel.rangeCount; i++) {
        const range = sel.getRangeAt(i)
        if (range.collapsed) continue
        const common = range.commonAncestorContainer
        const nodes = common.nodeType === Node.TEXT_NODE ? [common] : []
        const walk = document.createTreeWalker(common, NodeFilter.SHOW_TEXT)
        for (let n; (n = walk.nextNode());) if (range.intersectsNode(n)) nodes.push(n)
        for (const n of nodes) {
          if (n.parentElement?.closest('script, style')) continue
          const r = document.createRange()
          r.setStart(n, n === range.startContainer ? range.startOffset : 0)
          r.setEnd(n, n === range.endContainer ? range.endOffset : n.length)
          for (const rect of r.getClientRects()) if (rect.width) out.push(rect)
        }
      }
      return out
    }

    // a point on the screen -> the point on the page the shader shows there
    const toPage = (cx, cy) => {
      let x = (cx / innerWidth) * 2 - 1,
        y = (1 - cy / innerHeight) * 2 - 1
      const ox = Math.abs(y) / 9.0,
        oy = Math.abs(x) / 7.0
      x += x * ox * ox
      y += y * oy * oy
      return [(x * 0.5 + 0.5) * innerWidth, (1 - (y * 0.5 + 0.5)) * innerHeight]
    }
    // look through the canvas at the hidden page underneath
    const through = (fn) => {
      canvas.style.pointerEvents = 'none'
      try {
        return fn()
      } finally {
        canvas.style.pointerEvents = ''
      }
    }
    const elementAt = (cx, cy) => {
      const [x, y] = toPage(cx, cy)
      return through(() => document.elementFromPoint(x, y))
    }
    const caretAt = (cx, cy) => {
      const [x, y] = toPage(cx, cy)
      return through(() => {
        if (document.caretPositionFromPoint) {
          const p = document.caretPositionFromPoint(x, y)
          return p && { node: p.offsetNode, offset: p.offset }
        }
        const r = document.caretRangeFromPoint?.(x, y)
        return r && { node: r.startContainer, offset: r.startOffset }
      })
    }

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return // a finger scrolling past isn't a hover
      const el = elementAt(e.clientX, e.clientY)
      const link = el?.closest('a, button') ?? null
      canvas.style.cursor = link ? 'pointer' : el?.closest('#man') ? 'text' : ''
      if (link !== hover) {
        hover = link
        dirty = true
      }
    })
    canvas.addEventListener('pointerleave', () => {
      if (hover) {
        hover = null
        dirty = true
      }
    })

    // selecting text: a real selection on the hidden page, steered through the curve
    let drag = null
    canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      const at = caretAt(e.clientX, e.clientY)
      drag = { x: e.clientX, y: e.clientY, down: true, moved: false, anchor: at }
      if (!at) {
        sel.removeAllRanges()
        return
      }
      if (e.detail >= 2 && sel.modify) {
        // double click selects a word, triple click the line
        const unit = e.detail === 2 ? 'word' : 'lineboundary'
        sel.collapse(at.node, at.offset)
        sel.modify('move', 'backward', unit)
        sel.modify('extend', 'forward', unit)
        drag.moved = true
        drag.down = false
        return
      }
      if (e.shiftKey && sel.rangeCount) {
        sel.extend(at.node, at.offset)
        drag.anchor = { node: sel.anchorNode, offset: sel.anchorOffset }
        drag.moved = true
      } else {
        sel.collapse(at.node, at.offset)
      }
    })
    addEventListener('mousemove', (e) => {
      if (!drag?.down || !drag.anchor) return
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return
      drag.moved = true
      const at = caretAt(e.clientX, e.clientY)
      if (at) sel.setBaseAndExtent(drag.anchor.node, drag.anchor.offset, at.node, at.offset)
    })
    addEventListener('mouseup', () => {
      if (drag) drag.down = false
    })
    canvas.addEventListener('click', (e) => {
      const selecting = drag?.moved
      drag = null
      if (selecting) return // that was a selection, not a click
      elementAt(e.clientX, e.clientY)?.closest('a, button')?.click()
    })
    document.addEventListener('selectionchange', () => {
      dirty = true
    })
    document.addEventListener('focusin', (e) => {
      focus = e.target.closest?.('a, button') ?? null
      dirty = true
    })
    document.addEventListener('focusout', () => {
      focus = null
      dirty = true
    })
    addEventListener(
      'scroll',
      () => {
        scrolledAt = performance.now()
        dirty = true
      },
      { passive: true },
    )
    let resizeTimer = 0
    addEventListener('resize', () => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (running) {
          size()
          collect()
        }
      }, 120)
    })
    still.addEventListener?.('change', () => {
      dirty = true
    })

    return {
      start(from0) {
        size()
        collect()
        power = from0 ? 0 : 1
        to = power
        running = true
        requestAnimationFrame(frame)
        if (from0) setTimeout(() => animatePower(1, 1.6), 250)
      },
      stop(then) {
        animatePower(0, 0.9, () => {
          running = false
          then?.()
        })
      },
      relayout() {
        if (running) collect()
      },
    }
  }

  let crt = null
  if (!/(^|[?&])crt=css\b/.test(location.search)) {
    try {
      crt = createCrt($('#crt'))
    } catch (err) {
      console.error(err)
    }
  }
  root.classList.toggle('gl', !!crt)

  // ------------------------------------------------------------------
  // the toggle
  // ------------------------------------------------------------------
  const label = () => {
    const on = isOn()
    toggle.textContent = `crt: ${on ? 'on' : 'off'}`
    toggle.setAttribute('aria-pressed', String(on))
    crt?.relayout()
  }
  // css-only version: power animations run on the page itself
  screen.addEventListener('animationend', () => {
    if (root.classList.contains('shutdown')) root.classList.remove('crt')
    root.classList.remove('boot', 'shutdown')
    label()
  })
  toggle.addEventListener('click', () => {
    const on = !isOn()
    save(on)
    if (crt) {
      if (on) {
        root.classList.add('crt')
        label()
        crt.start(true)
      } else {
        crt.stop(() => {
          root.classList.remove('crt')
          label()
        })
      }
      return
    }
    if (on) {
      root.classList.remove('shutdown')
      root.classList.add('crt', 'boot')
    } else if (still.matches) {
      root.classList.remove('crt')
    } else {
      root.classList.add('shutdown')
      return // label updates when the tube has gone dark
    }
    label()
  })
  label()
  if (crt && isOn()) {
    const boot = root.classList.contains('boot')
    root.classList.remove('boot')
    crt.start(boot)
    document.fonts?.ready.then(() => crt.relayout())
  }

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const line = parseFloat(getComputedStyle(document.body).lineHeight) || 20
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        scrollBy(0, line)
        break
      case 'k':
      case 'ArrowUp':
        scrollBy(0, -line)
        break
      case ' ':
        if (document.activeElement === toggle) return // space presses the button
      case 'f':
        scrollBy(0, innerHeight * 0.9)
        break
      case 'b':
        scrollBy(0, -innerHeight * 0.9)
        break
      case 'g':
        scrollTo(0, 0)
        break
      case 'G':
        scrollTo(0, document.documentElement.scrollHeight)
        break
      default:
        return
    }
    e.preventDefault()
  })
})()
