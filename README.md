# Emotecraft Converter

Converts Blockbench / GeckoLib animation `.json` into `.emotecraft`, entirely in the browser.

    npm install
    npm run dev
    npm test

Format notes: [FORMAT.md](FORMAT.md)

Limits: Molang expressions are rejected; catmullrom and bezier easings become linear;
sounds and particles are not converted; timing snaps to 20 ticks per second.
