# Artwork and provenance

All four Mage characters remain the exact options from the animated review. The approved environment imports are documented below. No paid asset, subscription or new game dependency was needed. Total cost remains **₹0 / $0**.

## CraftPix — Wanderer, Fire and Lightning

Pack: **Free Wizard Sprite Sheets Pixel Art**, creator **CraftPix**.

- Original source: https://craftpix.net/freebies/free-wizard-sprite-sheets-pixel-art/

- Creator's original download: https://free-game-assets.itch.io/free-wizard-sprite-sheets-pixel-art

- Exact licence: **CraftPix Freebie Products**, sections 2.1–2.2 at https://craftpix.net/file-licenses/

- Commercial game use and modifications: permitted. Attribution: not required, credited in-game and here.

- Finished-game distribution permitted. Standalone art resale/redistribution and asset-export applications prohibited.

Active used files are in `public/art/mages/wanderer/`, `fire/` and `lightning/`. Each original PNG is copied byte-for-byte from the reviewed download. Each character uses its own real cast and effects: Wanderer Magic_arrow / Charge_2 travel / Charge_1 impact; Fire Fireball / Charge travel and impact; Lightning Light_ball / Charge travel and impact. Flame jet, lightning beam, sword attacks and sphere abilities have not been added.

## LuizMelo — Wizard

Pack: **Wizard Pack**, creator **LuizMelo**.

- Original source/download: https://luizmelo.itch.io/wizard-pack

- Exact licence: **CC0 1.0 Universal**, https://creativecommons.org/publicdomain/zero/1.0/

- Commercial use, modification and redistribution permitted. Attribution not required; creator credited.

Seven used character PNGs in `public/art/mages/wizard/` remain byte-identical: Idle, Run, Jump, Fall, Attack2, Hit and Death. The actual downloaded idle has six 231×190 cells. This art is uniformly displayed at 0.75×, preserving aspect ratio and a body height comparable with the other Mages.

The pack has no independent projectile/impact strip. Two derived game-ready sheets in `wizard/derived/` extract **only the original white/purple Attack2 spell pixels**. The source sheet is unchanged. Projectile cells come from Attack2 source frames 3,4,5; impact/dissipation cells from frames 5,6,7. The preparation script masks the documented spell palette and right-hand effect region, separates the largest projectile component from the staff spark, and centres pixels into 96×96 cells by translation only. No interpolation, resizing, recoloring, invented frames or Ranger/CraftPix effects are used. Source hash, pixel palette, frame mapping and recipe are recorded in the manifest. This is a licensed derivative of the reviewed artwork, not a claim that independent effects shipped in the source pack.

## Manifest and preparation

`public/art/mages/manifest.json` and each Mage's manifest record source URLs, licence/permissions, SHA-256 values, exact cell slicing, frame ranges/rates, pivots, world-body dimensions, casting positions and missing-sheet mappings. The 31 used PNGs are reproducibly prepared by `python tools/prepare-mage-roster.py` from already-verified local archives. Pillow is an existing QA tool, not a game dependency. The script performs no network or payment operation.

Original ZIP/PSD files stay in private source staging; historical reviewed copies remain in the inactive archives. No raw asset download/export UI or standalone asset pack is supplied. Production includes only artwork used by the actual four-Mage game.

Native character cells are 128×128 for CraftPix and 231×190 for Wizard. All have a 28×60 world-space collider independent of artwork. Source-specific foot pivots are explicitly set on Phaser frames for correct mirroring. Projectile/impact pivots follow the source alpha bounds, so blank sprite padding does not offset the visual collision point.

The CraftPix characters have no separate falling or respawn sheets: falling uses actual descending Jump cells 5–6 and respawn returns to Idle. Wizard has a real two-cell Fall sheet but no separate respawn sheet. The native clip registry remains separate from the new signature mechanics. Current distinct basics and signatures, provisional tuning and approved initial cooldowns are documented in UNIQUE-COMBAT.md; final damage/cadence balance remains unapproved.

The passive target, health case and hazard artwork are unchanged; the arena environment is upgraded as documented below. Ranger/Brawler remain archived and absent from runtime textures and UI. Phaser/React/Vite and existing dependencies retain their licences. No backend, publishing or deployment was introduced.

## Approved environments — v0.14.0

User-approved direction: A as the main map, B and C as alternate maps. All three use their own art family; they share geometry only. Total cost: ₹0 / $0. No AI artwork or unrelated substitute asset pack is used.

| Map                | Creator / exact original                                                                                                                           | Licence / permissions                                                                                                                                                 | Used files |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| A · Arcane Skywood | CraftPix, [Free Platformer Game Tileset Pixel Art](https://craftpix.net/freebies/free-platformer-game-tileset-pixel-art/), original download 92828 | [CraftPix Freebie Products](https://craftpix.net/file-licenses/): commercial use and modification permitted; credit optional; no standalone art redistribution/export | 10 PNGs    |
| B · Rune Marsh     | CraftPix / Free Game Assets, [Free Swamp Game Tileset Pixel Art](https://craftpix.net/freebies/free-swamp-game-tileset-pixel-art/)                 | Same CraftPix Freebie Products terms                                                                                                                                  | 13 PNGs    |
| C · Gothic Citadel | Ansimuz, [GothicVania Town](https://ansimuz.itch.io/gothicvania-town), free base ZIP                                                               | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): commercial use, modification and redistribution permitted; no required credit                          | 9 PNGs     |

Only the 32 used environment PNGs and provenance manifest are shipped. Original archives stay in private source staging, separate from game packages. No paid GothicVania Plus content, music, NPCs, demo code, PSD files, coupons or resource forks are imported. The source's misspelled `chuch.png` is the church actually present in the free base ZIP. No castle, tower or animation is claimed where the chosen pack does not contain it. The similarly named itch Exclusion Zone tileset is a different pack and was rejected as a substitute for A.

The manifest `public/art/environments/manifest.json` records each source archive SHA-256, original file names and hashes, exact native sizes, crop rectangles, attribution policy and source URLs. `tools/prepare-environments.py` produces small terrain atlases by copying native cells and crops prop pixels without repainting. A/B terrain uses native 32px cells; C's native 16px terrain is uniformly displayed at 2× to fit the shared 32px slab. Backgrounds preserve aspect ratio. Transparent prop bounds define bottom/centre origins to prevent hovering or stretched art.

A's floating crystal uses its actual six 160×128 frames in source order, one every 150ms as specified by the pack's Tiled animation. B's Rune uses the source's four 16×16 cells at a presentation rate of 6fps. C uses static scenery; no invented C animation is added. Fourteen bounded faint ambient points are code-rendered, not represented as source sprite effects. Reduced motion freezes the decorative animation and ambient pulse.

## Tactical foliage and physical cover — v0.15.0

Fifteen additional used PNGs in `public/art/tactics/` are prepared only from the already downloaded original packs. No new download, dependency or purchase is required; total cost remains ₹0 / $0. `public/art/tactics/manifest.json` records every original hash, source URL, exact crop/tile recipe, transparent trim, per-file licence and native collision parts. `tools/prepare-tactics.py` is reproducible from the private existing originals.

- **A / Skywood:** three isolated native shrub crops from CraftPix Objects.png; stone wall, pillar and low masonry assembled from native opaque stone cells in the same pack's Tileset.png. Native pixels are copied, cropped, tiled and transparently trimmed; no artwork is painted or stretched.

- **B / Marsh:** the Swamp pack's actual Bushes 1,5,6, Stones 1,2 and fallen-log Ridges 3. Their source colours and proportions are preserved. CraftPix Freebie Products terms apply.

- **C / Citadel:** native Town crate and wall-b cells form wooden crates, a stone wall and a pillar, under CC0. The Town base pack contains no separate shrub sprites; C therefore uses the already licensed Swamp foliage, with a muted runtime tint to fit the town palette. These foliage files remain **CraftPix-licensed**, not CC0. The per-file tactical manifest keeps those rights distinct.

Solid shapes are conservative horizontal bands derived from opaque native pixels, transformed with the same uniform scale and horizontal mirroring as the art. Bush zones are independent non-solid rectangles, not collision meshes. Gold base brackets and the foliage transparency are code-rendered presentation; no unrelated spell or ability effect is added. All wall impacts use the selected Mage's existing reviewed impact animation.

## Dense-bush rendering correction — v0.15.1

No additional original artwork was imported. A cached canopy texture composes five native leafy shrub images at uniform scales, with nearest-pixel sampling. It preserves source proportions and transparency. Both background and opaque foreground foliage use that identical texture, so entering/exiting does not pop the bush shape. The foreground copy renders at depth 11 above the character at depth 10. Small shrubs remain cosmetic.

`tools/measure-mage-visibility.py` reads every real idle/run/jump/fall/cast/hurt/death source frame and records its opaque world bounds and hash in `src/game/mage-visibility.json`. Both facings are covered by a fixed symmetric envelope. No character sheets, spell effects or source pixels were changed. Per-file existing CraftPix/CC0 rights continue to apply; no download, purchase, subscription or new dependency was required.

## Four unique combat systems — v0.16.0

Ansimuz / Luis Zuno **Gothicvania Magic Pack 9**: creator upload https://opengameart.org/content/gothicvania-magic-pack-9 and publisher https://ansimuz.itch.io/gothicvania-magic-pack-9 . **CC0 1.0**, optional credit. Original archive public-license.txt confirms commercial use, modification and redistribution. Used original strips: spark (7 cells), Fire-bomb (14), Lightning (10), Dark-Bolt (11). Native files remain byte-identical; hashes, cell sizes and measured opaque pivots are in public/art/signatures/manifest.json. Fire impacts use actual orange cells 8–13; arbitrary chain paths and trails are original time-varying Phaser geometry, not fabricated source frames or stretched vertical lightning.

Mira Forge **Free Pixel Magic Circles**, free Arcane Rift Floor: https://miraforge.itch.io/free-pixel-magic-circles . Exact **custom commercial licence v1.0**, not CC0, retained in public/art/signatures/MIRA-FORGE-LICENSE.txt. Personal/commercial game inclusion and modification permitted; credit optional. No standalone asset-pack redistribution/resale or false authorship. Only the four original 128×64 strips are used: charge 12 cells, idle 16 (native loop), activate 10, dissipate 10, all 12 fps. Game display is uniform integer 2×. The archive and native file hashes and selected paths are recorded in rune-manifest.json. The creator documents deterministic procedural authoring and no AI image/video/audio models. Credit: Magic circle by Mira Forge. No paid Complete files, paid trial, raw pack export or asset download UI.

Existing source PNGs remain unchanged. Eight genuinely animated new strips fill the activation, impact and persistent rune-loop needs. Original source ZIPs remain private. Detailed effects, balance, screenshots and verification: UNIQUE-COMBAT.md. Total cost remains ₹0 / $0.

## Original interface icons (v0.17.0)

The 22 decorative SVG icons in `src/UIIcon.tsx` are original project-authored vector geometry, not downloaded from an icon pack. They use a transparent 24 x 24 viewBox and inherit the interface color. No third-party artwork, fonts or attribution obligations were introduced for these icons; cost is zero. The icon manifest, geometry checks and actual-game previews are recorded in `../../work/ui-overhaul/`. Existing character, arena and effect sources/licences above remain unchanged.

## SORCERIFT branding

The SORCERIFT logo was supplied and explicitly approved by the user for this game. Original: `archive/branding/sorcerift/Sorcerift Fantasy Rift Logo.png`. Responsive WebP derivatives preserve transparency/aspect ratio; the full-size derivative is pixel-identical wherever visible. Crystal favicon derivatives isolate actual supplied pixels. No new third-party licence or ownership claim is inferred. Provenance: `public/brand/manifest.json`. No purchase or generated replacement art.

## Home-screen environment (23 November 2026)

`public/art/ui/home-world.webp` is new environment-only artwork generated for SORCERIFT using the built-in OpenAI image tool. It contains no UI, text, logos or characters. The original PNG and SHA-256 provenance are archived in `archive/ui/home/`; this is not a downloaded third-party pack and is not labelled CC0. Existing Mage sprite sheets and the user-supplied SORCERIFT logo are reused unchanged under their previously documented terms. The menu feedback tones are synthesized by the original Web Audio code in `src/menuAudio.ts`; no third-party sound files or paid API were used. No assets were purchased.

## Mages-screen floating platform (23 November 2026)

`public/art/ui/mage-island.webp` is an environment-only transparent floating platform generated for this screen with the built-in OpenAI image tool. Original PNG and SHA-256 provenance: `archive/ui/mages/`. The 1983 x 793 lossless WebP preserves the source alpha channel exactly. This is generated project artwork, not a third-party CC0 asset pack. Existing four Mage sheets, ability icons, shared home environment and user-supplied logo are reused unchanged; no generated character artwork, new third-party licence or asset purchase was introduced. See `MAGES-SCREEN-REDESIGN.md`.

## Arenas selection previews (23 November 2026)

`public/art/ui/arena-cards/` contains lossless WebP screenshots of the actual running Arcane Skywood, Rune Marsh and Gothic Citadel Practice arenas. Original PNGs, capture diagnostics and hashes are archived in `archive/ui/arenas/`; source and derivative pixels were compared exactly. A capture-only stylesheet hides the React HUD, without changing the game camera or simulation. These are previews of the existing arena and Mage artwork under the licences already documented above, not newly generated environments or a new asset pack. Existing attribution remains in place. The shared home scenery, supplied logo and authored UI icons are reused unchanged. No purchase or third-party asset download was made. Capture tool: `tools/capture-arena-cards.mjs`.

## Visual Guide diagrams (23 November 2026)

The instructional joystick, keycap, jump, cover/health and four targeting sketches in `src/GuideScreen.tsx` and `src/guide-screen.css` use original CSS/SVG geometry and the existing authored UI icons. These are teaching diagrams, not gameplay animation assets. Existing native Mage idle sheets, home background and supplied SORCERIFT logo are reused unchanged. No image generation, external asset download, new dependency or purchase was used. The Guide Credits dialog retains CraftPix, LuizMelo and Ansimuz attribution; full existing licences and provenance remain above.

## Playable moonlit-rift scenery (24 November 2026)

`public/art/rift/` contains three environment-only images made with the built-in OpenAI image tool for this game: distant moon/castle sky, transparent blossom tree, and transparent dense bush. These follow the existing generated Home artwork; they are not a purchased pack and are not labelled CC0. Original PNGs and complete prompts are archived in `archive/art/rift-theme/`. The manifest records hashes, dimensions, meaningful alpha bounds and root anchors. Lossless WebP encoding is checked pixel-for-pixel against each original; no source pixels are repainted. Alpha below 16 is ignored only when defining frame bounds, to exclude nearly invisible generated padding noise.

The existing generated `art/ui/mage-island.webp` is reused byte-identically. Phaser uses explicit native source frames for the solid top and the full source image for hanging stone roots, always scaled uniformly. Decorative undersides are bounded above lower walkways and render behind Mages; they do not add collision. Each arena retains its approved 19 platforms, original cover geometry and dense-bush zones. Purple foliage uses a compact 200 x 88 back/front canopy arrangement after the size follow-up; aligned hiding zones require deep entry. Full-character concealment remains an explicit gameplay rule. Original cover art and actual crystal/rune strips retain their previously documented licences and animation frames.

Original environment files remain preserved. Superseded sky/tree/building and shrub textures are omitted from the runtime loader so both art families are not resident together. All three arenas use the moonlit visual family, with lavender Skywood, cool-blue Marsh and darker violet Citadel palettes. The HUD's gold corner lines are original CSS/SVG geometry. No new character or spell artwork, library, paid API, service upgrade or deployment was introduced.

The three Arenas gallery cards were refreshed from actual 1000 x 850 Practice canvas captures of this theme. Lossless derivatives are pixel-identical to those new screenshots; current hashes and diagnostics are in `archive/ui/arenas/provenance.json`. Previous captures and provenance remain in `archive/ui/arenas/before-rift-2026-11-24/`.

## Vegetation readability refinement (25 November 2026)

Existing images and source artwork are unchanged. Bushes are recomposed from complete, uniformly scaled source plants: visible clumps are approximately 108 x 42 world pixels instead of the previous 200 x 88 composition. Decorative shrubs are capped at 14 px, with varied native-scale sizes. Existing hiding-zone data, visibility rules and back/front switching are preserved; low decorative shrubs render behind characters. This does not add or remove gameplay concealment.

Decorative tree heights are 104 px in Skywood, 86 px in Marsh and 92 px in Citadel (about 60% smaller), with fewer foreground placements. Two low-contrast parallax grove layers reuse the same tree artwork at 10–16% opacity behind the platforms. The original castle, mist, distant islands, stones and crystal/rune animations remain. Sparse tiny grass, flowers and broken moss accents are original static Phaser pixel geometry, drawn behind combat sprites; Marsh uses greener, more frequent grass and Citadel uses the sparsest planting. No new image generation, download, licence, purchase or dependency was introduced.

Only `world.ts`, `tacticalRenderer.ts` and `riftArt.ts` change runtime presentation. Collision, platform and spawn data, character art, camera, gameplay, mobile controls and multiplayer code remain byte-identical to the pre-refinement snapshot. Actual desktop and 844 x 390 phone captures for all three arenas, elevated views and validation records are in `../../work/vegetation-refinement/`.

## Living cosmetic environment (25 November 2026)

Existing images, licences and native animation strips remain unchanged. `livingRenderer.ts` authors small wooden props, urns, crystal facets, distant bird silhouettes, vines, debris, dust and water ripple geometry directly in Phaser. Its soft mist texture is generated locally in a canvas. These are original procedural environment visuals, not newly downloaded packs, copied sprite-sheet frames, or new CC0 claims. The existing castle/waterfall backdrop receives animated ripple and splash overlays aligned to its painted water. No new third-party assets, image-generation calls, dependencies or purchases were introduced.

The renderer shares fixed particle pools (32 phone / 64 desktop) across ambient and impact effects. The existing Reduced motion setting freezes ambient motion and disables particles. Shared breakable state is server-owned via the existing authoritative MatchSimulation, snapshots and checkpoints; it never enters collision or damage calculations. Practice uses the same cosmetic model and renderer. Original solid cover, refined vegetation scale, bush rules and all gameplay balance remain intact.

Actual before/after captures, three arena viewport pairs, two-client verification, playable recordings, isolated movement measurements and a complete modified-file report are in `../../work/living-arenas/verification.json`. Local-only visual review: http://127.0.0.1:4176/ . No deployment was performed.

## Destructible collision and atmospheric correction (25 November 2026)

This correction supersedes the cosmetic-only collision and active bush hiding statements above. Intact crates, barrels and urns now participate in the existing shared swept-projectile collision pipeline, consuming the real projectile and taking one deduplicated hit. Break limits remain 3/3/2. Destroyed props immediately leave that pipeline. The authoritative Online simulation owns the same state, snapshots and checkpoints. Original Fireball splash remains; its cosmetic explosion does not apply an additional environmental hit. Grounded Meteor interactions retain their existing area radius and static-world line of sight.

Each arena now has eight decorative bush groups instead of fourteen (43% fewer), with one small plant per group and no active hiding zones. Existing source artwork, opaque cover geometry, platform layout, movement, spell statistics, signature abilities, health, HUD and touch controls remain unchanged.

The original local procedural mist texture now has five soft radial wisps, rendered in three slowly drifting background layers. Bounded purple, cyan and warm fireflies pulse and float near plants and crystals using the existing graphics renderer. Reduced motion freezes mist and disables the fireflies. These are original procedural effects using existing rendering primitives; no downloaded art, licence changes, dependencies, image generation or purchases were introduced.

Actual desktop/phone captures for all three arenas, six playable gameplay recordings, two-client Online synchronization, preservation hashes and verification results are recorded in `../../work/living-fix/verification.json`. Corrected local review: http://127.0.0.1:4177/ . No deployment was performed.

## Incremental gameplay and UX improvements (25 November 2026)

Native Mage sheets, casting/projectile/impact/ability animations and all environmental artwork remain unchanged. The new landing/double-jump/impact confirmation rings and labels are original bounded Phaser graphics/text, not fabricated sprite-sheet frames. Opt-in short per-Mage spell/impact tones extend the existing Web Audio synthesizer using sine/triangle oscillators; they are original synthesized sounds, not a downloaded or licensed audio pack. Voices are capped and disconnected after playback. Existing sound muting, Reduced motion, low-effects and zero-shake preferences control the presentation.

The optional Practice-only Portal Shift lab uses original animated geometric rings and countdown labels, existing collision-safe placement utilities and unchanged platforms. It is disabled by default and after restart; it is not an Online feature or a Mage ability. Cosmetic mastery badges/titles are original interface text and symbols saved in versioned browser-local data; no character statistics are modified. No third-party assets, purchases, paid services, new dependencies or deployment were introduced.

The implementation plan and audit are in `IMPROVEMENT-PLAN.md`; evidence, screenshots and per-phase verification are in `../../work/game-improvements/`.

## Phase 10: expanded arenas (25 November 2026)

The three existing arenas now use distinct 4608 x 1792 geometry rather than the historical shared 19-platform layout described above. Arcane Skywood has 21 physical surfaces; Rune Marsh and Gothic Citadel have 20 each. Original terrain, cover, character, crystal/rune and magic-effect PNGs remain unmodified. The existing Citadel `church.png` and `house.png` (Ansimuz, CC0, provenance above) are loaded for recessed fortress scenery. Original procedural masonry, open arches, roots and timber dressing add no collision. Walkable platform caps match the selected authoritative rectangles. No new third-party assets or purchases.

Arena card replacements are derivatives of actual running Phaser canvas captures of the expanded maps. Earlier cards and their provenance are archived under `archive/ui/arenas/before-phase10/`. Updated capture metadata and SHA-256 hashes are in `archive/ui/arenas/provenance.json`. The overview camera is changed only for capture; player, collision and combat state are not rewritten. Gameplay zoom remains unchanged.

## Phase 11 Survival (29 November 2026)

No new raster assets, external downloads, purchases or licences. Scouts reuse Wanderer, Hunters reuse Lightning and Guardians reuse Wizard. Rift Sentinel uses the existing Wanderer sheets with violet tint and original animated runic armor plates; Thorn Warden uses Wizard with green runes/root warnings; Cursed Archmage uses Fire with crimson/violet accents. Boss art scales uniformly to 1.35 times the retained Mage scale; collision bodies and native animation frame order remain unchanged. All attacks and activation/impact effects reuse the existing documented Mage and Ansimuz CC0 signature sheets. Telegraphs, armor, health bars and ground roots are original lightweight procedural graphics, not fabricated sprite-sheet frames. Existing character/arena/FX source PNGs are unchanged.

## Phase 14 game audio

The audio in `public/audio/` is first-party, original synthesized music, ambience and sound design created for SORCERIFT. The deterministic generator is `tools/render-sorcerift-audio.py` and the timestamp and format index is `src/audio/assets.json`. The 68 cues share one bank (Ogg Vorbis and WAV fallback). The 15 playable media entries are provided as Ogg Vorbis with MP3 fallbacks. The project contains no third-party audio recordings or samples from this work and has no external audio attribution requirement. NumPy and FFmpeg are offline authoring tools. The application loads the encoded files directly using Web Audio and adds no runtime packages. See `PHASE14-REPORT.md` for the cue and track inventory.

## Phase 15 environment art

The architectural stonework, platform facings, root shapes, atmospheric wisps, glow and distant silhouette bands are first-party procedural art authored for the existing arenas. Their source is in `src/game/architecture.ts`, `src/game/masonryArt.ts` and `src/game/atmosphere.ts`. Phaser bakes cached textures locally. There are no new downloaded, generated-service or purchased raster files. The established painted rift art and Ansimuz CC0 Citadel buildings retain the provenance above. These layers contain no collision geometry.
