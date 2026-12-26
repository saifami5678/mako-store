"""Lets ordinary desktop Python run in a web page: waiting, typing, and pygame's main loop."""
import builtins, os, sys, time, traceback, types, warnings
import js
from pyodide.ffi import can_run_sync, run_sync

_last = time.perf_counter()
_sleep = time.sleep


def _wait(promise):
    """Hands control to the browser until the promise is done, so the page can draw and hear keys."""
    global _last
    sys.stdout.flush(); sys.stderr.flush()
    if can_run_sync():
        run_sync(promise)
    _last = time.perf_counter()


def pause(seconds):
    _wait(js.mako.sleep(max(0, seconds) * 1000))


def frame():
    _wait(js.mako.frame())


def breathe(gap=0.012):
    if time.perf_counter() - _last > gap:
        frame()


def _input(prompt=''):
    sys.stdout.flush()
    if can_run_sync():
        return str(run_sync(js.mako.input(str(prompt))))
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
        flip(); breathe(0.004)

    def new_update(*a):
        update(*a); breathe(0.004)

    def new_mode(size=(0, 0), flags=0, *a, **k):
        w, h = (int(size[0]), int(size[1])) if size else (0, 0)
        w, h = w or 960, h or 600
        s = set_mode((w, h), flags & pygame.SRCALPHA)
        js.mako.show(w, h); frame()
        return s

    def new_get(*a, **k):
        breathe(0.03); return get(*a, **k)

    def new_poll():
        breathe(0.03); return poll()

    def new_wait(timeout=0):
        end = time.perf_counter() + timeout / 1000 if timeout else None
        while True:
            e = poll()
            if e.type != pygame.NOEVENT or (end and time.perf_counter() > end):
                return e
            pause(0.01)

    class Clock:
        def __init__(self):
            self._t, self._ms, self._raw, self._hist = time.perf_counter(), 0, 0, []

        def tick(self, framerate=0):
            spent = time.perf_counter() - self._t
            self._raw = int(spent * 1000)
            left = 1 / framerate - spent if framerate else 0
            if left > 0.001: pause(left)
            else: breathe(0.012)
            now = time.perf_counter()
            self._ms = round((now - self._t) * 1000); self._t = now
            self._hist = (self._hist + [now])[-11:]
            return self._ms
        tick_busy_loop = tick

        def get_time(self): return self._ms
        def get_rawtime(self): return self._raw
        def get_fps(self): return (len(self._hist) - 1) / (self._hist[-1] - self._hist[0]) if len(self._hist) > 2 else 0.0

    def delay(ms):
        pause(ms / 1000); return ms

    pygame.display.flip, pygame.display.update, pygame.display.set_mode = new_flip, new_update, new_mode
    pygame.event.get, pygame.event.poll, pygame.event.wait = new_get, new_poll, new_wait
    pygame.time.Clock, pygame.time.wait, pygame.time.delay = Clock, delay, delay
    pygame.display.toggle_fullscreen = lambda: 0


def run(path, uses_pygame):
    time.sleep, builtins.input, os.system = pause, _input, _system
    beep = types.ModuleType('winsound'); beep.__getattr__ = lambda n: (lambda *a, **k: None) if n[:1] == 'P' or n in ('Beep', 'MessageBeep') else 0
    sys.modules.setdefault('winsound', beep)
    sys.path.insert(0, os.path.dirname(path)); os.chdir(os.path.dirname(path)); sys.argv = [path]
    if uses_pygame: _patch_pygame()
    main = types.ModuleType('__main__'); main.__file__ = path; main.__builtins__ = builtins; sys.modules['__main__'] = main
    try:
        with open(path, 'rb') as f: code = compile(f.read(), path, 'exec')
        exec(code, main.__dict__)
        t = sys.modules.get('turtle')
        if t and hasattr(t, '_finish'): t._finish()
    except SystemExit as e:
        if e.code not in (None, 0): print(e.code, file=sys.stderr)
    except KeyboardInterrupt:
        pass
    except BaseException as e:
        if type(e).__name__ == 'Terminator': return
        tb = e.__traceback__
        while tb and not tb.tb_frame.f_code.co_filename.startswith('/app'): tb = tb.tb_next
        print(''.join(traceback.format_exception(type(e), e, tb)).replace('/app/', ''), file=sys.stderr)
        if isinstance(e, ModuleNotFoundError): print(f"The store does not have the Python library '{e.name}', so this program cannot run here.", file=sys.stderr)
    finally:
        sys.stdout.flush(); sys.stderr.flush()
