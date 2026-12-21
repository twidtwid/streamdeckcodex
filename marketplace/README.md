# DeckMeter artwork

Run `npm ci` and `npm run marketplace:media` from the repository root with
Node.js 24+, ImageMagick and librsvg on your PATH. The same command refreshes
the social preview and the Marketplace artwork.

| File                                           | Pixels     | Content                             |
| ---------------------------------------------- | ---------- | ----------------------------------- |
| `assets/social-preview.png` and `.jpg`         | 1280 × 640 | GitHub preview                      |
| `marketplace/media/thumbnail.png`              | 1920 × 960 | Three providers on a 3×3 grid       |
| `marketplace/media/gallery-01-live-status.png` | 1920 × 960 | Quota and context                   |
| `marketplace/media/gallery-02-controls.png`    | 1920 × 960 | Permission modes                    |
| `marketplace/media/gallery-03-workflows.png`   | 1920 × 960 | Stream Deck + touch strip and dials |
| `marketplace/media/gallery-04-key-actions.png` | 1920 × 960 | Local processing and privacy        |
| `marketplace/media/app-icon.png`               | 288 × 288  | Maker Console icon                  |

The gallery keeps its original filenames for existing links. The generator
renders sample values through the plugin's SVG functions and reads the dial
layout from the plugin. All examples use synthetic data. The illustrated
nine-key layout is one way to arrange the actions. It is not a bundled profile.

Check the columns against [the layout guide](../README.md#build-a-33-layout).
Claude Code uses peach, Codex cyan and Antigravity violet. Read down each
column for usage, context and permissions. Antigravity has dedicated keys.
The shared profiles and Plus dial examples cover Claude Code and Codex.

Before uploading, compare the generated images with the [listing](LISTING.md)
and complete the [Marketplace checklist](../MARKETPLACE.md). GitHub's social
preview is a separate repository setting.
