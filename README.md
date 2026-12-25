# Robot city

A second portfolio by Yashwanth Gowda: a small 3D city where every lot is one of my projects.

**Open it:** https://yashwanthgowdanm.github.io/robot-city/

## What you can do

- **Drive** with the arrow keys, WASD or a thumb pad, or click any project and the rover drives there.
- **Look around:** swipe or drag to move, pinch or scroll to zoom, twist two fingers to turn.
- **Open a project** to see its goal, how it works, the tools and the result.
- **Watch the time:** the city follows your own clock, with street lamps and headlights at night. Press the clock to try other times.
- **Use the simple view** for a normal page with every project, my experience, study, skills and contact details.

If 3D isn't available, the simple view opens by itself.

## How it is made

It is a static site with no server and no build step. Any web server can run it, for example `python3 -m http.server`.

| File | What it does |
|---|---|
| `data.js` | The projects, in the same four groups as my main portfolio |
| `model.js` | The shapes and movements of the city |
| `city.bin` | The finished model, exported from Blender |
| `world.js` | Loading, light, driving, camera, touch and clicks |
| `app.js`, `index.html`, `style.css` | The page around it |

To change the city's shapes, edit `model.js`, then:

```bash
node build/export.mjs          # writes build/shapes.json
pip install bpy numpy          # Blender as a Python module (Blender 5.3 needs Python 3.13)
python build/city.py .         # rounds edges, bakes light, writes city.bin and build/robot-city.blend
```

`city.bin` is not required. Without it, the browser builds a simpler version of the city from `model.js`.

## Credits

Uses [three.js](https://threejs.org) (MIT) and the [Figtree](https://github.com/erikdkennedy/figtree) font (OFL); both licenses are in this repository.

Main portfolio: https://yashwanthgowdanm.github.io/portfolio/
