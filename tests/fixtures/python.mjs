// Ordinary Python programs, written the way beginners write them for a desktop computer.
import { zip } from './make.mjs';
export const guess = `import os, time
best = open("best.txt").read() if os.path.exists("best.txt") else "none"
print("Best so far:", best)
name = input("What is your name? ")
print("Hello", name)
secret, tries = 7, 0
while True:
    n = int(input("Guess: "))
    tries += 1
    time.sleep(0.05)
    if n == secret:
        print("Got it in", tries)
        break
    print("Too low" if n < secret else "Too high")
with open("best.txt", "w") as f:
    f.write(str(tries))
`;
export const snake = `import turtle, time, random
wn = turtle.Screen()
wn.title("Snake"); wn.bgcolor("dark green"); wn.setup(width=600, height=600); wn.tracer(0)
head = turtle.Turtle(); head.speed(0); head.shape("square"); head.color("black"); head.penup(); head.goto(0, 0); head.direction = "stop"
food = turtle.Turtle(); food.shape("circle"); food.color("red"); food.penup(); food.goto(100, 0)
pen = turtle.Turtle(); pen.speed(0); pen.color("white"); pen.penup(); pen.hideturtle(); pen.goto(0, 240)
pen.write("Score: 0", align="center", font=("Courier", 24, "bold"))
segments, score = [], 0
def go(d):
    def f():
        head.direction = d
        print("turn", d)
    return f
wn.listen()
for key, d in (("Up", "up"), ("Down", "down"), ("Left", "left"), ("Right", "right")):
    wn.onkeypress(go(d), key)
def move():
    if head.direction == "up": head.sety(head.ycor() + 20)
    if head.direction == "right": head.setx(head.xcor() + 20)
while True:
    wn.update()
    if head.distance(food) < 20:
        food.goto(random.randint(-14, 14) * 20, random.randint(-10, 10) * 20)
        s = turtle.Turtle(); s.speed(0); s.shape("square"); s.color("grey"); s.penup(); segments.append(s)
        score += 10; pen.clear(); pen.write(f"Score: {score}", align="center", font=("Courier", 24, "bold"))
    for i in range(len(segments) - 1, 0, -1): segments[i].goto(segments[i - 1].pos())
    if segments: segments[0].goto(head.pos())
    move()
    if abs(head.xcor()) > 290 or abs(head.ycor()) > 290: head.goto(0, 0)
    time.sleep(0.1)
`;
export const star = `from turtle import *
speed(10)
color("red", "yellow")
penup(); goto(-100, 40); pendown()
begin_fill()
while True:
    forward(200)
    left(170 - 26)
    if abs(pos() - (-100, 40)) < 1: break
end_fill()
circle(40)
print("drawn")
done()
`;
const wav = Buffer.alloc(44 + 1600, 128); wav.write('RIFF', 0); wav.writeUInt32LE(1636, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const pygameZip = zip({
  'catch/settings.py': 'WIDTH, HEIGHT, FPS = 640, 480, 60\n', 'catch/assets/ball.png': PNG, 'catch/assets/hit.wav': wav,
  'catch/main.py': `import pygame, sys, random
from settings import *
pygame.init()
pygame.mixer.init()
screen = pygame.display.set_mode((WIDTH, HEIGHT))
pygame.display.set_caption("Catch")
clock = pygame.time.Clock()
font = pygame.font.SysFont("Arial", 32)
ball = pygame.transform.scale(pygame.image.load("assets/ball.png").convert_alpha(), (28, 28))
hit = pygame.mixer.Sound("assets/hit.wav")
class Player(pygame.sprite.Sprite):
    def __init__(self):
        super().__init__()
        self.image = pygame.Surface((80, 20)); self.image.fill((255, 206, 43)); self.rect = self.image.get_rect(midbottom=(WIDTH // 2, HEIGHT - 20))
    def update(self):
        keys = pygame.key.get_pressed()
        if keys[pygame.K_LEFT]: self.rect.x -= 7
        if keys[pygame.K_RIGHT]:
            if self.rect.x == 280: print("moved")
            self.rect.x += 7
player = Player(); group = pygame.sprite.Group(player)
x, y, score, n, running = 320, 0, 0, 0, True
while running:
    for event in pygame.event.get():
        if event.type == pygame.QUIT: running = False
    group.update()
    y += 6
    if y > HEIGHT: y, x = 0, random.randint(20, 600); hit.play()
    screen.fill((20, 48, 74)); screen.blit(ball, (x, y)); group.draw(screen)
    pygame.draw.circle(screen, (228, 80, 110), (100, 100), 40)
    screen.blit(font.render(f"Score {score}", True, (255, 255, 255)), (10, 10))
    pygame.display.flip()
    clock.tick(FPS)
    n += 1
    if n == 90: print("fps", int(clock.get_fps()))
pygame.quit()
sys.exit()
`,
});

// Shapes of program that are hard for browsers without a pause: a class that starts the game, a menu, turtles that glide, asyncio.
export const dodge = `"""Dodge the falling rocks."""
import pygame, random, sys
from pygame.locals import *

class Rock(pygame.sprite.Sprite):
    def __init__(self, game):
        super().__init__()
        self.game = game
        self.image = pygame.Surface((30, 30)); self.image.fill((200, 80, 80))
        self.rect = self.image.get_rect(topleft=(random.randint(0, 470), -30))
    def update(self):
        self.rect.y += 5
        if self.rect.y > 500: self.kill()

class Game:
    def __init__(self):
        pygame.init()
        self.screen = pygame.display.set_mode((500, 500)); self.clock = pygame.time.Clock()
        self.rocks = pygame.sprite.Group(); self.font = pygame.font.Font(None, 40); self.x = 230; self.left = 0; self.frames = 0
        self.show_title()
        self.run()
    def text(self, t, y): s = self.font.render(t, True, (255, 255, 255)); self.screen.blit(s, (250 - s.get_width() // 2, y))
    def show_title(self):
        self.screen.fill((20, 30, 60)); self.text("DODGE", 200); pygame.display.flip()
        pygame.time.wait(300)
        print("title done")
    def run(self):
        self.running = True
        while self.running:
            dt = self.clock.tick(60) / 1000
            self.events(); self.update(dt); self.draw()
            self.frames += 1
            if self.frames == 150: self.running = False
        print("frames", self.frames, "left", self.left > 3, "rocks", len(self.rocks) > 0)
        self.game_over()
    def events(self):
        for event in pygame.event.get():
            if event.type == QUIT: pygame.quit(); sys.exit()
            if event.type == KEYDOWN and event.key == K_SPACE: print("space")
    def update(self, dt):
        if pygame.key.get_pressed()[K_LEFT]: self.x -= 5; self.left += 1
        if random.random() < 0.1: self.rocks.add(Rock(self))
        self.rocks.update()
    def draw(self):
        self.screen.fill((20, 30, 60)); self.rocks.draw(self.screen); pygame.draw.rect(self.screen, (255, 206, 43), (self.x, 440, 40, 40)); pygame.display.update()
    def game_over(self):
        self.text("GAME OVER", 220); pygame.display.flip(); pygame.time.delay(200); print("over")

if __name__ == "__main__":
    Game()
    pygame.quit()
    print("closed")
`;
export const race = `import turtle, random
class Racer(turtle.Turtle):
    def __init__(self, colour, y):
        super().__init__()
        self.shape("turtle"); self.color(colour); self.penup(); self.speed(6)
        self.goto(-200, y)
    def step(self): self.forward(random.randint(5, 30))
wn = turtle.Screen(); wn.setup(500, 400); wn.title("Race")
racers = [Racer(c, y) for c, y in (("red", 60), ("green", 0), ("blue", -60))]
def boost(): racers[0].forward(40); print("boost")
wn.onkey(boost, "space"); wn.listen()
winner = None
while not winner:
    for r in racers:
        r.step()
        if r.xcor() > 200: winner = r; break
print("winner", winner.color()[0] in ("red", "green", "blue"))
def tick(): print("timer")
wn.ontimer(tick, 100)
turtle.done()
`;
export const menu = `import time, random
def play():
    best = 0
    for level in range(1, 3):
        answer = input(f"Level {level}: type go ")
        if answer == "go": best += 1
        time.sleep(0.1)
    return best
def rules(): print("Type go.")
actions = {"1": play, "2": rules}
total = 0
while True:
    print("1 play 2 rules 3 quit")
    c = input("> ").strip()
    if c == "3": break
    r = actions[c]()
    if r: total += r
print("total", total, [n for n in range(3)])
`;
export const modern = `import asyncio, pygame
pygame.init(); screen = pygame.display.set_mode((300, 200)); clock = pygame.time.Clock()
async def main():
    n = 0
    while n < 30:
        for e in pygame.event.get(): pass
        screen.fill((n * 8, 60, 90)); pygame.display.flip(); clock.tick(60); n += 1
        await asyncio.sleep(0)
    print("async done", n)
asyncio.run(main())
print("after")
`;
