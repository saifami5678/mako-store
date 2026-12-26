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
