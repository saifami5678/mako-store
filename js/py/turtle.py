"""Turtle graphics on a web canvas. Written for Mako Store, with the same names as Python's own turtle module."""
import math, sys, time
import js
from pyodide.ffi import create_proxy, run_sync
import _mako, _turns
from _mako import breathe, pause
from _turns import Later


class TurtleGraphicsError(Exception): pass
class Terminator(Exception): pass


class Vec2D(tuple):
    def __new__(cls, x, y): return tuple.__new__(cls, (x, y))
    def __add__(self, o): return Vec2D(self[0] + o[0], self[1] + o[1])
    def __sub__(self, o): return Vec2D(self[0] - o[0], self[1] - o[1])
    def __mul__(self, o): return self[0] * o[0] + self[1] * o[1] if isinstance(o, Vec2D) else Vec2D(self[0] * o, self[1] * o)
    def __rmul__(self, o): return Vec2D(self[0] * o, self[1] * o)
    def __neg__(self): return Vec2D(-self[0], -self[1])
    def __abs__(self): return math.hypot(*self)
    def rotate(self, a): a = math.radians(a); c, s = math.cos(a), math.sin(a); return Vec2D(self[0] * c - self[1] * s, self[0] * s + self[1] * c)
    def __repr__(self): return '(%.2f,%.2f)' % self


_SHAPES = {
    'classic': ((0, 0), (-5, -9), (0, -7), (5, -9)), 'arrow': ((-10, 0), (10, 0), (0, 10)), 'square': ((10, -10), (10, 10), (-10, 10), (-10, -10)), 'triangle': ((10, -5.77), (0, 11.55), (-10, -5.77)), 'blank': ((0, 0),),
    'circle': tuple((10 * math.cos(i * math.pi / 12), 10 * math.sin(i * math.pi / 12)) for i in range(24)),
    'turtle': ((0, 16), (-2, 14), (-1, 10), (-4, 7), (-7, 9), (-9, 8), (-6, 5), (-7, 1), (-5, -3), (-8, -6), (-6, -8), (-4, -5), (0, -7), (4, -5), (6, -8), (8, -6), (5, -3), (7, 1), (6, 5), (9, 8), (7, 9), (4, 7), (1, 10), (2, 14)),
}
_KEYS = {'ArrowUp': 'Up', 'ArrowDown': 'Down', 'ArrowLeft': 'Left', 'ArrowRight': 'Right', ' ': 'space', 'Enter': 'Return', 'Backspace': 'BackSpace', 'PageUp': 'Prior', 'PageDown': 'Next', 'Shift': 'Shift_L', 'Control': 'Control_L', 'Alt': 'Alt_L', ',': 'comma', '.': 'period', '-': 'minus', '+': 'plus', '=': 'equal', '/': 'slash', '*': 'asterisk', ';': 'semicolon', "'": 'apostrophe', '[': 'bracketleft', ']': 'bracketright'}


class _Screen:
    def __init__(self):
        self._canvas = js.document.getElementById('canvas'); self._ctx = self._canvas.getContext('2d')
        self._paper = js.document.createElement('canvas'); self._pc = self._paper.getContext('2d')
        self._turtles, self._timers, self._events, self._images, self._keys, self._clicks = [], [], [], {}, {}, {}
        self._w, self._h, self._bg, self._pic, self._mode, self._cm = 800, 640, '#ffffff', None, 'standard', 1.0
        self._trace, self._count, self._delay, self._seq, self._open, self._shown, self._busy, self._drawn = 1, 0, 10, 0, True, False, False, 0
        self._shapes, self._world, self._drag, self._sc, self._leave = dict(_SHAPES), None, None, [], False
        self._steps, self._loads = [], []
        if not _mako.hold: _turns.after = self._after
        self._k = max(1, min(2, js.window.devicePixelRatio or 1)); self._size()
        self._down = create_proxy(self._key); self._mouse = create_proxy(self._pointer)
        for t in ('keydown', 'keyup'): js.window.addEventListener(t, self._down)
        for t in ('pointerdown', 'pointermove', 'pointerup'): self._canvas.addEventListener(t, self._mouse)

    # drawing
    def _size(self):
        for c in (self._canvas, self._paper): c.width, c.height = int(self._w * self._k), int(self._h * self._k)
        self._redraw()
    def _show(self):
        if not self._shown: self._shown = True; js.mako.show(self._w, self._h)
    def _xy(self, p):
        if self._world: a, b, c, d = self._world; return (p[0] - a) * self._w / (c - a), self._h - (p[1] - b) * self._h / (d - b)
        return p[0] + self._w / 2, self._h / 2 - p[1]
    def _back(self, x, y):
        if self._world: a, b, c, d = self._world; return a + x * (c - a) / self._w, b + (self._h - y) * (d - b) / self._h
        return x - self._w / 2, self._h / 2 - y
    def _path(self, c, pts):
        c.beginPath(); x, y = self._xy(pts[0]); c.moveTo(x, y)
        for p in pts[1:]: x, y = self._xy(p); c.lineTo(x, y)
    def _item(self, c, it):
        k = it[1]
        if k == 'line':
            self._path(c, it[2]); c.strokeStyle, c.lineWidth = it[3], it[4]; c.lineCap = c.lineJoin = 'round'; c.stroke()
        elif k == 'poly':
            self._path(c, it[2]); c.closePath()
            if it[3]: c.fillStyle = it[3]; c.fill('evenodd')
            if it[4]: c.strokeStyle, c.lineWidth, c.lineJoin = it[4], it[5], 'miter'; c.stroke()
        elif k == 'dot':
            x, y = self._xy(it[2]); c.beginPath(); c.arc(x, y, it[3] / 2, 0, 7); c.fillStyle = it[4]; c.fill()
        elif k == 'text':
            x, y = self._xy(it[2]); c.fillStyle, c.font, c.textAlign, c.textBaseline = it[4], it[5], it[6], 'alphabetic'; lines = it[3].split('\n')
            for i, s in enumerate(lines): c.fillText(s, x, y - it[7] * 0.28 - (len(lines) - 1 - i) * it[7] * 1.25)
        elif k == 'image':
            x, y = self._xy(it[2]); b = self._images.get(it[3])
            if b: c.drawImage(b, x - b.width / 2, y - b.height / 2)
    def _add(self, t, *item, paint=True):
        self._seq += 1; it = (self._seq,) + item; t._items.append(it)
        if paint: self._item(self._pc, it)
        return it
    def _redraw(self):
        self._pc.setTransform(1, 0, 0, 1, 0, 0); self._pc.clearRect(0, 0, self._paper.width, self._paper.height); self._pc.setTransform(self._k, 0, 0, self._k, 0, 0)
        for it in sorted((i for t in self._turtles for i in t._items), key=lambda i: i[0]): self._item(self._pc, it)
    def _draw(self):
        self._show(); c = self._ctx; c.setTransform(self._k, 0, 0, self._k, 0, 0); c.fillStyle = self._bg; c.fillRect(0, 0, self._w, self._h)
        if self._pic and self._images.get(self._pic): b = self._images[self._pic]; c.drawImage(b, (self._w - b.width) / 2, (self._h - b.height) / 2)
        c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(self._paper, 0, 0); c.setTransform(self._k, 0, 0, self._k, 0, 0)
        for t in self._turtles:
            if t._live: self._item(c, (0, 'line', [t._live, t._pos], t._pc, t._width))
            if t._seen:
                for it in t._sprite(): self._item(c, (0,) + it)
        self._drawn = time.perf_counter()
    def _tick(self):
        if not self._open: raise Terminator
        if self._trace == 0 or not _mako.hold: return
        self._count += 1
        if self._count % self._trace == 0 and time.perf_counter() - self._drawn > 0.014: self._draw(); self._pump(); breathe()

    # keys, mouse and timers wait in a queue and are handled when the program lets the screen update
    def _key(self, e):
        if js.document.activeElement and js.document.activeElement.tagName == 'INPUT': return
        k = _KEYS.get(e.key, e.key)
        if (k, 'd') in self._keys or (k, 'u') in self._keys or k in ('Up', 'Down', 'Left', 'Right', 'space'): e.preventDefault()
        self._events.append(('d' if e.type == 'keydown' else 'u', k, e.repeat))
    def _pointer(self, e):
        r = self._canvas.getBoundingClientRect(); p = self._back((e.clientX - r.left) * self._w / r.width, (e.clientY - r.top) * self._h / r.height)
        if e.type == 'pointermove':
            if not self._drag: return
            if self._events and self._events[-1][0] == 'pointermove': self._events.pop()
        elif e.type == 'pointerdown': self._canvas.focus(); self._canvas.setPointerCapture(e.pointerId)
        self._events.append((e.type, p, {0: 1, 1: 2, 2: 3}.get(e.button, 1)))
    def _hit(self, p):
        for t in reversed(self._turtles):
            if t._seen and math.hypot(p[0] - t._pos[0], p[1] - t._pos[1]) <= t._radius(): return t
    def _due(self):
        """The program's own functions that have to be called now, one after the other."""
        while self._events:
            kind, a, b = self._events.pop(0)
            if kind in 'du':
                f = self._keys.get((a, kind)) or self._keys.get(('', kind))
                if f: yield f, ()
            elif kind == 'pointerdown':
                t = self._hit(a); self._drag = t
                for f in (t._on.get(('c', b), []) if t else []): yield f, a
                for f in self._clicks.get(b, []): yield f, a
                if self._leave: raise Terminator
            elif kind == 'pointermove' and self._drag:
                for f in self._drag._on.get(('m', 1), []): yield f, a
            elif kind == 'pointerup' and self._drag:
                t, self._drag = self._drag, None
                for f in t._on.get(('r', b), []): yield f, a
        now = time.perf_counter(); due = [x for x in self._timers if x[0] <= now]; self._timers = [x for x in self._timers if x[0] > now]
        for _, f in sorted(due, key=lambda x: x[0]): yield f, ()
    def _pump(self):
        if self._busy: return
        self._busy = True
        try:
            for f, a in self._due(): f(*a)
        finally: self._busy = False

    # the same for browsers that cannot pause Python: movements are noted down first and shown while the program waits
    async def _listen(self):
        if self._busy: return
        self._busy = True
        try:
            for f, a in self._due(): await _turns.wait(f(*a))
        finally: self._busy = False
    async def _play(self, t, a, end, turn, deg, n, item, delay):
        for i in range(1, n):
            was = t._pos, t._h, t._live
            t._pos, t._h, t._live = a + (end - a) * (i / n), turn + deg * i / n, a if item else None
            self._draw(); t._pos, t._h, t._live = was
            await self._listen(); await pause(delay / 1000)
        if item and any(x is item for x in reversed(t._items)): self._item(self._pc, item)
    async def _after(self, now=False):
        while self._loads: name, data = self._loads.pop(0); self._images[name] = await js.mako.image(data)
        while self._steps: await self._play(*self._steps.pop(0))
        if self._open and (now or (self._trace and time.perf_counter() - self._drawn > 0.014)):
            self._draw(); await self._listen(); b = breathe(0.004)
            if b: await b
    async def _forever(self):
        while self._open: self._draw(); await self._listen(); await pause(0.008)
        raise Terminator

    # the functions programs use
    def update(self):
        if not self._open: raise Terminator
        if not _mako.hold: return Later(lambda: self._after(True))
        self._draw(); self._pump(); breathe(0.004)
    def mainloop(self):
        if not _mako.hold: return Later(self._forever)
        while self._open: self._draw(); self._pump(); pause(0.008)
        raise Terminator
    done = mainloop
    def bye(self): self._open = False; raise Terminator
    def exitonclick(self): self._leave = True; return self.mainloop()
    def tracer(self, n=None, delay=None):
        if n is None: return self._trace
        self._trace = int(n)
        if delay is not None: self._delay = delay
        if self._trace: self._draw()
    def delay(self, d=None):
        if d is None: return self._delay
        self._delay = d
    def setup(self, width=0.5, height=0.75, startx=None, starty=None):
        self._w = int(width * 1280 if width <= 1 else width); self._h = int(height * 800 if height <= 1 else height); self._shown = False; self._size(); self._draw()
    def screensize(self, canvwidth=None, canvheight=None, bg=None):
        if bg: self.bgcolor(bg)
        if canvwidth is None: return self._w, self._h
    def window_width(self): return self._w
    def window_height(self): return self._h
    def title(self, t): js.mako.title(str(t))
    def bgcolor(self, *c):
        if not c: return self._bg
        self._bg = self._colour(c); self._draw()
    def _picture(self, name):
        if name not in self._images:
            with open(name, 'rb') as f: data = js.Uint8Array.new(f.read())
            if _mako.hold: self._images[name] = run_sync(js.mako.image(data))
            else: self._images[name] = None; self._loads.append((name, data))
    def bgpic(self, name=None):
        if name is None: return self._pic or 'nopic'
        if name == 'nopic': self._pic = None
        else: self._picture(name); self._pic = name
        self._draw()
    def register_shape(self, name, shape=None):
        if shape is None: self._picture(name); self._shapes[name] = name
        else: self._shapes[name] = shape._data if isinstance(shape, Shape) else tuple(shape)
    addshape = register_shape
    def getshapes(self): return sorted(self._shapes)
    def turtles(self): return list(self._turtles)
    def getcanvas(self): return self
    def winfo_toplevel(self): return self
    def __getattr__(self, n):
        if n.startswith('_'): raise AttributeError(n)
        if n in ('attributes', 'resizable', 'iconbitmap', 'protocol', 'focus_force', 'winfo_rootx', 'cv', 'wm_attributes'): return lambda *a, **k: None
        raise AttributeError(f'The turtle screen has no {n!r}')
    def mode(self, m=None):
        if m is None: return self._mode
        self._mode = m; self.reset()
    def colormode(self, m=None):
        if m is None: return self._cm
        self._cm = 255 if int(m) == 255 else 1.0
    def setworldcoordinates(self, llx, lly, urx, ury): self._mode = 'world'; self._world = (llx, lly, urx, ury); self._redraw(); self._draw()
    def reset(self):
        for t in self._turtles: t.reset()
    def clear(self):
        for t in self._turtles: t._items.clear(); t._seen = False
        self._turtles.clear(); self._keys.clear(); self._clicks.clear(); self._timers.clear(); self._bg, self._pic, self._trace = '#ffffff', None, 1; self._redraw(); self._draw()
    def listen(self, *a): self._show()
    def onkeypress(self, f, key=None): self._bind('d', f, key)
    def onkeyrelease(self, f, key=None): self._bind('u', f, key)
    onkey = onkeyrelease
    def _bind(self, kind, f, key):
        k = (key or '', kind)
        if f is None: self._keys.pop(k, None)
        else: self._keys[k] = f
    def onclick(self, f, btn=1, add=None): self._clicks[btn] = ([] if not add else self._clicks.get(btn, [])) + ([f] if f else [])
    onscreenclick = onclick
    def ontimer(self, f, t=0): self._timers.append((time.perf_counter() + t / 1000, f))
    def textinput(self, title, prompt): self._draw(); r = js.prompt(f'{title}\n{prompt}'); return None if r is None else str(r)
    def numinput(self, title, prompt, default=None, minval=None, maxval=None):
        while True:
            r = js.prompt(f'{title}\n{prompt}', '' if default is None else str(default))
            if r is None: return None
            try: v = float(r)
            except ValueError: continue
            if (minval is None or v >= minval) and (maxval is None or v <= maxval): return v
    def _colour(self, c):
        if len(c) == 1: c = c[0]
        if isinstance(c, str):
            s = c.replace(' ', '').lower()
            if s[:4] in ('gray', 'grey') and s[4:].isdigit(): v = round(int(s[4:]) * 2.55); return f'rgb({v},{v},{v})'
            t = s.rstrip('1234') if s[-1:].isdigit() and not s.startswith('#') else s
            if not js.CSS.supports('color', t): raise TurtleGraphicsError(f'bad color string: {c}')
            return t
        if len(c) != 3: raise TurtleGraphicsError(f'bad color arguments: {c}')
        k = 1 if self._cm == 255 else 255
        return 'rgb(%d,%d,%d)' % tuple(max(0, min(255, round(x * k))) for x in c)


class Shape:
    def __init__(self, type_, data=None): self._type, self._data = type_, data if type_ == 'polygon' else []
    def addcomponent(self, poly, fill, outline=None): self._data = tuple(poly)


_screen = None
def Screen():
    global _screen
    if _screen is None: _screen = _Screen()
    return _screen


class RawTurtle:
    def __init__(self, shape='classic', undobuffersize=1000, visible=True):
        self.screen = Screen(); self._items, self._on = [], {}; self._full = 360.0; self._shape = shape if isinstance(shape, str) else 'classic'; self._start(visible); self.screen._turtles.append(self); self.screen._tick()
    def _start(self, seen=True):
        self._pos, self._h, self._pen, self._width, self._pc, self._fc = Vec2D(0, 0), 90.0 if self.screen._mode == 'logo' else 0.0, True, 1, 'black', 'black'
        self._seen, self._speed, self._sx, self._sy, self._ol, self._tilt, self._fill, self._poly, self._live = seen, 3, 1, 1, 1, 0, None, None, None

    # moving
    def _go(self, end):
        s, a = self.screen, self._pos; end = Vec2D(*end); glide = self._speed and s._trace == 1
        if glide and not _mako.hold: n = 1 + int(abs(end - a) / (3 * 1.1 ** self._speed * self._speed))
        elif glide:
            d = abs(end - a); n = 1 + int(d / (3 * 1.1 ** self._speed * self._speed))
            if self._pen: self._live = a
            for i in range(1, n): self._pos = a + (end - a) * (i / n); s._draw(); s._pump(); pause(s._delay / 1000)
            self._live = None
        self._pos = end
        it = s._add(self, 'line', [a, end], self._pc, self._width, paint=_mako.hold or not glide) if self._pen and end != a else None
        if glide and not _mako.hold: s._steps.append((self, a, end, self._h, 0, n, it, s._delay))
        if self._fill is not None: self._fill.append(end)
        if self._poly is not None: self._poly.append(end)
        s._tick()
    def _turn(self, deg):
        s = self.screen
        if self._speed and s._trace == 1 and self._seen and abs(deg) > 1:
            n = 1 + int(abs(deg) / (3.0 * self._speed)); a = self._h
            if not _mako.hold: s._steps.append((self, self._pos, self._pos, a, deg, n, None, s._delay)); n = 0
            for i in range(1, n): self._h = a + deg * i / n; s._draw(); s._pump(); pause(s._delay / 1000)
            self._h = a
        self._h = (self._h + deg) % 360; s._tick()
    def _deg(self, a): return a * 360 / self._full
    def forward(self, d): a = math.radians(self._h); self._go(self._pos + Vec2D(math.cos(a) * d, math.sin(a) * d))
    def back(self, d): self.forward(-d)
    def right(self, a): self._turn(-self._deg(a))
    def left(self, a): self._turn(self._deg(a))
    def goto(self, x, y=None): self._go(x if y is None else (x, y))
    def teleport(self, x=None, y=None, *, fill_gap=False): p, self._pen = self._pen, False; self._go((self._pos[0] if x is None else x, self._pos[1] if y is None else y)); self._pen = p
    def setx(self, x): self._go((x, self._pos[1]))
    def sety(self, y): self._go((self._pos[0], y))
    def _logo(self, a): return (90 - a) if self.screen._mode == 'logo' else a
    def setheading(self, a): d = (self._logo(self._deg(a)) - self._h) % 360; self._turn(d - 360 if d > 180 else d)
    def home(self): self.goto(0, 0); self.setheading(0)
    def circle(self, radius, extent=None, steps=None):
        ext = 360.0 if extent is None else self._deg(extent); n = steps or 1 + int(min(11 + abs(radius) / 6.0, 59.0) * abs(ext) / 360); w = ext / n; w2 = w / 2; l = 2.0 * radius * math.sin(math.radians(w2))
        if radius < 0: l, w, w2 = -l, -w, -w2
        sp, seen = self._speed, self._seen
        if 0 < sp: self._speed = min(10, sp * 2)
        self._h += w2
        for _ in range(n): self.forward(l); self._h += w
        self._h = (self._h - w2) % 360; self._speed = sp; self.screen._tick()
    def speed(self, s=None):
        if s is None: return self._speed
        s = {'fastest': 0, 'fast': 10, 'normal': 6, 'slow': 3, 'slowest': 1}.get(s, s); self._speed = int(round(s)) if 0.5 < s < 10.5 else 0
    def undo(self):
        if self._items: self._items.pop(); self.screen._redraw(); self.screen._tick()

    # asking
    def position(self): return self._pos
    def xcor(self): return self._pos[0]
    def ycor(self): return self._pos[1]
    def heading(self): return (self._logo(self._h) % 360) * self._full / 360
    def _other(self, x, y): return x._pos if isinstance(x, RawTurtle) else Vec2D(*x) if y is None else Vec2D(x, y)
    def distance(self, x, y=None): return abs(self._other(x, y) - self._pos)
    def towards(self, x, y=None): d = self._other(x, y) - self._pos; return (self._logo(math.degrees(math.atan2(d[1], d[0]))) % 360) * self._full / 360
    def degrees(self, full=360.0): self._full = float(full)
    def radians(self): self._full = 2 * math.pi

    # the pen
    def pendown(self): self._pen = True
    def penup(self): self._pen = False
    def isdown(self): return self._pen
    def pensize(self, w=None):
        if w is None: return self._width
        self._width = w
    def color(self, *a):
        if not a: return self._pc, self._fc
        if len(a) == 2: self._pc, self._fc = self.screen._colour((a[0],)), self.screen._colour((a[1],))
        else: self._pc = self._fc = self.screen._colour(a)
        self.screen._tick()
    def pencolor(self, *a):
        if not a: return self._pc
        self._pc = self.screen._colour(a); self.screen._tick()
    def fillcolor(self, *a):
        if not a: return self._fc
        self._fc = self.screen._colour(a); self.screen._tick()
    def filling(self): return self._fill is not None
    def begin_fill(self): self._fill = [self._pos]; self._mark = len(self._items)
    def end_fill(self):
        if self._fill and len(self._fill) > 2:
            s = self.screen; first = self._items[self._mark][0] if len(self._items) > self._mark else None; it = s._add(self, 'poly', self._fill, self._fc, None, 0)
            if first is not None: self._items.remove(it); self._items.insert(self._mark, (first - 0.5,) + it[1:]); s._redraw()   # the fill goes under its outline
        self._fill = None; self.screen._tick()
    def dot(self, size=None, *c):
        if isinstance(size, (str, tuple)): c, size = (size,) + c, None
        self.screen._add(self, 'dot', self._pos, size or max(self._width + 4, self._width * 2), self.screen._colour(c) if c else self._pc); self.screen._tick()
    def write(self, arg, move=False, align='left', font=('Arial', 8, 'normal')):
        name, size, style = (tuple(font) + ('Arial', 8, 'normal')[len(font):])[:3] if not isinstance(font, str) else (font, 8, 'normal'); size = abs(int(size)) * 1.333; f = f"{'italic ' if 'italic' in style else ''}{'bold ' if 'bold' in style else ''}{size:.0f}px '{name}', sans-serif"
        self.screen._add(self, 'text', self._pos, str(arg), self._pc, f, {'left': 'left', 'center': 'center', 'right': 'right'}[align.lower()], size)
        if move: self._pos += Vec2D(size * 0.55 * len(str(arg)), 0)
        self.screen._tick()
    def clear(self): self._items.clear(); self.screen._redraw(); self.screen._tick()
    def reset(self): self._items.clear(); self._start(); self.screen._redraw(); self.screen._tick()

    # how it looks
    def _points(self):
        a = math.radians(self._h + self._tilt); e0, e1 = math.cos(a), math.sin(a); k = 1
        if self.screen._world: w = self.screen._world; k = (w[2] - w[0]) / self.screen._w
        return [Vec2D(self._pos[0] + (e1 * x * self._sx + e0 * y * self._sy) * k, self._pos[1] + (-e0 * x * self._sx + e1 * y * self._sy) * k) for x, y in self.screen._shapes[self._shape]]
    def _sprite(self):
        s = self.screen._shapes[self._shape]
        if isinstance(s, str): return [('image', self._pos, s)]
        return [('poly', self._points(), self._fc, self._pc, self._ol)] if len(s) > 1 else []
    def _radius(self):
        s = self.screen._shapes[self._shape]
        if isinstance(s, str): b = self.screen._images[s]; return max(b.width, b.height) / 2 if b else 10
        return max(max(abs(p - self._pos) for p in self._points()), 10)
    def showturtle(self): self._seen = True; self.screen._tick()
    def hideturtle(self): self._seen = False; self.screen._tick()
    def isvisible(self): return self._seen
    def shape(self, n=None):
        if n is None: return self._shape
        if n not in self.screen._shapes: raise TurtleGraphicsError(f'There is no shape named {n}')
        self._shape = n; self.screen._tick()
    def shapesize(self, stretch_wid=None, stretch_len=None, outline=None):
        if stretch_wid is stretch_len is outline is None: return self._sx, self._sy, self._ol
        if stretch_wid is not None: self._sx = stretch_wid; self._sy = stretch_wid if stretch_len is None else stretch_len
        elif stretch_len is not None: self._sy = stretch_len
        if outline is not None: self._ol = outline
        self.screen._tick()
    def resizemode(self, m=None): return 'user'
    def tilt(self, a): self._tilt += a; self.screen._tick()
    def tiltangle(self, a=None):
        if a is None: return self._tilt
        self._tilt = a; self.screen._tick()
    settiltangle = tiltangle
    def stamp(self):
        i = [self.screen._add(self, *x) for x in self._sprite()]; self.screen._tick(); return i[0][0] if i else 0
    def clearstamp(self, i): self._items[:] = [x for x in self._items if x[0] != i]; self.screen._redraw(); self.screen._tick()
    def clearstamps(self, n=None):
        ids = [x[0] for x in self._items if x[1] in ('poly', 'image') and (x[1] == 'image' or x[4])]; ids = ids if n is None else ids[:n] if n > 0 else ids[n:]; self._items[:] = [x for x in self._items if x[0] not in ids]; self.screen._redraw(); self.screen._tick()
    def begin_poly(self): self._poly = [self._pos]
    def end_poly(self): self._done, self._poly = tuple(self._poly or ()), None
    def get_poly(self): return self._done
    def clone(self):
        t = RawTurtle(); self.screen._turtles.pop()
        for k, v in self.__dict__.items():
            if k not in ('_items', '_on', 'screen'): t.__dict__[k] = v
        self.screen._turtles.append(t); return t
    def getscreen(self): return self.screen
    def getturtle(self): return self
    getpen = getturtle
    def setundobuffer(self, n): pass
    def _hook(self, k, f, btn, add): self._on[(k, btn)] = ([] if not add else self._on.get((k, btn), [])) + ([f] if f else [])
    def onclick(self, f, btn=1, add=None): self._hook('c', f, btn, add)
    def onrelease(self, f, btn=1, add=None): self._hook('r', f, btn, add)
    def ondrag(self, f, btn=1, add=None): self._hook('m', f, btn, add)
    fd, bk, backward, rt, lt, setpos, setposition, seth = forward, back, back, right, left, goto, goto, setheading
    pos, pd, down, pu, up, width, st, ht, turtlesize = position, pendown, pendown, penup, penup, pensize, showturtle, hideturtle, shapesize


Turtle = Pen = RawPen = RawTurtle
_pen = None
def _default():
    global _pen
    if _pen is None: _pen = Turtle()
    return _pen
def _export():
    g = globals()
    for n in dir(_Screen):
        if not n.startswith('_') and n not in ('winfo_toplevel',): g[n] = (lambda n: lambda *a, **k: getattr(Screen(), n)(*a, **k))(n)
    for n in dir(RawTurtle):
        if not n.startswith('_') and n not in ('screen',): g[n] = (lambda n: lambda *a, **k: getattr(_default(), n)(*a, **k))(n)
    for n in ('clearscreen', 'resetscreen'): g[n] = (lambda n: lambda: getattr(Screen(), n)())(n[:-6])
    g['onscreenclick'] = lambda *a, **k: Screen().onclick(*a, **k); g['exitonclick'] = lambda: Screen().exitonclick()
_export()
__all__ = [n for n in globals() if not n.startswith('_') and n not in ('js', 'sys', 'time', 'math', 'breathe', 'pause', 'create_proxy', 'run_sync', 'Later')]


def _finish():
    """The program ended without mainloop(). Keep the last picture and keep listening if it set up keys or timers."""
    if _screen and _screen._open:
        _screen._draw()
        if _screen._keys or _screen._timers or _screen._clicks: return _screen.mainloop()
