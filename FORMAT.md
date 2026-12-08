# The .emotecraft binary format

All numbers are big-endian. Strings are `i32 byteLength` + UTF-8.

Sources: Emotecraft (`EmotePacket`, `EmoteHeaderPacket`, `EmoteIconPacket`),
PlayerAnimationLibrary (`LegacyAnimationBinary`, `AnimationLoader`), and the reader in
makarworld/EmoteCraftTSViewer (`src/parser/emote-binary.ts`).

Do not copy the viewer's `emote-binary-serialize.ts`: it writes little-endian data in a
different layout, which neither Emotecraft nor the viewer's own reader can load.

## Container
    i32 networkVersion (8)
    u8  purpose (0x10 = file)
    u8  packetCount
    packetCount × { u8 id, u8 version, i32 size, size bytes }

| id   | content |
|------|---------|
| 0x00 | animation (below) |
| 0x11 | header v1: name, description, author, each a JSON text component (`"Name"`) |
| 0x12 | icon v0x12: i32 length, PNG |

Newer Emotecraft also writes a 0x99 animation packet. This converter writes 0x00, which
older and newer builds read.

## Animation packet (versions 3 and 4)
    i32 currentTick, beginTick, endTick, stopTick
    u8  isLoop
    i32 returnTick (+1)
    u8  easeBeforeKeyframe, nsfw, keyframeSize (9 in v3, 13 in v4)
    i32 partCount
    partCount × { string partName (camelCase), axes }
    16 bytes UUID

Axes, in order: x y z, pitch yaw roll, [bendDirection bend], scaleX scaleY scaleZ.
Bend axes exist for every part except head, leftItem and rightItem.

    axis     = u8 enabled, i32 count, count × keyframe
    keyframe = i32 tick, f32 value, u8 easing, [f32 easingArg, v4 only; NaN = none]

Versions 1 and 2 (read by the viewer, not written here) have no scale axes. Version 1 also
has no enabled byte (count -1 means disabled) and a fixed list of six unnamed parts.

## GeckoLib JSON → binary
- tick = floor(seconds × 20)
- rotation: degrees → radians; values are not wrapped (540 stays 540)
- position: Y is negated, except on `body`
- `body`: X position, pitch and yaw are negated; positions are divided by 16
- pivots added to positions: rightArm (-5, 2, 0), leftArm (5, 2, 0),
  rightLeg (-1.9, 12, 0.1), leftLeg (1.9, 12, 0.1)
- items: Y/Z swapped, X position and all rotations negated
- cape: X and Z position, pitch and roll negated
- `torso` is the chest; `body` moves the whole player
