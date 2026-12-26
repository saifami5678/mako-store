"""Lets ordinary desktop Python run in a web page: waiting, typing, and pygame's main loop."""
import builtins, os, sys, time, traceback, types, warnings
import js
from pyodide.ffi import can_run_sync, run_sync

import _turns
from _turns import Later

_last = time.perf_counter()
_sleep = time.sleep
hold = True   # this browser can pause Python in the middle of a line. Where it cannot, _turns.py rewrites the game to wait politely.


def _wait(promise):
    """Hands control to the browser until the promise is done, so the page can draw and hear keys."""
    global _last
    sys.stdout.flush(); sys.stderr.flush()
    if can_run_sync():
        run_sync(promise)
    _last = time.perf_counter()


async def _give(start):
    """The same as _wait, for a game that was rewritten."""
    global _last
    sys.stdout.flush(); sys.stderr.flush()
    await start()
    _last = time.perf_counter()


def pause(seconds):
    ms = max(0, seconds) * 1000
    if hold: return _wait(js.mako.sleep(ms))
    return Later(lambda: _give(lambda: js.mako.sleep(ms)))


def frame():
    if hold: return _wait(js.mako.frame())
    return Later(lambda: _give(lambda: js.mako.frame()))


def breathe(gap=0.012):
    if time.perf_counter() - _last > gap:
        return frame()


def _input(prompt=''):
    sys.stdout.flush()
    if hold:
        return str(run_sync(js.mako.input(str(prompt))))
    async def ask(): return str(await js.mako.input(str(prompt)))
    return Later(ask)


def _prompt(prompt=''):
    """input() in a place that cannot wait, such as a lambda: the browser's own question box."""
    answer = js.prompt(str(prompt))
    if answer is None:
        raise EOFError
    print(f'{prompt}{answer}')
    return str(answer)


def _system(command=''):
    if str(command).strip().lower() in ('cls', 'clear'):
        sys.stdout.flush(); js.mako.clear()
        return 0
    return 1


def _patch_pygame():
    import pygame
    warnings.filterwarnings('ignore', module='pygame')   # a missing Arial falls back to pygame's own font
    flip, update, set_mode, get, poll = pygame.display.flip, pygame.display.update, pygame.display.set_mode, pygame.event.get, pygame.event.poll

    def new_flip():
        flip(); return breathe(0.004)

    def new_update(*a):
        update(*a); return breathe(0.004)

    def new_mode(size=(0, 0), flags=0, *a, **k):
        w, h = (int(size[0]), int(size[1])) if size else (0, 0)
        w, h = w or 960, h or 600
        s = set_mode((w, h), flags & pygame.SRCALPHA)
        js.mako.show(w, h)
        if hold: frame()
        return s

    class Events(list):
        """The events so far. A game that can wait also gets the ones that arrive while the page takes its turn."""
        def __await__(self):
            b = breathe(0.03)
            if b: yield from b.__await__()
            self.extend(self.more()); return self

    def new_get(*a, **k):
        if hold: breathe(0.03); return get(*a, **k)
        e = Events(get(*a, **k)); e.more = lambda: get(*a, **k); return e

    def new_poll():
        if hold: breathe(0.03)
        return poll()

    def new_wait(timeout=0):
        end = time.perf_counter() + timeout / 1000 if timeout else None
        def there():
            e = poll()
            if e.type != pygame.NOEVENT or (end and time.perf_counter() > end): return e
        async def look():
            while True:
                e = there()
                if e: return e
                await pause(0.01)
        if not hold: return Later(look)
        while True:
            e = there()
            if e: return e
            pause(0.01)

    class Ms(int):
        """Milliseconds that can be used at once, or awaited to really wait."""
        def __new__(cls, v, make): n = int.__new__(cls, v); n.make = make; return n
        def __await__(self): return self.make().__await__()

    class Clock:
        def __init__(self):
            self._t, self._ms, self._raw, self._hist = time.perf_counter(), 0, 0, []

        def tick(self, framerate=0):
            spent = time.perf_counter() - self._t
            self._raw = int(spent * 1000)
            left = 1 / framerate - spent if framerate else 0
            if not hold:
                async def rest():
                    b = pause(left) if left > 0.001 else breathe(0.012)
                    if b: await b
                    return self._mark()
                return Ms(max(1, self._raw), rest)
            if left > 0.001: pause(left)
            else: breathe(0.012)
            return self._mark()

        def _mark(self):
            now = time.perf_counter()
            self._ms = round((now - self._t) * 1000); self._t = now
            self._hist = (self._hist + [now])[-11:]
            return self._ms
        tick_busy_loop = tick

        def get_time(self): return self._ms
        def get_rawtime(self): return self._raw
        def get_fps(self): return (len(self._hist) - 1) / (self._hist[-1] - self._hist[0]) if len(self._hist) > 2 else 0.0

    def delay(ms):
        p = pause(ms / 1000)
        if hold: return ms
        async def rest(): await p; return ms
        return Ms(ms, rest)

    pygame.display.flip, pygame.display.update, pygame.display.set_mode = new_flip, new_update, new_mode
    pygame.event.get, pygame.event.poll, pygame.event.wait = new_get, new_poll, new_wait
    pygame.time.Clock, pygame.time.wait, pygame.time.delay = Clock, delay, delay
    pygame.display.toggle_fullscreen = lambda: 0


def _setup(path, uses_pygame):
    time.sleep, builtins.input, os.system = pause, _input, _system
    beep = types.ModuleType('winsound'); beep.__getattr__ = lambda n: (lambda *a, **k: None) if n[:1] == 'P' or n in ('Beep', 'MessageBeep') else 0
    sys.modules.setdefault('winsound', beep)
    sys.path.insert(0, os.path.dirname(path)); os.chdir(os.path.dirname(path)); sys.argv = [path]
    if uses_pygame: _patch_pygame()
    main = types.ModuleType('__main__'); main.__file__ = path; main.__builtins__ = builtins; sys.modules['__main__'] = main
    return main


class _Ending:
    """Explains how a program ended, without the store's own lines."""
    def __enter__(self): return self
    def __exit__(self, kind, e, tb):
        try:
            if e is None or kind.__name__ == 'Terminator' or isinstance(e, KeyboardInterrupt): return True
            if isinstance(e, SystemExit):
                if e.code not in (None, 0): print(e.code, file=sys.stderr)
                return True
            while tb and not tb.tb_frame.f_code.co_filename.startswith('/app'): tb = tb.tb_next
            shown = ''.join(traceback.format_exception(kind, e, tb)) if hold else ''.join([*traceback.format_list([f for f in traceback.extract_tb(tb) if f.filename.startswith('/app')]), *traceback.format_exception_only(kind, e)])
            print(shown.replace('/app/', ''), file=sys.stderr)
            if isinstance(e, ModuleNotFoundError): print(f"The store does not have the Python library '{e.name}', so this program cannot run here.", file=sys.stderr)
            return True
        finally:
            sys.stdout.flush(); sys.stderr.flush()


def run(path, uses_pygame):
    """For browsers that can pause Python."""
    main = _setup(path, uses_pygame)
    with _Ending():
        with open(path, 'rb') as f: code = compile(f.read(), path, 'exec')
        exec(code, main.__dict__)
        t = sys.modules.get('turtle')
        if t and hasattr(t, '_finish'): t._finish()


async def run_in_turns(path, uses_pygame):
    """For browsers that cannot: the game is rewritten first."""
    global hold
    hold = False; main = _setup(path, uses_pygame)
    import asyncio
    asyncio.run = lambda job, **k: job   # the rewritten line waits for it
    type(asyncio.get_running_loop()).run_until_complete = lambda self, job: job
    with _Ending():
        code = _turns.prepare('/app', path, builtins, _prompt)
        if code is None:
            with open(path, 'rb') as f: code = compile(f.read(), path, 'exec')   # says what is wrong with the file
        await _turns.run(code, main.__dict__)
        t = sys.modules.get('turtle')
        if t and hasattr(t, '_finish'):
            r = t._finish()
            if r: await r
