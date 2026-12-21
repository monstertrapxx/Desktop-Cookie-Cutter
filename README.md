# Desktop Cookie Cutter

A cookie cutter that sits on your desktop. Drag it over anything, double-click it (or press Cmd/Ctrl + Shift + 7)
and it presses into the screen, cuts out whatever is inside the outline and lifts it out in the cutter.
A save window opens while it holds the piece.

## Making your own cutters
Press **Import** (or drop a picture on the window). PNG works best: transparent PNGs give a perfect outline;
JPGs and other pictures work by finding the background, or by dark / light. SVGs work too.
Use the brush to add or erase parts of the outline, then **Add cutter**. Custom cutters live under *Custom*.

## Running from source
    npm install
    npm start
Double-click `start.command` (Mac) or `start.bat` (Windows). On a Mac it makes one branded copy of Electron named
"Desktop Cookie Cutter", so the Screen Recording permission is granted once, to the app itself, and survives code edits.
The window has an **Allow screen capture** bar that walks you through it. The menu-bar icon shows/hides the window and unequips the cutter.

## Files
main.js (windows, capture, saving) · capture.js (screen grab + masking) · metal.js (3D tin cutter) ·
stamp.js (the animation timeline) · scene.js / overlay.js (overlay renderer) · designer.js + trace.js (picture to outline) ·
shapes.js (built-in cutters) · index.html / app.js / app.css (library window) · test.js (`npm test`)
