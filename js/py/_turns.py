"""For browsers that cannot pause Python (iPhones before iOS 27, older Firefox).

An ordinary game waits in the middle of its code: time.sleep(), clock.tick(), input(). A web page must never do that,
or it freezes. So before a game starts here, its code is rewritten: every function that waits becomes "async", and every
call to one gets an "await". The program keeps its order and its line numbers. Nothing on the disk changes."""
import ast, asyncio, importlib, importlib.machinery, os, sys, types

FLAG, CORO = ast.PyCF_ALLOW_TOP_LEVEL_AWAIT, 0x80
W, LATER, START, PROMPT = '__mako_w__', '__mako_later__', '__mako_load__', '__mako_prompt__'
PENDING = '_mako_start'
# What waits. "Hard" calls must be waited for. "Soft" ones (a turtle that glides) are waited for where it is possible.
HARD = {('time', 'sleep'), ('pygame.display', 'flip'), ('pygame.display', 'update'), ('pygame.time', 'wait'), ('pygame.time', 'delay'),
        ('pygame.event', 'get'), ('pygame.event', 'poll'), ('pygame.event', 'wait'), ('asyncio', 'run')}
ANY = {'tick', 'tick_busy_loop', 'run_until_complete'}
T_HARD = {'update', 'mainloop', 'done', 'exitonclick'}
T_SOFT = set('forward fd back bk backward right rt left lt goto setpos setposition teleport setx sety setheading seth home circle undo color pencolor fillcolor end_fill dot write clear reset '
             'showturtle hideturtle st ht shape shapesize turtlesize stamp clearstamp clearstamps bgpic register_shape addshape bgcolor tracer tilt tiltangle clearscreen resetscreen'.split())
PLAIN = {'staticmethod', 'classmethod'}


def _dotted(n):
    if isinstance(n, ast.Name): return n.id
    if isinstance(n, ast.Attribute): d = _dotted(n.value); return d and f'{d}.{n.attr}'


class _Def:
    def __init__(self, node, cls, mod): self.node, self.cls, self.mod, self.name = node, cls, mod, node.name; self.kind = 'init' if cls and node.name == '__init__' else 'method' if cls else 'func'


class _Module:
    """One file of the game: its functions, and what its names stand for."""
    def __init__(self, name, tree):
        self.name, self.tree, self.defs, self.bases = name, tree, [], {}; self.names, self.waits, self.turtle = {}, False, False
        for n in ast.walk(tree):
            if isinstance(n, ast.Import):
                for a in n.names: self.names[a.asname or a.name.split('.')[0]] = a.name if a.asname else a.name.split('.')[0]; self.turtle |= a.name == 'turtle'
            elif isinstance(n, ast.ImportFrom) and n.module and not n.level:
                self.turtle |= n.module == 'turtle'
                for a in n.names:
                    if a.name != '*': self.names[a.asname or a.name] = f'{n.module}.{a.name}'
                    else:
                        for m, f in HARD:
                            if m == n.module: self.names[f] = f'{m}.{f}'
                        if n.module == 'turtle': self.names.update({k: f'turtle.{k}' for k in T_HARD | T_SOFT})
                        if n.module == 'pygame': self.names.update({k: f'pygame.{k}' for k in ('display', 'time', 'event')})
        self._collect(tree, None)

    def _collect(self, node, cls):
        for c in ast.iter_child_nodes(node):
            if isinstance(c, ast.ClassDef): self.bases[c.name] = [_dotted(b) or '' for b in c.bases]; self._collect(c, c.name)
            elif isinstance(c, (ast.FunctionDef, ast.AsyncFunctionDef)): self.defs.append(_Def(c, cls, self)); self._collect(c, None)
            else: self._collect(c, cls)


def _own(node):
    """The parts of a function that run when it runs, without the functions inside it."""
    todo = list(node.body)
    while todo:
        n = todo.pop(); yield n
        for c in ast.iter_child_nodes(n):
            if not isinstance(c, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)): todo.append(c)
            elif isinstance(c, ast.ClassDef): todo.extend(c.bases)


class Program:
    def __init__(self, files):
        """files: {module name: source}. Files with mistakes are left alone, so Python itself can explain them."""
        self.mods = {}
        for name, (src, path) in files.items():
            try: self.mods[name] = _Module(name, ast.parse(src, path))
            except (SyntaxError, ValueError): pass
        self.funcs, self.methods, self.classes, self.extra = set(), set(), set(), set()   # the names of everything that waits
        self.users = {d.name for m in self.mods.values() for d in m.defs if isinstance(d.node, ast.AsyncFunctionDef)}
        self.escaped = False; defs = [d for m in self.mods.values() for d in m.defs]
        for d in defs: d.can = self._can(d); d.waits = False
        again = True
        while again:
            again = False
            for d in defs:
                if d.can and not d.waits and any(self._level(n, d.mod, d) > (1 if d.kind == 'init' else 0) for n in _own(d.node)):
                    d.waits = again = True; {'init': self.classes, 'method': self.methods, 'func': self.funcs}[d.kind].add(d.cls if d.kind == 'init' else d.name)
            for m in self.mods.values():
                if not m.waits and any(self._level(n, m, None) for n in _own(m.tree)): m.waits = again = True
            again |= self._follow()

    def _can(self, d):
        n = d.node
        if isinstance(n, ast.AsyncFunctionDef) or d.name in self.users or (d.name.startswith('__') and d.name.endswith('__') and d.kind != 'init'): return False
        if any((_dotted(x) or '') not in PLAIN for x in n.decorator_list): return False
        if any(isinstance(x, (ast.Yield, ast.YieldFrom)) for x in _own(n)): return False
        return not (d.cls and d.name == 'update' and self._sprite(d.cls))   # pygame's own groups call this one, and they do not wait
    def _sprite(self, cls, seen=()):
        for m in self.mods.values():
            for b in m.bases.get(cls, ()):
                b = b.split('.')[-1]
                if b.endswith('Sprite') or (b not in seen and self._sprite(b, (*seen, cls))): return True
        return False
    def _is_init(self, cls):
        """The class itself or a parent has a start-up that waits."""
        return cls in self.classes or any(self._is_init(b.split('.')[-1]) for m in self.mods.values() for b in m.bases.get(cls, ()) if b.split('.')[-1] != cls)

    def _follow(self):
        """Functions that are handed around by name: run = game.play, or menu = {'1': play}."""
        found = False
        for m in self.mods.values():
            calls = {id(n.func) for n in ast.walk(m.tree) if isinstance(n, ast.Call)}
            for n in ast.walk(m.tree):
                if isinstance(n, (ast.Name, ast.Attribute)) and isinstance(n.ctx, ast.Load) and id(n) not in calls and self._named(n) and not self.escaped: self.escaped = found = True
                if isinstance(n, ast.Assign) and isinstance(n.value, (ast.Name, ast.Attribute)) and self._named(n.value):
                    for t in n.targets:
                        k = t.id if isinstance(t, ast.Name) else t.attr if isinstance(t, ast.Attribute) else None
                        if k and k not in self.extra: self.extra.add(k); found = True
        return found
    def _named(self, f): return f.id in self.funcs | self.extra | self.classes if isinstance(f, ast.Name) else f.attr in self.methods | self.extra or (isinstance(f.value, ast.Name) and f.value.id in self.mods and f.attr in self.funcs | self.classes)

    def _level(self, n, mod, d):
        """0: goes on at once. 1: soft. 2: has to be waited for."""
        if isinstance(n, (ast.Import, ast.ImportFrom)): return 2 if self._loads(n) else 0
        if not isinstance(n, ast.Call): return 0
        f = n.func
        if isinstance(f, ast.Name):
            if f.id in self.funcs or f.id in self.extra or self._is_init(f.id): return 2
            full = mod.names.get(f.id)
            if not full: return 2 if f.id == 'input' else (1 if self.escaped and self._unknown(f.id, mod, d) else 0)
            m, _, k = full.rpartition('.')
            if (m, k) in HARD: return 2
            if m == 'turtle': return 2 if k in T_HARD else 1 if k in T_SOFT else 0
            return 2 if m in self.mods and (k in self.funcs or self._is_init(k)) else 0
        if isinstance(f, ast.Attribute):
            if f.attr == '__init__' and d and d.cls: return 2 if any(self._is_init(b.split('.')[-1]) for b in mod.bases.get(d.cls, ())) else 0
            if f.attr in self.methods or f.attr in self.extra or f.attr in ANY: return 2
            path = _dotted(f.value) or ''; head, _, rest = path.partition('.'); path = mod.names.get(head, head) + (f'.{rest}' if rest else '')
            if (path, f.attr) in HARD: return 2
            if path in self.mods and (f.attr in self.funcs or self._is_init(f.attr)): return 2
            if mod.turtle and f.attr in T_HARD: return 2
            return 1 if mod.turtle and f.attr in T_SOFT else 0
        return 1 if self.escaped else 0   # menu[choice]()
    @staticmethod
    def _unknown(name, mod, d): return bool(d) and any(a.arg == name for a in [*d.node.args.args, *d.node.args.kwonlyargs])
    def _loads(self, n):
        names = [a.name for a in n.names] if isinstance(n, ast.Import) else [n.module] if n.module and not n.level else []
        return [x for x in names if x in self.mods and self.mods[x].waits]

    def compile(self, name, path):
        m = self.mods[name]; tree = _Rewrite(self, m).module(m.tree); return compile(ast.fix_missing_locations(tree), path, 'exec', flags=FLAG, dont_inherit=True)


class _Rewrite(ast.NodeTransformer):
    def __init__(self, prog, mod): self.p, self.m, self.d, self.free = prog, mod, None, False; self.by = {id(d.node): d for d in mod.defs}
    def module(self, tree): self.free = self.m.waits; tree.body = self._list(tree.body); return tree
    def _list(self, body):
        out = []
        for s in body: r = self.visit(s); out.extend(r if isinstance(r, list) else [r])
        return out
    def _inside(self, node, d, free):
        was = self.d, self.free; self.d, self.free = d, free; node = self.generic_visit(node); self.d, self.free = was; return node

    def visit_FunctionDef(self, n):
        d = self.by.get(id(n)); n = self._inside(n, d, d.waits)
        if not d.waits: return n
        new = ast.AsyncFunctionDef(**{k: getattr(n, k) for k in n._fields}); ast.copy_location(new, n)
        if d.kind != 'init': return new
        # A start-up that waits (class Game: def __init__(self): ... self.run()) is kept aside and finished by the line that made the object.
        own = new.name = f'__mako_init_{d.cls}__'; me = n.args.args[0].arg if n.args.args else 'self'
        start = ast.parse(f'def __init__({me}, *a, **k): {me}.{PENDING} = {me}.{own}(*a, **k)').body[0]
        for x in ast.walk(start): ast.copy_location(x, n)
        return [new, start]
    def visit_AsyncFunctionDef(self, n): return self._inside(n, self.by.get(id(n)), True)
    def visit_ClassDef(self, n):
        n.bases = [self.visit(b) for b in n.bases]; n.decorator_list = [self.visit(b) for b in n.decorator_list]; was = self.free; self.free = False; n.body = self._list(n.body); self.free = was; return n
    def visit_Lambda(self, n): was = self.free; self.free = None; n = self.generic_visit(n); self.free = was; return n   # hands back what it called
    def visit_GeneratorExp(self, n):
        waits = self.free and any(self.p._level(x, self.m, self.d) for x in ast.walk(n)); n = self.generic_visit(n)
        return ast.copy_location(ast.ListComp(elt=n.elt, generators=n.generators), n) if waits else n
    def visit_Import(self, n): return self._load(n)
    def visit_ImportFrom(self, n): return self._load(n)
    def _load(self, n):
        l = self.p._loads(n)
        if not l or not self.free: return n
        wait = ast.Expr(ast.Await(ast.Call(ast.Name(START, ast.Load()), [ast.Constant(x) for x in l], [])))
        for x in ast.walk(wait): ast.copy_location(x, n)
        return [wait, n]
    def visit_Call(self, n):
        level = self.p._level(n, self.m, self.d); n = self.generic_visit(n)
        if not level or self.free is None: return n
        if self.free:
            extra = [ast.Name(self.d.node.args.args[0].arg, ast.Load())] if isinstance(n.func, ast.Attribute) and n.func.attr == '__init__' and self.d else []
            return self._at(ast.Await(self._at(ast.Call(self._at(ast.Name(W, ast.Load()), n), [n, *(self._at(x, n) for x in extra)], []), n)), n)
        if level < 2: return n
        if isinstance(n.func, ast.Name) and n.func.id == 'input': n.func.id = PROMPT; return n
        return self._at(ast.Call(self._at(ast.Name(LATER, ast.Load()), n), [n], []), n)
    @staticmethod
    def _at(x, n): return ast.copy_location(x, n)


class Later:
    """What a waiting function gives back here: something to await, that is harmless when nobody does."""
    def __init__(self, make): self._make = make
    def __await__(self): return self._make().__await__()


after = None      # turtle.py puts its "draw and listen" step here
_queue = []


async def wait(x, me=None):
    """Finishes a call: waits for it, runs a start-up that waits, and then anything that could not wait where it was called."""
    if hasattr(type(x), '__await__'): x = await x
    for o in (x, me):
        d = getattr(o, '__dict__', None)
        if type(d) is dict and PENDING in d: await d.pop(PENDING)
    if after: await after()
    while _queue: await wait(_queue.pop(0))
    return x


def later(x):
    if hasattr(type(x), '__await__') or PENDING in (getattr(x, '__dict__', None) or ()): _queue.append(x)
    return x


async def load(*names):
    for n in names:
        m = importlib.import_module(n); c = m.__dict__.pop(PENDING, None)
        if c: await c


async def run(code, env):
    r = eval(code, env)
    if code.co_flags & CORO: await r
    while _queue: await wait(_queue.pop(0))


def prepare(root, main, builtins, prompt):
    """Reads the game's files, works out what waits, and makes Python load the rewritten versions."""
    files = {}
    for at, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d != '__pycache__']
        for f in names:
            if f.endswith(('.py', '.pyw')):
                p = os.path.join(at, f); name = '__main__' if p == main else os.path.relpath(p, os.path.dirname(main))[:-3].replace(os.sep, '.').removesuffix('.__init__')
                try:
                    with open(p, 'rb') as h: files[name] = (h.read(), p)
                except OSError: pass
    prog = Program(files); paths = {p: n for n, (_, p) in files.items() if n in prog.mods}
    for k, v in ((W, wait), (LATER, later), (START, load), (PROMPT, prompt)): setattr(builtins, k, v)

    class Loader(importlib.machinery.SourceFileLoader):
        def get_code(self, fullname): p = self.get_filename(fullname); return prog.compile(paths[p], p) if p in paths else super().get_code(fullname)
        def exec_module(self, module):
            code = self.get_code(module.__name__); r = eval(code, module.__dict__)
            if code.co_flags & CORO: module.__dict__[PENDING] = r
    hook = importlib.machinery.FileFinder.path_hook((Loader, ['.py']))
    def only_game(path):
        if not (path + os.sep).startswith(root + os.sep): raise ImportError
        return hook(path)
    sys.path_hooks.insert(0, only_game); sys.path_importer_cache.clear(); sys.dont_write_bytecode = True
    return prog.compile('__main__', main) if '__main__' in prog.mods else None
