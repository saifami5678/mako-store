"""Checks js/py/_turns.py in ordinary Python, with a pretend browser. Started by turns.test.mjs."""
import sys, asyncio, builtins, os, tempfile, types, io, contextlib, traceback, warnings, time as T
sys.dont_write_bytecode = True; warnings.simplefilter('ignore')
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'js', 'py')); import _turns
real=T.sleep; slept=[]; answers=[]
def sleep(s):
    async def go(): slept.append(s); await asyncio.sleep(0)
    return _turns.Later(go)
def ask(p=''):
    async def go(): print(p,end=''); await asyncio.sleep(0); return answers.pop(0)
    return _turns.Later(go)
def run(files, ans=()):
    d=tempfile.mkdtemp(); slept.clear(); answers[:]=list(ans)
    for k,v in files.items():
        os.makedirs(os.path.dirname(os.path.join(d,k)) or d,exist_ok=True); open(os.path.join(d,k),'w').write(v)
    hooks=list(sys.path_hooks); mods=set(sys.modules); T.sleep=sleep; ar=asyncio.run; asyncio.run=lambda job: job; oi=builtins.input; builtins.input=ask; sys.path.insert(0,d); out=io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            code=_turns.prepare(d,os.path.join(d,'main.py'),builtins,lambda p='':'prompted'); m=types.ModuleType('__main__'); old=sys.modules['__main__']; sys.modules['__main__']=m; m.__builtins__=builtins
            try: ar(_turns.run(code,m.__dict__))
            except SystemExit: print('exit')
            finally: sys.modules['__main__']=old
    finally:
        T.sleep=real; asyncio.run=ar; builtins.input=oi; sys.path.remove(d); sys.path_hooks[:]=hooks; sys.path_importer_cache.clear()
        for k in set(sys.modules)-mods: del sys.modules[k]
    return out.getvalue(), list(slept)
n=0
def ok(name, got, want):
    global n; n+=1
    if got!=want: print('FAIL',name,'\n  got ',repr(got),'\n  want',repr(want)); sys.exit(1)
    print('ok  ',name)
ok('loop with sleep', run({'main.py':'import time\nfor i in range(3):\n  print(i); time.sleep(.1)\n'}), ('0\n1\n2\n',[.1]*3))
ok('from time import sleep as s', run({'main.py':'from time import sleep as s\ns(1); print("x")'}), ('x\n',[1]))
ok('star import', run({'main.py':'from time import *\nsleep(1); print("x")'}), ('x\n',[1]))
ok('functions in functions', run({'main.py':'import time\ndef a():\n  time.sleep(1); return 5\ndef b():\n  return a()+1\ndef main():\n  print(b())\nif __name__=="__main__": main()'}), ('6\n',[1]))
ok('input in a list', run({'main.py':'l=[int(input()) for _ in range(3)]\nprint(sum(l), sum(int(input("?")) for _ in range(2)))\nprint([int(x) for x in input().split()])'},['1','2','3','4','5','7 8']), ('??6 9\n[7, 8]\n',[]))
ok('class whose start runs the game', run({'main.py':'import time\nclass Game:\n  def __init__(self, n):\n    self.n=n; self.run()\n  def run(self):\n    for i in range(self.n): print(i); time.sleep(1)\ng=Game(2)\nprint("end", g.n)\nGame(1)'}), ('0\n1\nend 2\n0\n',[1,1,1]))
ok('a child class and super()', run({'main.py':'import time\nclass A:\n  def __init__(self): print("a"); time.sleep(1); self.x=1\nclass B(A):\n  def __init__(self): super().__init__(); print("b",self.x)\nclass C(A): pass\nB(); print(C().x)'}), ('a\nb 1\na\n1\n',[1,1]))
ok('menu in a dictionary', run({'main.py':'import time\ndef play(): time.sleep(1); print("play"); return 3\ndef quit_(): print("quit")\nm={"1":play,"2":quit_}\nwhile True:\n  c=input()\n  r=m[c]()\n  if c=="2": break\n  print(r)'},['1','2']), ('play\n3\nquit\n',[1]))
ok('function kept in a field', run({'main.py':'import time\nclass S:\n  def __init__(self): self.do=self.a\n  def a(self): time.sleep(1); print("A"); self.do=self.b\n  def b(self): print("B")\ns=S(); s.do(); s.do()'}), ('A\nB\n',[1]))
ok('passed as a value', run({'main.py':'import time\ndef slow(): time.sleep(1); return "s"\ndef twice(f): return f()+f()\nprint(twice(slow))'}), ('ss\n',[1,1]))
ok('two files', run({'main.py':'import engine\nfrom engine import step\nstep(); engine.step(); print("m")','engine.py':'import time\ndef step(): time.sleep(2); print("e")'}), ('e\ne\nm\n',[2,2]))
ok('a file that runs when it is imported', run({'main.py':'print("1")\nimport level\nprint("3", level.x)','level.py':'import time\ntime.sleep(1)\nx=9\nprint("2")'}), ('1\n2\n3 9\n',[1]))
ok('package', run({'main.py':'from game.core import go\ngo()','game/__init__.py':'','game/core.py':'import time\ndef go(): time.sleep(1); print("g")'}), ('g\n',[1]))
ok('generator keeps working', run({'main.py':'import time\ndef gen():\n  for i in range(2): time.sleep(.5); yield i\nfor x in gen(): print(x)\nprint("end")'}), ('0\n1\nend\n',[.5,.5]))
ok('property and lambda', run({'main.py':'import time\nclass A:\n  @property\n  def p(self): time.sleep(1); return 4\nprint(A().p)\nf=lambda: print("L")\nf()'}), ('4\nL\n',[1]))
ok('sprite update that ends the game', run({'pygame/__init__.py':'','main.py':'import time\nclass Sprite:\n  pass\nclass P(Sprite):\n  def update(self): over()\ndef over():\n  time.sleep(1); print("over")\nP().update()\ntime.sleep(2)\nprint("next")'}), ('over\nnext\n',[2,1]))
ok('try, with, while else, exit', run({'main.py':'import time,sys\ntry:\n  time.sleep(1); 1/0\nexcept ZeroDivisionError: print("z")\nfinally: time.sleep(2)\nsys.exit()'}), ('z\nexit\n',[1,2]))
ok('own async code', run({'main.py':'import asyncio,time\nasync def main():\n  await asyncio.sleep(0); time.sleep(3); print("async")\n  return 4\nprint(asyncio.run(main()))'}), ('async\n4\n',[3]))
ok('recursion, defaults, global', run({'main.py':'import time\nn=0\ndef f(k=2):\n  global n\n  n+=1\n  if k: time.sleep(k); f(k-1)\nf(); print(n)'}), ('3\n',[2,1]))
ok('while with walrus input', run({'main.py':'while (x:=input(">"))!="q": print(x)'},['a','q']), ('>a\n>',[]))
ok('global list clear is untouched', run({'main.py':'l=[1]; l.clear(); d={"a":1}; print(d.get("a"), l)'}), ('1 []\n',[]))
try: run({'main.py':'import time\ndef f():\n  time.sleep(1)\n  return [1][5]\nf()'})
except IndexError: tb=traceback.format_exc(); ok('line numbers stay right', ('line 4' in tb and 'line 5' in tb), True)
ok('a file with a mistake is left to Python', _turns.Program({'__main__':(b'def (:', 'x.py')}).mods, {})
print(n,'passed')
