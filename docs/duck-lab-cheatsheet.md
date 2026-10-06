# Duck Lab cheat sheet

The same list is in the lab's **Commands** tab, where **Add** puts an example in your program.

Distances are in **metres** (0.3 = 30 cm), angles in **degrees**, time in **seconds**. The start is the point (0, 0); the duck starts facing along **x**. **y** points to its left.

## Moving

| Command | What the duck does |
|---|---|
| `duck.forward(0.3)` | walks forward 0.3 m, then stops |
| `duck.backward(0.2)` | walks backward 0.2 m |
| `duck.turn_left(90)` / `duck.turn_right(90)` | turns on the spot |
| `duck.turn_to(0)` | faces a direction: 0 is along x, 90 along y |
| `duck.go_to(0.5, 0.5)` | walks to a point on the floor |
| `duck.walk(3, turn=30)` | walks for 3 s, curving left 30° per second |
| `duck.wait(2)` | stands still for 2 s |
| `duck.reset()` | back to the start |

## Tricks

| Command | What the duck does |
|---|---|
| `duck.kick()` / `duck.kick("right")` | kicks with the left or right foot |
| `duck.roll()` | forward roll over the head |
| `duck.peck()` | touches the ground with its beak |
| `duck.sit()` / `duck.stand()` | sits down / stands up |

## Head, mouth, fun

| Command | What the duck does |
|---|---|
| `duck.look_left(45)`, `look_right`, `look_up(30)`, `look_down` | moves the head |
| `duck.look_ahead()` | head straight again |
| `duck.look_at(1, 0.5)` | looks at a point on the floor |
| `duck.head(yaw=20, pitch=10, tilt=0)` | moves the head, in degrees |
| `duck.open_mouth()` / `duck.close_mouth()` / `duck.quack(2)` | beak |
| `duck.say("Hi!")` | speech bubble |
| `duck.paint("blue")` / `duck.paint()` | new colour / original colour |
| `duck.pen_down("red")` / `duck.pen_up()` / `duck.pen_color("gold")` | draws on the floor where it walks |

## What the duck knows

| Command | Answer |
|---|---|
| `duck.position()` | `(x, y)` |
| `duck.heading()` | direction in degrees |
| `duck.distance_to(1, 0)` | metres to that point |
| `duck.is_fallen()`, `duck.is_sitting()` | `True` or `False` |
| `duck.time()` | seconds since the lab started: read it twice to measure a duration |
| `duck.state()` | everything, as a dictionary |

## The playground

| Command | What happens |
|---|---|
| `world.ball()` | ball in front of the left foot, ready to kick |
| `world.ball(0.5, 0.2)` | ball at that point |
| `world.ball_position()` | `(x, y)` of the ball, or `None` |
| `world.star(0.6, 0)` | a star to collect |
| `world.stars_left()` | how many stars are still there |
| `world.clear_drawing()`, `world.clear()` | erase the drawing / remove everything |

## Python you will use

```python
for i in range(4):          # repeat 4 times (i = 0, 1, 2, 3)
    duck.forward(0.3)       # 4 spaces at the start: inside the loop

size = 0.2                  # a variable
size = size + 0.1

if duck.is_fallen():        # only if it is true
    duck.say("Ouch")
else:
    duck.say("All good")

while duck.position()[0] < 1:   # as long as it is true
    duck.forward(0.2)

def dance():                # your own command
    duck.look_left()
    duck.quack()

dance()                     # use it

print("x is", duck.position()[0])   # show something in the console
colors = ["red", "blue"]    # a list; colors[0] is "red"
random.randint(1, 6)        # a random whole number from 1 to 6
```

## Talking like the real robot

These are the messages a real Microduck understands. A continuous message lasts only 0.5 s, so a program repeats it.

```python
for i in range(30):              # walk for 3 seconds
    robot.move(vx=0.35)          # vx forward m/s, vy left m/s, vyaw turn rad/s
    time.sleep(0.1)

print(robot.do("roulade"))       # kick_left, kick_right, roulade, ground_pick, sit_toggle
robot.look(1, 0.5, 0)            # point the head (metres, from the body)
robot.stop()
print(robot.state())
robot.show_messages(True)        # print the JSON sent to the robot
```
