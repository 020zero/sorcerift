import { ArenaSounds } from '../audio/arenaSounds';
import { gameAudio, mageCue } from '../audio/gameAudio';
import { basicAim, guideEndpoint } from './aimGuidance';
import { graphicsLifecycle } from '../performance/graphicsLifecycle';
import { perf } from '../performance/browser';
import { PortalLab } from './portalLab';
import { ArenaFeedback } from './feedback';
import { controlPreferences } from '../controlPreferences';
import { TARGETING } from './targetingConfig';
import { phaseBounds, phaseTouchPoint } from './phaseShift';
import { Signatures } from './signatures';
import { makeSignatureVisuals, prisonFrame, prisonCaption } from './signatureVisuals';
import { queueAbilityFx, makeAbilityFx } from './abilityFx';
import type { SignatureInput } from './signatureInput';
import type { AimPreview } from './targeting';
import { queueTacticalAssets, validateTacticalAssets } from './tacticalAssets';
import { makeTacticalScenery } from './tacticalRenderer';
import {
  tacticsFor,
  coverPartsFor,
  concealmentFor,
  MAGE_VISIBILITY,
  type CoverPart,
} from './tactics';
import Phaser from 'phaser';
import { makeWorld } from './world';
import { getMapId, type MapId } from './maps';
import { queueEnvironmentAssets, validateEnvironmentAssets } from './environmentAssets';
import { makePracticeTextures } from './art';
import {
  CHARACTERS,
  getMageId,
  mageTexture,
  mageAnimation,
  type MageClip,
  type MageId,
} from './characters';
import { CharacterCombat } from './uniqueCombat';
import { queueMageSheets, registerMageAnimations } from './mageAssets';
import {
  EMPTY_TOUCH,
  MOVEMENT,
  RULES,
  SPAWNS,
  WORLD,
  ARENA_FLOOR_Y,
  platformsFor,
  spawnsFor,
  pickupBoxesFor,
  arenaFor,
  type GameBridge,
  type GameSnapshot,
  type TouchInput,
} from './config';
import { TARGET, type Box } from './combat';
import { PlayerLife, DamageTrial, TRIAL, touchesTrial } from './life';
import { HealthPickup, HEALTH_PICKUP } from './pickup';
import { horizontalVelocity } from './movementFeel';
import { JumpController } from './jump';
import { SPELL_VISUALS, spellEffectScale } from './spellVisuals';
interface Callbacks {
  ready: (bridge: GameBridge) => void;
  snapshot: (state: GameSnapshot) => void;
  pause: (value: boolean) => void;
  error: (message: string) => void;
}

export class Arena extends Phaser.Scene {
  private platformGroup!: Phaser.Physics.Arcade.StaticGroup;
  private extraPacks: HealthPickup[] = [];
  private extraPackArt: { image: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }[] = [];
  private tacticalScenery!: ReturnType<typeof makeTacticalScenery>;
  private coverGroup!: Phaser.Physics.Arcade.StaticGroup;
  private coverParts: CoverPart[] = [];
  private spellObstacles: readonly (Box | CoverPart)[] = [];
  private concealment = { concealed: false, zoneId: '', coverage: 0, alpha: 1 };
  private player!: Phaser.Physics.Arcade.Sprite;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private environment!: ReturnType<typeof makeWorld>;
  private spawnPulse!: Phaser.GameObjects.Ellipse;
  private target!: Phaser.GameObjects.Image;
  private targetLabel!: Phaser.GameObjects.Text;
  private trialPad!: Phaser.GameObjects.Image;
  private trialLabel!: Phaser.GameObjects.Text;
  private pickupImage!: Phaser.GameObjects.Image;
  private pickupLabel!: Phaser.GameObjects.Text;
  private pickupGlow!: Phaser.GameObjects.Ellipse;
  private lifeEffects!: Phaser.GameObjects.Graphics;
  private aimGuide!: Phaser.GameObjects.Graphics;
  private spellSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private impactSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private characterId: MageId = 'wanderer';
  private mapId: MapId = 'skywood';
  private get character() {
    return CHARACTERS[this.characterId];
  }
  private animation(state: MageClip) {
    return mageAnimation(state, this.characterId);
  }
  private texture(state: MageClip) {
    return mageTexture(state, this.characterId);
  }
  private combat = new CharacterCombat();
  private signature = new Signatures(this.combat);
  private signatureSprites!: ReturnType<typeof makeAbilityFx>;
  private signatureVisuals!: ReturnType<typeof makeSignatureVisuals>;
  private trails!: Phaser.GameObjects.Graphics;
  private fieldSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private fieldLabel!: Phaser.GameObjects.Text;
  private seenFireImpacts = new Set<number>();
  private meteorSprites = new Map<number, Phaser.GameObjects.Sprite>();
  private drillSprites = new Map<
    string,
    { image: Phaser.GameObjects.Image; label: Phaser.GameObjects.Text }
  >();
  private skillInput: SignatureInput | null = null;
  private skillPreview: AimPreview | null = null;
  private life = new PlayerLife();
  private trial = new DamageTrial();
  private pickup = new HealthPickup();
  private portalLab = new PortalLab();
  private portalArt!: Phaser.GameObjects.Graphics;
  private portalLabels: Phaser.GameObjects.Text[] = [];
  private feedback!: ArenaFeedback;
  private sounds = new ArenaSounds();
  private landingSpeed = 0;
  private shieldCueAt = -Infinity;
  private wasGrounded = true;
  private feedbackImpact = -1;
  private graphicsLost = false;
  private activePractice = false;
  private pausedPractice = false;
  private finished = false;
  private elapsed = 0;
  private lastHud = -1;
  private jumps = new JumpController();
  private jumpQueued = false;
  private reducedMotion = false;
  private previousBody: Box | undefined;
  private touchInput: TouchInput = { ...EMPTY_TOUCH };
  private touchJumpHeld = false;
  private aimSource: 'facing' | 'stick' | 'mouse' = 'facing';
  private stickAimAngle: number | null = null;
  private stickFacing = 1;
  private mouseAimPoint = { x: 0, y: 0 };
  private mouseCasting = false;
  private attackQueued = false;
  private aimAngle = 0;
  private leadPoint: { x: number; y: number } | null = null;
  constructor(private callbacks: Callbacks) {
    super('arena');
  }
  preload() {
    queueAbilityFx(this);
    queueMageSheets(this);
    queueEnvironmentAssets(this);
    queueTacticalAssets(this);
    this.load.on('loaderror', (file: Phaser.Loader.File) =>
      this.callbacks.error(`Game artwork could not load: ${file.key}`),
    );
  }
  create() {
    this.feedback = new ArenaFeedback(this);
    this.portalArt = this.add.graphics().setDepth(9);
    for (let i = 0; i < 2; i++)
      this.portalLabels.push(
        this.add
          .text(0, 0, '', {
            fontFamily: 'monospace',
            color: '#ead1ff',
            backgroundColor: '#251442dd',
            fontSize: '13px',
          })
          .setOrigin(0.5)
          .setDepth(12)
          .setVisible(false),
      );
    this.fieldLabel = this.add
      .text(0, 0, '', {
        fontFamily: 'monospace',
        fontSize: '13px',
        color: '#dcc7ff',
        backgroundColor: '#1b263e',
      })
      .setOrigin(0.5)
      .setDepth(15);
    this.signatureSprites = makeAbilityFx(this);
    this.signatureVisuals = makeSignatureVisuals(this);
    this.trails = this.add.graphics().setDepth(12);
    this.environment = makeWorld(this);
    makePracticeTextures(this);
    try {
      registerMageAnimations(this);
      validateEnvironmentAssets(this);
      validateTacticalAssets(this);
    } catch (error) {
      this.callbacks.error(error instanceof Error ? error.message : 'Mage assets could not load.');
      this.scene.pause();
      return;
    }
    this.physics.world.setBounds(110, -150, WORLD.width - 220, WORLD.height + 300);
    const solids = (this.platformGroup = this.physics.add.staticGroup());
    for (const p of platformsFor(this.mapId))
      solids.add(this.add.rectangle(p.x, p.y, p.width, p.height, 0, 0).setOrigin(0));
    this.tacticalScenery = makeTacticalScenery(this);
    this.coverGroup = this.physics.add.staticGroup();
    this.setCoverGeometry();
    const spec = this.character;
    this.player = this.physics.add
      .sprite(SPAWNS[0].x, SPAWNS[0].y, this.texture('idle'), 0)
      .setOrigin(spec.art.origin.x / spec.art.width, spec.art.origin.y / spec.art.height)
      .setScale(spec.art.scale)
      .setDepth(10)
      .setCollideWorldBounds(true);
    this.applyCharacter();
    this.player.setMaxVelocity(MOVEMENT.speed, 1000);
    this.physics.add.collider(this.player, solids);
    this.physics.add.collider(this.player, this.coverGroup);
    this.player.play(this.animation('idle'));
    this.target = this.add
      .image(TARGET.x + TARGET.width / 2, ARENA_FLOOR_Y, 'training-target')
      .setOrigin(0.5, 1)
      .setScale(2)
      .setDepth(8);
    const labelStyle = {
      fontFamily: 'monospace',
      fontSize: '14px',
      color: '#efe2bd',
      backgroundColor: '#193136',
      padding: { x: 8, y: 6 },
      align: 'center',
    };
    this.targetLabel = this.add
      .text(TARGET.x + TARGET.width / 2, ARENA_FLOOR_Y - 110, 'TRAINING TARGET', labelStyle)
      .setOrigin(0.5)
      .setDepth(12);
    this.trialPad = this.add
      .image(TRIAL.x + TRIAL.width / 2, ARENA_FLOOR_Y, 'hazard-off')
      .setOrigin(0.5, 1)
      .setScale(2)
      .setDepth(7);
    this.trialLabel = this.add
      .text(TRIAL.x + TRIAL.width / 2, ARENA_FLOOR_Y + 40, 'DAMAGE TRIAL\nOFF · ARM IN PAUSE', {
        ...labelStyle,
        fontSize: '12px',
      })
      .setOrigin(0.5)
      .setDepth(12);
    const packX = HEALTH_PICKUP.x + HEALTH_PICKUP.width / 2;
    this.pickupGlow = this.add
      .ellipse(packX, ARENA_FLOOR_Y - 10, 70, 24, 0xb4dfbe, 0.16)
      .setDepth(7);
    this.pickupImage = this.add
      .image(packX, ARENA_FLOOR_Y, 'health-pickup')
      .setOrigin(0.5, 1)
      .setScale(2)
      .setDepth(8);
    this.pickupLabel = this.add
      .text(packX, ARENA_FLOOR_Y + 125, '', { ...labelStyle, fontSize: '12px' })
      .setOrigin(0.5)
      .setDepth(12);
    this.lifeEffects = this.add.graphics().setDepth(12);
    this.aimGuide = this.add.graphics().setDepth(9);
    this.spawnPulse = this.add
      .ellipse(SPAWNS[0].x, SPAWNS[0].y - 2, 53, 8, 0xb8d7aa, 0.22)
      .setDepth(9);
    this.keys = this.input.keyboard!.addKeys({
      left: 'A',
      right: 'D',
      leftArrow: 'LEFT',
      rightArrow: 'RIGHT',
      jump: 'SPACE',
      up: 'W',
      upArrow: 'UP',
    }) as typeof this.keys;
    this.input.keyboard!.clearCaptures();
    const onKey = (event: KeyboardEvent) => {
      perf.input();
      if (!this.activePractice) return;
      if (
        !this.pausedPractice &&
        ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)
      )
        event.preventDefault();
      if (event.code === 'Escape' && this.skillInput) {
        this.cancelSkill();
        return;
      }
      if (event.code === 'KeyQ' && !event.repeat) {
        event.preventDefault();
        this.abilityInput({ phase: 'start', source: 'mouse', x: 0, y: 0 });
      }
      if (event.code === 'Escape' && !event.repeat && !this.finished) {
        this.setPaused(!this.pausedPractice);
        this.callbacks.pause(this.pausedPractice);
      }
      if (event.code === 'KeyF' && !event.repeat) {
        event.preventDefault();
        this.requestAttack();
      }
      if (
        ['Space', 'KeyW', 'ArrowUp'].includes(event.code) &&
        !event.repeat &&
        !this.pausedPractice &&
        !this.life.dead
      )
        this.jumpQueued = true;
    };
    const onBlur = () => {
      if (this.activePractice && !this.finished) {
        this.setPaused(true);
        this.callbacks.pause(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (this.activePractice && this.sys.isActive() && event.code === 'KeyQ')
        this.abilityInput({ phase: 'release', source: 'mouse', x: 0, y: 0 });
    };
    const release = () => {
      this.mouseCasting = false;
    };
    const visibility = () => {
      if (document.hidden) onBlur();
    };
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      this.captureMouseAim(pointer);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.rightButtonDown()) this.cancelSkill();
      if (!this.skillInput && pointer.leftButtonDown() && this.captureMouseAim(pointer)) {
        this.mouseCasting = true;
        this.requestAttack();
      }
    });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    document.addEventListener('visibilitychange', visibility);
    this.scale.on('resize', this.resize, this);
    // Game.destroy emits destroy even when a scene never receives shutdown.
    const detachInput = () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      document.removeEventListener('visibilitychange', visibility);
      this.scale.off('resize', this.resize, this);
    };
    this.events.once('shutdown', detachInput);
    this.events.once('destroy', detachInput);
    graphicsLifecycle(this.game, (lost) => {
      this.graphicsLost = lost;
      if (lost && this.activePractice && !this.finished) {
        this.setPaused(true);
        this.callbacks.pause(true);
      }
      this.emitSnapshot();
    });
    this.showMenu();
    this.callbacks.ready({
      portalLab: (enabled) => {
        this.portalLab.reset(enabled);
        this.emitSnapshot();
      },
      ability: (input) => this.abilityInput(input),
      drill: (value) => {
        this.combat.setDrill(value);
        this.emitSnapshot();
      },
      movingTargets: (value) => {
        this.combat.moving = value;
        this.emitSnapshot();
      },
      start: (id, map) => this.startPractice(id, map),
      restart: () => this.startPractice(),
      menu: () => this.showMenu(),
      pause: (value) => this.setPaused(value),
      settings: (value) => {
        this.reducedMotion = value;
        this.resize();
      },
      touch: (input) => this.receiveTouch(input),
      attack: () => this.requestAttack(),
      jump: () => {
        if (this.activePractice && !this.pausedPractice && !this.life.dead && !this.finished)
          this.jumpQueued = true;
      },
      hazard: (value) => {
        if (this.activePractice && !this.finished) {
          this.trial.setEnabled(value);
          this.renderLife();
          this.emitSnapshot();
        }
      },
    });
  }
  private setCoverGeometry() {
    this.platformGroup.clear(true, true);
    for (const p of platformsFor(this.mapId))
      this.platformGroup.add(this.add.rectangle(p.x, p.y, p.width, p.height, 0, 0).setOrigin(0));
    this.coverGroup.clear(true, true);
    this.coverParts = coverPartsFor(this.mapId);
    this.spellObstacles = [...platformsFor(this.mapId), ...this.coverParts];
    for (const p of this.coverParts) {
      const object = this.add.rectangle(p.x, p.y, p.width, p.height, 0, 0).setOrigin(0);
      this.coverGroup.add(object);
      // Every cover rests on an unchanged solid platform. Side and top collision
      // protect the player; non-blocking undersides prevent tiny native rock lips
      // from cancelling an upward jump. Spells still trace every opaque face.
      (object.body as Phaser.Physics.Arcade.StaticBody).checkCollision.down = false;
    }
  }
  private applyConcealment() {
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    this.concealment = concealmentFor(
      body,
      tacticsFor(this.mapId).bushes,
      MAGE_VISIBILITY.characters[this.characterId],
      !this.activePractice,
    );
    this.player.setAlpha(this.concealment.alpha).setVisible(!this.concealment.concealed);
    this.tacticalScenery.setConcealedZone(this.concealment.zoneId);
    this.spawnPulse.setVisible(!this.concealment.concealed && !this.life.dead && body.blocked.down);
  }

  private requestAttack() {
    if (this.activePractice && !this.pausedPractice && !this.finished && !this.life.dead)
      this.attackQueued = true;
  }
  private clearInput() {
    this.cancelSkill();
    this.touchInput = { ...EMPTY_TOUCH };
    this.touchJumpHeld = false;
    this.jumpQueued = false;
    this.jumps.clearBuffer();
    this.mouseCasting = false;
    this.attackQueued = false;
  }
  private resetPlayer() {
    (this.player.body as Phaser.Physics.Arcade.Body).reset(
      spawnsFor(this.mapId)[0].x,
      spawnsFor(this.mapId)[0].y - 2,
    );
    this.player.setVelocity(0, 0).setFlipX(false);
    this.player.anims.resume();
    this.player.play(this.animation('idle'));
    this.jumps.reset();
  }
  private clearEffects() {
    this.feedback?.clear();
    this.feedbackImpact = -1;
    this.wasGrounded = true;
    for (const map of [this.spellSprites, this.impactSprites]) {
      for (const sprite of map.values()) sprite.destroy();
      map.clear();
    }
    this.aimGuide.clear();
    this.signatureSprites.clear();
    this.signatureVisuals.clearPreview();
    this.signatureVisuals.clearEvents();
    this.trails.clear();
    this.seenFireImpacts.clear();
    for (const sprite of this.meteorSprites.values()) sprite.destroy();
    this.meteorSprites.clear();
    for (const s of this.fieldSprites.values()) s.destroy();
    this.fieldSprites.clear();
    this.fieldLabel.setVisible(false);
  }
  private resetSession() {
    this.sounds.reset();
    this.shieldCueAt = -Infinity;
    this.landingSpeed = 0;
    this.portalLab.map = this.mapId;
    this.portalLab.reset();
    this.portalArt.clear();
    for (const label of this.portalLabels) label.setVisible(false);
    this.environment.resetLiving();
    this.clearInput();
    this.combat.reset();
    this.signature = new Signatures(this.combat);
    this.life.reset();
    this.trial.reset();
    this.pickup.box = pickupBoxesFor(this.mapId)[0];
    this.pickup.reset();
    this.extraPacks = pickupBoxesFor(this.mapId)
      .slice(1)
      .map((box) => new HealthPickup(box));
    for (const p of this.extraPackArt) {
      p.image.destroy();
      p.label.destroy();
    }
    this.extraPackArt = this.extraPacks.map((pack) => ({
      image: this.add
        .image(pack.box.x + 20, pack.box.y + 40, 'health-pickup')
        .setOrigin(0.5, 1)
        .setScale(2)
        .setDepth(8),
      label: this.add
        .text(pack.box.x + 20, pack.box.y - 18, 'HEALTH', {
          fontFamily: 'monospace',
          fontSize: '13px',
          color: '#c4edbc',
          backgroundColor: '#19332b99',
        })
        .setOrigin(0.5)
        .setDepth(12),
    }));
    const floor = arenaFor(this.mapId).floorY;
    this.pickupImage.setPosition(this.pickup.box.x + 20, floor);
    this.pickupGlow.setPosition(this.pickup.box.x + 20, floor - 10);
    this.pickupLabel.setPosition(this.pickup.box.x + 20, floor + 64);
    this.trial.box = { ...TRIAL, y: floor - 24 };
    this.trialPad.setPosition(TRIAL.x + TRIAL.width / 2, floor);
    this.trialLabel.setPosition(TRIAL.x + TRIAL.width / 2, floor + 40);
    this.previousBody = undefined;
    this.clearEffects();
    this.player.setAlpha(1).setVisible(true).clearTint();
    this.concealment = { concealed: false, zoneId: '', coverage: 0, alpha: 1 };
    this.tacticalScenery.setConcealedZone('');
    this.aimSource = 'facing';
    this.stickAimAngle = null;
    this.stickFacing = 1;
    this.aimAngle = 0;
    this.renderCombat();
    this.renderLife();
  }
  private applyCharacter() {
    const p = this.character;
    this.player.anims.stop();
    this.player
      .setTexture(this.texture('idle'), 0)
      .setOrigin(p.art.origin.x / p.art.width, p.art.origin.y / p.art.height)
      .setScale(p.art.scale);
    this.player.body!.setSize(p.body.width / p.art.scale, p.body.height / p.art.scale);
    this.player.body!.setOffset(
      p.art.origin.x - p.body.width / p.art.scale / 2,
      p.art.origin.y - p.body.height / p.art.scale,
    );
  }
  private startPractice(id: MageId = this.characterId, map: MapId = this.mapId) {
    this.mapId = getMapId(map);
    this.environment.setTheme(this.mapId);
    this.tacticalScenery.setMap(this.mapId);
    this.setCoverGeometry();
    this.characterId = getMageId(id);
    this.clearEffects();
    this.applyCharacter();
    this.combat = new CharacterCombat(this.characterId, this.mapId);
    this.signature = new Signatures(this.combat);
    this.activePractice = true;
    this.finished = false;
    this.elapsed = 0;
    this.lastHud = -1;
    this.resetPlayer();
    this.resetSession();
    this.setPaused(this.graphicsLost);
    this.resize();
    this.input.keyboard!.resetKeys();
    this.emitSnapshot();
    this.game.canvas.focus();
  }
  private showMenu() {
    this.activePractice = false;
    this.finished = false;
    this.pausedPractice = false;
    this.physics.world.resume();
    this.resetPlayer();
    this.resetSession();
    this.resize();
    this.emitSnapshot();
  }
  private setPaused(value: boolean) {
    if (!value && this.graphicsLost) return;
    this.pausedPractice = value;
    this.clearInput();
    if (value) {
      this.physics.world.pause();
      this.player.anims.pause();
    } else {
      this.physics.world.resume();
      this.player.anims.resume();
      this.input.keyboard!.resetKeys();
    }
    this.emitSnapshot();
  }
  private resize() {
    this.cancelSkill();
    const camera = this.cameras.main;
    const { width, height } = this.scale;
    if (this.activePractice) {
      const touch = matchMedia('(pointer: coarse)').matches || width <= 900;
      const zoom = touch
        ? Phaser.Math.Clamp(Math.min(height / 700, width / 1100), 0.38, 1.2)
        : Phaser.Math.Clamp(height / 840, 0.45, 1.4);
      camera
        .setBounds(0, 0, WORLD.width, WORLD.height)
        .setZoom(Math.max(zoom, width / WORLD.width, height / WORLD.height));
      this.targetLabel.setFontSize(Math.round(11 / zoom));
      this.trialLabel.setFontSize(Math.round(9 / zoom));
      this.pickupLabel.setFontSize(Math.round(9 / zoom));
      camera.startFollow(
        this.player,
        true,
        this.reducedMotion ? 1 : 0.12,
        this.reducedMotion ? 1 : 0.12,
        0,
        145,
      );
    } else {
      camera
        .stopFollow()
        .removeBounds()
        .setZoom(Math.max(width / 1920, height / 1000));
      camera.centerOn(WORLD.width / 2, ARENA_FLOOR_Y - 240);
    }
  }
  private onDeath() {
    gameAudio.play('player-down', { priority: 5, volume: 0.68, duck: true });
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    this.player.x += body.x - body.prevFrame.x;
    this.player.y += body.y - body.prevFrame.y;
    body.prevFrame.copy(body.position);
    this.clearInput();
    this.input.keyboard!.resetKeys();
    this.player.setVelocityX(0);
    this.combat.cancel();
    this.signature.cancel();
    this.clearEffects();
    this.player.clearTint().anims.resume();
    this.player.play(this.animation('death'));
    if (this.reducedMotion) {
      this.player.anims.pause();
      this.player.setFrame(this.character.animations.death.end);
    }
    this.applyConcealment();
  }
  private onRespawn() {
    gameAudio.play('shield', { priority: 4, volume: 0.44 });
    this.resetPlayer();
    this.player.setAlpha(1).setVisible(true);
    this.tacticalScenery.setConcealedZone('');
    this.concealment = { concealed: false, zoneId: '', coverage: 0, alpha: 1 };
    this.clearInput();
    this.input.keyboard!.resetKeys();
    this.combat.resetLife();
    this.clearEffects();
    this.previousBody = undefined;
    this.player.clearTint();
    this.aimSource = 'facing';
    this.stickAimAngle = null;
    this.stickFacing = 1;
    this.aimAngle = 0;
  }
  private receiveTouch(input: TouchInput) {
    if (!this.activePractice || this.pausedPractice || this.life.dead || this.finished) return;
    if (input.fireOnce || (input.attacking && !this.touchInput.attacking)) this.attackQueued = true;
    this.touchInput = { ...input };
    this.aimSource = 'stick';
    if (input.move) this.stickFacing = Math.sign(input.move);
    if (input.aiming) this.stickAimAngle = Math.atan2(input.aimY, input.aimX);
    // Also supports mouse-operated controls in the phone review frame: walking
    // the mouse over the world on the way to Spell must not aim at that button.
    // Resolve raw stick aim once in updateAim; callbacks never overwrite the firing guide.
  }
  private captureMouseAim(pointer: Phaser.Input.Pointer) {
    // Phaser also receives window mouse-down events on React controls. Those UI
    // coordinates must never become a ground-facing aim or an extra attack.
    if (
      pointer.wasTouch ||
      pointer.event?.target !== this.game.canvas ||
      !this.activePractice ||
      this.pausedPractice ||
      this.life.dead ||
      this.finished
    )
      return false;
    this.mouseAimPoint = { x: pointer.x, y: pointer.y };
    this.aimSource = 'mouse';
    return true;
  }
  private updateAim(direction: number) {
    if (this.touchInput.aiming) {
      this.aimSource = 'stick';
      this.stickAimAngle = this.aimAngle = Math.atan2(this.touchInput.aimY, this.touchInput.aimX);
    } else if (this.aimSource === 'mouse') {
      const p = this.cameras.main.getWorldPoint(this.mouseAimPoint.x, this.mouseAimPoint.y);
      this.aimAngle = Math.atan2(
        p.y - (this.player.y + this.character.castOffset.y),
        p.x - this.player.x,
      );
    } else if (this.aimSource === 'stick' && this.stickAimAngle !== null)
      this.aimAngle = this.stickAimAngle;
    else if (this.aimSource === 'facing' || this.aimSource === 'stick') {
      if (direction) this.stickFacing = Math.sign(direction);
      this.aimAngle = this.stickFacing < 0 ? Math.PI : 0;
    }
    // Stick aim is deliberately latched after release, including while moving.
    const prefs = controlPreferences.get(),
      from = {
        x: this.player.x + (Math.cos(this.aimAngle) < 0 ? -1 : 1) * this.character.castOffset.x,
        y: this.player.y + this.character.castOffset.y,
      };
    const resolved = basicAim(
      from,
      this.aimAngle,
      this.combat.profile.speed,
      this.combat.profile.range,
      this.combat.targets.map((t) => ({
        ...t,
        vx: t.id === 'C' && this.combat.moving ? t.direction * 65 : 0,
        vy: t.vy,
      })),
      [...this.spellObstacles, ...this.environment.collisionState.barriers],
      this.phaseView(),
      prefs.trainingAssist,
      prefs.leadMarker,
      this.combat.profile.radius,
    );
    this.aimAngle = resolved.angle;
    this.leadPoint = resolved.lead;
    const activeAngle = this.signature.action
      ? Math.atan2(
          this.signature.action.point.y - this.player.y,
          this.signature.action.point.x - this.player.x,
        )
      : (this.combat.action?.angle ?? this.aimAngle);
    this.player.setFlipX(Math.cos(activeAngle) < 0);
  }
  private renderAnimation(body: Phaser.Physics.Arcade.Body, direction: number) {
    if (this.combat.action || this.signature.casting) {
      if (this.player.anims.currentAnim?.key !== this.animation('cast'))
        this.player.play(this.animation('cast'));
      this.player.anims.pause();
      this.player.anims.setCurrentFrame(
        this.anims.get(this.animation('cast')).frames[
          this.signature.casting ? this.signature.frame : this.combat.frame
        ],
      );
      return;
    }
    const state: MageClip =
      !this.reducedMotion &&
      this.life.timeMs - this.life.lastDamageAt <
        (this.character.animations.hurt.end / this.character.animations.hurt.fps) * 1000 +
          1000 / this.character.animations.hurt.fps
        ? 'hurt'
        : body.velocity.y < -15
          ? 'jump'
          : !body.blocked.down
            ? 'fall'
            : direction
              ? 'run'
              : 'idle';
    if (
      this.player.anims.currentAnim?.key === this.animation(state) &&
      (!this.character.animations[state].loop || this.player.anims.isPlaying)
    )
      return;
    this.player.anims.resume();
    this.player.play(this.animation(state));
  }
  private renderCombat() {
    this.renderUnique();
    const live = new Set(this.combat.projectiles.map((p) => p.id));
    for (const [id, sprite] of this.spellSprites)
      if (!live.has(id)) {
        sprite.destroy();
        this.spellSprites.delete(id);
      }
    for (const p of this.combat.projectiles) {
      let sprite = this.spellSprites.get(p.id);
      if (!sprite) {
        sprite = this.add
          .sprite(p.x, p.y, this.texture('projectile'), this.character.animations.projectile.start)
          .setOrigin(0.5)
          .setDepth(13);
        this.spellSprites.set(p.id, sprite);
      }
      const a = this.character.animations.projectile,
        frame = a.start + (Math.floor((p.ageMs * a.fps) / 1000) % (a.end - a.start + 1)),
        origin = a.origins![String(frame)];
      sprite
        .setPosition(p.x, p.y)
        .setRotation(p.angle)
        .setScale(spellEffectScale(this.characterId, 'projectile', this.cameras.main.zoom))
        .setFrame(frame)
        .setOrigin(origin.x, origin.y);
    }
    const impacts = new Set(this.combat.impacts.map((p) => p.id));
    for (const [id, sprite] of this.impactSprites)
      if (!impacts.has(id)) {
        sprite.destroy();
        this.impactSprites.delete(id);
      }
    for (const p of this.combat.impacts) {
      let sprite = this.impactSprites.get(p.id);
      if (!sprite) {
        sprite = this.add
          .sprite(p.x, p.y, this.texture('impact'), this.character.animations.impact.start)
          .setOrigin(0.5)
          .setDepth(13);
        this.impactSprites.set(p.id, sprite);
      }
      const a = this.character.animations.impact,
        frame = this.reducedMotion
          ? a.start
          : Math.min(a.end, a.start + Math.floor((p.ageMs * a.fps) / 1000)),
        origin = a.origins![String(frame)];
      sprite
        .setPosition(p.x, p.y)
        .setRotation(p.angle)
        .setScale(spellEffectScale(this.characterId, 'impact', this.cameras.main.zoom))
        .setFrame(frame)
        .setOrigin(origin.x, origin.y);
    }
    this.aimGuide.clear();
    const hp = this.combat.targetHealth;
    const primary = this.combat.targets[0];
    this.target
      .setPosition(primary.x + primary.width / 2, primary.y + primary.height + 6)
      .setAlpha(hp ? 1 : 0.3)
      .setTint(hp && primary.slow ? 0xbd9aff : 0xffffff);
    this.targetLabel.setPosition(primary.x + primary.width / 2, primary.y - 50);
    this.targetLabel.setText(
      hp
        ? this.combat.drill
          ? `A ${hp}${primary.slow ? ' · SLOWED' : ''}`
          : `TRAINING TARGET\n${hp} / 100${primary.slow ? ' · SLOWED' : ''}`
        : `REBUILDING\n${Math.ceil((this.combat.resetAt - this.combat.timeMs) / 1000)}s`,
    );
    this.aimGuide
      .fillStyle(0x203933)
      .fillRect(primary.x - 8, primary.y - 22, TARGET.width + 16, 5)
      .fillStyle(0xa6d3a2)
      .fillRect(primary.x - 8, primary.y - 22, ((TARGET.width + 16) * hp) / 100, 5);
    if (this.activePractice && !this.life.dead && !this.concealment.concealed) {
      const a =
          this.aimSource === 'stick' && this.stickAimAngle !== null
            ? this.aimAngle
            : (this.combat.action?.angle ?? this.aimAngle),
        dx = Math.cos(a),
        dy = Math.sin(a),
        zoom = this.cameras.main.zoom;
      const x = this.player.x + (dx < 0 ? -1 : 1) * this.character.castOffset.x,
        y = this.player.y + this.character.castOffset.y,
        color = SPELL_VISUALS[this.characterId].color;
      const end = guideEndpoint(
          { x, y },
          a,
          140,
          [...this.spellObstacles, ...this.environment.collisionState.barriers],
          this.combat.profile.radius,
        ),
        length = Math.hypot(end.x - x, end.y - y);
      this.aimGuide.fillStyle(color, this.combat.attackRemainingMs ? 0.3 : 0.65);
      for (const distance of [28, 60, 96])
        if (distance < length)
          this.aimGuide.fillCircle(x + dx * distance, y + dy * distance, 1 / zoom);
      this.aimGuide.lineStyle(1 / zoom, color, 0.7).strokeCircle(end.x, end.y, 3 / zoom);
      if (this.leadPoint)
        this.aimGuide
          .lineStyle(1 / zoom, color, 0.45)
          .strokeCircle(this.leadPoint.x, this.leadPoint.y, 6 / zoom);
    }
  }
  private renderLife() {
    for (let i = 0; i < this.extraPacks.length; i++) {
      const pack = this.extraPacks[i],
        art = this.extraPackArt[i];
      art.image.setVisible(pack.available);
      art.label
        .setFontSize(Math.round(9 / this.cameras.main.zoom))
        .setText(pack.available ? 'HEALTH 100' : Math.ceil(pack.respawnRemainingMs / 1000) + 's');
    }
    this.pickupImage.setVisible(this.pickup.available);
    this.pickupGlow.setVisible(this.pickup.available);
    this.pickupLabel
      .setText(
        this.pickup.available
          ? 'HEALTH PACK\n100 HP'
          : `HEALTH PACK\nBACK ${Math.ceil(this.pickup.respawnRemainingMs / 1000)}s`,
      )
      .setColor(this.pickup.available ? '#c8e8b5' : '#d8c49b');
    this.trialPad.setTexture(this.trial.enabled ? 'hazard-on' : 'hazard-off');
    this.trialLabel
      .setText(
        this.trial.enabled ? 'DAMAGE TRIAL\n25 HP / 0.75s' : 'DAMAGE TRIAL\nOFF · ARM IN PAUSE',
      )
      .setColor(this.trial.enabled ? '#efbb85' : '#b8c3a9');
    this.lifeEffects.clear();
    if (this.activePractice && this.life.protected && !this.concealment.concealed) {
      const x = this.player.x - 24,
        y = this.player.y - 73;
      this.lifeEffects.lineStyle(2, 0xb4dfbe, 0.85);
      for (const [dx, dy, sx, sy] of [
        [0, 0, 1, 1],
        [48, 0, -1, 1],
        [0, 76, 1, -1],
        [48, 76, -1, -1],
      ])
        this.lifeEffects
          .lineBetween(x + dx, y + dy + sy * 10, x + dx, y + dy)
          .lineBetween(x + dx, y + dy, x + dx + sx * 10, y + dy);
    }
    if (!this.life.dead && !this.reducedMotion && this.life.timeMs - this.life.lastDamageAt < 150)
      this.player.setTint(0xeab58d);
    else this.player.clearTint();
  }
  private phaseView() {
    const c = this.cameras.main,
      a = c.getWorldPoint(0, 0),
      b = c.getWorldPoint(c.width, c.height);
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  }
  private abilityContext() {
    const b = this.player.body as Phaser.Physics.Arcade.Body;
    return {
      body: { x: b.x, y: b.y, width: b.width, height: b.height },
      walls: this.spellObstacles,
      viewport: this.phaseView(),
      canAct: this.activePractice && !this.pausedPractice && !this.finished && !this.life.dead,
    };
  }
  private cancelSkill() {
    this.skillInput = null;
    this.skillPreview = null;
    this.signatureVisuals?.clearPreview();
  }
  private abilityInput(input: SignatureInput) {
    if (input.phase === 'cancel') {
      this.cancelSkill();
      return;
    }
    if (!this.abilityContext().canAct) return;
    if (this.signature.remaining || this.signature.casting) {
      if (input.phase === 'start') gameAudio.play('unavailable', { volume: 0.24, priority: 2 });
      return;
    }
    if (input.phase === 'start') {
      if (
        this.combat.action ||
        this.life.timeMs - this.life.lastDamageAt <
          ((this.character.animations.hurt.end + 1) / this.character.animations.hurt.fps) * 1000
      )
        return;
      this.skillInput = { ...input };
      this.mouseCasting = false;
      this.touchInput.attacking = false;
      this.updateSkillPreview();
    } else {
      if (!this.skillInput) return;
      const changed =
        input.source === 'touch' &&
        (input.x !== this.skillInput.x || input.y !== this.skillInput.y);
      if (input.source === 'touch') this.skillInput = { ...input };
      // Commit the displayed reticle. A new release coordinate is first resolved,
      // but an unchanged release must not silently recalculate/move the preview.
      if (input.phase !== 'release' || changed) this.updateSkillPreview();
    }
    if (input.phase === 'release') {
      const p = this.skillPreview;
      if (p?.valid && this.signature.request(p.point, this.abilityContext(), p))
        gameAudio.play(mageCue(this.characterId, 'ability'), { priority: 4, volume: 0.46 });
      else if (!p?.cancelled) gameAudio.play('unavailable', { volume: 0.24, priority: 2 });
      this.cancelSkill();
    }
    this.emitSnapshot();
  }
  private updateSkillPreview() {
    if (!this.skillInput) return;
    const input = this.skillInput,
      b = this.player.body as Phaser.Physics.Arcade.Body,
      feet = { x: b.center.x, y: b.bottom },
      range = this.combat.profile.abilityRange;
    const length = Math.hypot(input.x, input.y);
    // Mouse conversion always uses the live Phaser camera. Touch is a camera-
    // relative world offset for other Mages. Phase maps each axis to the live
    // viewport edge; its outer drag band remains a cancellation gesture.
    let point =
      input.source === 'mouse'
        ? this.cameras.main.getWorldPoint(this.mouseAimPoint.x, this.mouseAimPoint.y)
        : this.characterId === 'wanderer'
          ? phaseTouchPoint(feet, input, phaseBounds(b, this.phaseView()))
          : { x: feet.x + input.x * range, y: feet.y + input.y * range };
    const freePlacement = this.characterId === 'fire' || this.characterId === 'wizard';
    if (
      input.source === 'touch' &&
      (length > TARGETING.touchCancelRadius || (!freePlacement && length < TARGETING.touchDeadZone))
    ) {
      this.skillPreview = {
        valid: false,
        point,
        reason: length > TARGETING.touchCancelRadius ? 'RELEASE TO CANCEL' : 'DRAG TO AIM',
        ids: [],
        cancelled: length > TARGETING.touchCancelRadius,
      };
      return;
    }
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) point = feet;
    this.skillPreview = this.signature.preview(
      point,
      this.abilityContext(),
      this.skillPreview ?? undefined,
    );
  }
  private signatureSnapshot() {
    const p = this.skillPreview;
    return {
      abilityName: this.combat.profile.ability,
      abilityCooldownMs: this.signature.remaining,
      abilityCasts: this.signature.casts,
      abilityAiming: !!this.skillInput,
      targetingValid: !!p?.valid,
      targetingReason: p?.reason ?? '',
      targetingX: p?.point.x ?? 0,
      targetingY: p?.point.y ?? 0,
      abilityResult: this.signature.lastResult,
      targetsJson: JSON.stringify(this.combat.targets),
      drill: this.combat.drill,
      movingTargets: this.combat.moving,
      damageLog: JSON.stringify(this.combat.damageLog),
      abilityStateJson: JSON.stringify({
        preview: p,
        lastPlacement: this.signature.lastPlacement,
        lastImpact: this.signature.lastImpact,
        fields: this.signature.fields.map((f) => ({ ...f, inside: [...f.inside] })),
        meteors: this.signature.meteors,
        links: this.signature.links,
      }),
    };
  }
  private renderUnique() {
    if (this.characterId === 'fire')
      for (const p of this.combat.impacts)
        if (!this.seenFireImpacts.has(p.id)) {
          this.seenFireImpacts.add(p.id);
          this.signature.fx('Fire-bomb', p, 1.6, 500);
        }
    this.signatureSprites.render(this.signature);
    this.trails.clear();
    const color = SPELL_VISUALS[this.characterId].color;
    for (const p of this.combat.projectiles) {
      const h = p.history;
      for (let i = 1; i < h.length; i++) {
        this.trails.lineStyle(
          this.characterId === 'wizard' ? 5 : this.characterId === 'fire' ? 4 : 2,
          color,
          (i / h.length) * 0.7,
        );
        const offset = this.characterId === 'lightning' ? (i % 2 ? 4 : -4) : 0;
        this.trails.lineBetween(h[i - 1].x, h[i - 1].y, h[i].x, h[i].y + offset);
      }
    }
    for (const [id, render] of this.drillSprites)
      if (!this.combat.targets.some((t) => t.id === id)) {
        render.image.destroy();
        render.label.destroy();
        this.drillSprites.delete(id);
      }
    for (const t of this.combat.targets.filter((t) => t.id !== 'A')) {
      let render = this.drillSprites.get(t.id);
      if (!render) {
        render = {
          image: this.add.image(0, 0, 'training-target').setOrigin(0.5, 1).setScale(2).setDepth(8),
          label: this.add
            .text(0, 0, '', {
              fontFamily: 'monospace',
              fontSize: '12px',
              color: '#eee2c0',
              backgroundColor: '#193136',
            })
            .setOrigin(0.5)
            .setDepth(12),
        };
        this.drillSprites.set(t.id, render);
      }
      render.image
        .setPosition(t.x + t.width / 2, t.y + t.height + 6)
        .setAlpha(t.health ? 1 : 0.25)
        .setTint(t.slow ? 0xb591ff : 0xffffff);
      render.label
        .setFontSize(Math.round(10 / this.cameras.main.zoom))
        .setPosition(t.x + t.width / 2, t.y - 25)
        .setText(`${t.id} ${t.health}${t.slow ? ' ↓' : t.escaped ? ' ↑' : ''}`);
    }
    const reduced = this.reducedMotion || controlPreferences.get().lowEffects;
    this.signatureVisuals.clearEvents();
    this.signatureVisuals.confirmed(
      this.characterId,
      this.combat.profile,
      this.signature,
      this.signature.now,
      reduced,
    );
    const now = this.signature.now;
    const meteorIds = new Set(this.signature.meteors.map((m) => m.id));
    for (const [id, sprite] of this.meteorSprites)
      if (!meteorIds.has(id)) {
        sprite.destroy();
        this.meteorSprites.delete(id);
      }
    for (const m of this.signature.meteors) {
      if (now < m.warningEnd) continue;
      const remaining = m.impactAt - now,
        fall = this.combat.profile.meteorFallMs;
      let sprite = this.meteorSprites.get(m.id);
      if (!sprite) {
        sprite = this.add.sprite(0, 0, this.texture('projectile'), 0).setDepth(14);
        this.meteorSprites.set(m.id, sprite);
      }
      const frame = Math.floor((now * this.character.animations.projectile.fps) / 1000) % 5;
      const origin = this.character.animations.projectile.origins![String(frame)];
      sprite
        .setPosition(m.point.x, m.point.y - ((m.point.y - m.fallStart.y) * remaining) / fall)
        .setRotation(Math.PI / 2)
        .setScale(3)
        .setFrame(frame)
        .setOrigin(origin.x, origin.y);
    }
    const fieldIds = new Set(this.signature.fields.map((f) => f.id));
    for (const [id, sprite] of this.fieldSprites)
      if (!fieldIds.has(id)) {
        sprite.destroy();
        this.fieldSprites.delete(id);
      }
    this.fieldLabel.setVisible(false);
    for (const field of this.signature.fields) {
      const pose = prisonFrame(field, now, this.combat.profile.warningMs);
      let sprite = this.fieldSprites.get(field.id);
      if (!sprite) {
        sprite = this.add.sprite(0, 0, 'rune-charge', 0).setDepth(9).setOrigin(0.5, 1);
        this.fieldSprites.set(field.id, sprite);
      }
      sprite
        .setTexture('rune-' + pose.phase, pose.frame)
        .setAlpha(pose.alpha)
        .setScale(2)
        .setPosition(field.point.x, field.point.y + 2);
      this.fieldLabel
        .setFontSize(Math.round(10 / this.cameras.main.zoom))
        .setVisible(true)
        .setPosition(field.point.x, field.point.y - this.combat.profile.fieldHeight - 20)
        .setText(prisonCaption(field, now, this.combat.profile));
    }
    if (this.skillInput && this.skillPreview)
      this.signatureVisuals.draw({
        mage: this.characterId,
        aim: this.skillPreview,
        body: this.player.body as Phaser.Physics.Arcade.Body,
        profile: this.combat.profile,
        targets: this.combat.targets,
        reduced,
      });
  }

  private emitSnapshot() {
    const b = this.player.body as Phaser.Physics.Arcade.Body;
    const support =
      this.coverParts.find(
        (p) =>
          b.blocked.down &&
          Math.abs(b.bottom - p.y) < 1.1 &&
          b.right > p.x &&
          b.left < p.x + p.width,
      )?.coverId ?? '';
    this.callbacks.snapshot({
      portalLab: this.portalLab.enabled,
      portalPhase: this.portalLab.phase,
      portalUses: this.portalLab.uses,
      damageDealt: this.combat.damageDealt,
      basicHits: this.combat.basicHits,
      signatureHits: this.combat.signatureHits,
      ...this.signatureSnapshot(),
      footMarkerVisible: this.spawnPulse.visible,
      characterWillRender: this.player.willRender(this.cameras.main),
      characterActive: this.player.active,
      characterVisible: this.player.visible,
      characterDepth: this.player.depth,
      foliageFrontVisible: this.tacticalScenery.frontVisible,
      foliageFrontAlpha: this.tacticalScenery.frontAlpha,
      foliageFrontDepth: this.tacticalScenery.frontDepth,
      projectileX: this.combat.projectiles[0]?.x ?? 0,
      projectileY: this.combat.projectiles[0]?.y ?? 0,
      concealed: this.concealment.concealed,
      concealmentAlpha: this.player.alpha,
      concealmentZone: this.concealment.zoneId,
      coverBodies: this.coverParts.length,
      coverCount: tacticsFor(this.mapId).covers.length,
      bushCount: tacticsFor(this.mapId).bushes.length,
      coverHits: this.combat.coverHits,
      lastCoverId: this.combat.lastCoverImpact?.coverId ?? '',
      lastCoverX: this.combat.lastCoverImpact?.x ?? 0,
      lastCoverY: this.combat.lastCoverImpact?.y ?? 0,
      standingOnCover: support,
      mapId: this.mapId,
      platformId:
        platformsFor(this.mapId).find(
          (p) =>
            b.blocked.down &&
            Math.abs(b.bottom - p.y) < 1.1 &&
            b.right > p.x &&
            b.left < p.x + p.width,
        )?.id ?? (support ? 'cover:' + support : ''),
      bodyVx: b.velocity.x,
      bodyVy: b.velocity.y,
      solidBodies: this.physics.world.staticBodies.size,
      fps: Math.round(this.game.loop.actualFps),
      platformCount: platformsFor(this.mapId).length,
      worldWidth: WORLD.width,
      worldHeight: WORLD.height,
      environmentObjects: this.environment.objectCount + this.tacticalScenery.objectCount,
      parallaxX: this.environment.parallaxX,
      characterId: this.characterId,
      animationKey: this.player.anims.currentAnim?.key ?? '',
      animationFrame: Number(this.player.frame.name),
      spellTexture: this.spellSprites.values().next().value?.texture.key ?? '',
      impactTexture: this.impactSprites.values().next().value?.texture.key ?? '',
      castPhase: this.combat.phase,
      castRemainingMs: this.combat.castRemainingMs,
      attackRemainingMs: this.combat.attackRemainingMs,
      seconds: Math.max(0, RULES.practiceSeconds - this.elapsed),
      grounded: b.blocked.down,
      jumpsRemaining: this.jumps.remaining,
      x: Math.round(this.player.x),
      y: Math.round(this.player.y),
      paused: this.pausedPractice,
      graphicsLost: this.graphicsLost,
      finished: this.finished,
      shots: this.combat.shots,
      hits: this.combat.hits,
      projectiles: this.combat.projectiles.length,
      impacts: this.combat.impacts.length,
      targetHealth: this.combat.targetHealth,
      targetResetMs: Math.max(0, this.combat.resetAt - this.combat.timeMs),
      aimAngle: this.aimAngle,
      viewX: this.cameras.main.worldView.x,
      viewY: this.cameras.main.worldView.y,
      zoom: this.cameras.main.zoom,
      health: this.life.health,
      dead: this.life.dead,
      deaths: this.life.deaths,
      respawnRemainingMs: this.life.respawnRemainingMs,
      protectionRemainingMs: this.life.protectionRemainingMs,
      hazardEnabled: this.trial.enabled,
      regenerating: this.life.regenerating,
      regenDelayRemainingMs: this.life.regenDelayRemainingMs,
      pickupAvailable: this.pickup.available,
      pickupRespawnRemainingMs: this.pickup.respawnRemainingMs,
      pickups: this.pickup.collections + this.extraPacks.reduce((sum, p) => sum + p.collections, 0),
      bodyX: b.x,
      bodyY: b.y,
      bodyWidth: b.width,
      bodyHeight: b.height,
    });
  }
  update(_time: number, delta: number) {
    if (!this.player) return;
    const light = controlPreferences.get().lowEffects;
    this.feedback.update(delta, this.reducedMotion || light);
    this.environment.animate(delta, this.reducedMotion || this.pausedPractice || light);
    this.tacticalScenery.animate(
      this.environment.windClock,
      this.reducedMotion || this.pausedPractice || light,
      this.environment.reaction,
    );
    this.spawnPulse
      .setPosition(this.player.x, this.player.y - 1)
      .setVisible(
        !this.life.dead && !this.concealment.concealed && !!this.player.body?.blocked.down,
      );
    if (!this.activePractice || this.pausedPractice || this.finished) return;
    this.cameras.main.setLerp(
      this.reducedMotion ? 1 : 1 - Math.pow(0.88, Math.min(100, delta) / (1000 / 60)),
    );
    const dt = Math.min(delta, 50) / 1000;
    this.elapsed += dt;
    if (this.elapsed >= RULES.practiceSeconds) {
      this.finished = true;
      this.setPaused(true);
      this.emitSnapshot();
      return;
    }
    const body = this.player.body as Phaser.Physics.Arcade.Body;
    this.pickup.advance(dt * 1000);
    for (const pack of this.extraPacks) pack.advance(dt * 1000);
    const wasRegenerating = this.life.regenerating;
    if (this.life.advance(dt * 1000)) this.onRespawn();
    if (this.life.regenerating && !wasRegenerating)
      gameAudio.play('regen', { priority: 3, volume: 0.28 });
    if (this.life.dead) {
      this.applyConcealment();
      this.player.setVelocityX(0);
      this.combat.advance(
        dt * 1000,
        { x: this.player.x, y: this.player.y + this.character.castOffset.y },
        this.spellObstacles,
        false,
      );
      this.renderCombat();
      this.renderLife();
      this.emitSnapshot();
      return;
    }
    const direction =
      this.touchInput.move ||
      Number(this.keys.right.isDown || this.keys.rightArrow.isDown) -
        Number(this.keys.left.isDown || this.keys.leftArrow.isDown);
    this.player.setVelocityX(
      horizontalVelocity(body.velocity.x, direction, dt * 1000, body.blocked.down),
    );
    const keyboardJump = [this.keys.jump, this.keys.up, this.keys.upArrow]
      .map((k) => Phaser.Input.Keyboard.JustDown(k))
      .some(Boolean);
    const jumpPressed =
      this.jumpQueued || keyboardJump || (this.touchInput.jump && !this.touchJumpHeld);
    this.touchJumpHeld = this.touchInput.jump;
    this.jumpQueued = false;
    if (body.blocked.down && !this.wasGrounded)
      this.feedback.emit(
        'land',
        this.player.x,
        this.player.y,
        this.characterId,
        this.reducedMotion,
        this.landingSpeed,
      );
    this.landingSpeed = body.blocked.down ? 0 : Math.max(0, body.velocity.y);
    this.wasGrounded = body.blocked.down;
    if (this.jumps.advance(dt * 1000, body.blocked.down && body.velocity.y >= 0, jumpPressed)) {
      this.player.setVelocityY(-MOVEMENT.jumpSpeed);
      this.wasGrounded = false;
      this.feedback.emit(
        this.jumps.remaining ? 'jump' : 'double',
        this.player.x,
        this.player.y,
        this.characterId,
        this.reducedMotion,
      );
    }
    this.sounds.move(
      {
        x: body.x,
        y: body.y,
        width: body.width,
        height: body.height,
        vx: body.velocity.x,
        vy: body.velocity.y,
        grounded: body.blocked.down && body.velocity.y >= 0,
      },
      this.mapId,
    );
    this.portalArt.clear();
    const portalPoints = this.portalLab.enabled
      ? this.portalLab.points(body, this.spellObstacles)
      : [];
    const transfer = this.portalLab.advance(
      dt * 1000,
      body,
      this.spellObstacles,
      body.blocked.down,
      !this.skillInput && !this.combat.action && !this.signature.casting,
    );
    if (transfer) {
      body.reset(transfer.x, transfer.y);
      this.player.setVelocity(0, 0);
      this.previousBody = undefined;
      this.feedback.emit('ability', transfer.x, transfer.y, this.characterId, this.reducedMotion);
    }
    for (let i = 0; i < 2; i++) {
      const p = portalPoints[i],
        label = this.portalLabels[i],
        phase = this.portalLab.phase;
      label.setVisible(!!p && phase !== 'rest');
      if (!p || phase === 'rest') continue;
      const open = phase === 'open',
        pulse = this.reducedMotion ? 1 : 1 + Math.sin(this.portalLab.clock / 180) * 0.07;
      this.portalArt
        .lineStyle(open ? 3 : 1, open ? 0xb8eafa : 0xd1b1ed, open ? 0.85 : 0.5)
        .strokeEllipse(p.x, p.y - 30, 40 * pulse, 66 * pulse);
      label
        .setPosition(p.x, p.y - 78)
        .setFontSize(Math.round(9 / this.cameras.main.zoom))
        .setText(
          open
            ? 'PORTAL OPEN · WALK IN'
            : 'RIFT OPENS IN ' + Math.ceil((3000 - (this.portalLab.clock % 20000)) / 1000),
        );
    }
    this.updateAim(direction);
    const box = { x: body.x, y: body.y, width: body.width, height: body.height },
      previous = this.previousBody;
    if (
      this.trial.enabled &&
      this.life.protected &&
      this.life.timeMs >= this.shieldCueAt &&
      touchesTrial(box, previous, this.trial.box)
    ) {
      gameAudio.play('shield', { priority: 4, volume: 0.44 });
      this.shieldCueAt = this.life.timeMs + TRIAL.intervalMs;
    }
    const result = this.trial.tick(this.life, box, previous);
    this.previousBody = box;
    if (result === 'dead') {
      this.onDeath();
      this.renderCombat();
      this.renderLife();
      this.emitSnapshot();
      return;
    }
    if (result === 'hurt') {
      this.feedback.emit(
        'hurt',
        this.player.x,
        this.player.y,
        this.characterId,
        this.reducedMotion,
      );
      this.combat.action = null;
      this.signature.action = null;
      this.cancelSkill();
    }
    let collected = this.pickup.tryCollect(this.life, box, previous);
    for (const pack of this.extraPacks)
      collected = pack.tryCollect(this.life, box, previous) || collected;
    if (collected) gameAudio.play('heal', { priority: 4, volume: 0.57 });
    if (
      this.life.timeMs - this.life.lastDamageAt >=
        ((this.character.animations.hurt.end - this.character.animations.hurt.start + 1) /
          this.character.animations.hurt.fps) *
          1000 &&
      !this.skillInput &&
      !this.signature.casting &&
      (this.attackQueued || this.mouseCasting || this.touchInput.attacking)
    )
      this.combat.request(this.aimAngle);
    this.attackQueued = false;
    const angle = this.combat.action?.angle ?? this.aimAngle;
    const previousShots = this.combat.shots;
    this.combat.advance(
      dt * 1000,
      {
        x: this.player.x + (Math.cos(angle) < 0 ? -1 : 1) * this.character.castOffset.x,
        y: this.player.y + this.character.castOffset.y,
      },
      this.spellObstacles,
      true,
      { x: this.player.x, y: this.player.y + this.character.castOffset.y },
      this.environment.collisionState,
      'practice',
    );
    if (this.combat.shots > previousShots)
      this.feedback.emit(
        'cast',
        this.player.x,
        this.player.y,
        this.characterId,
        this.reducedMotion,
      );
    for (const impact of this.combat.impacts)
      if (impact.id > this.feedbackImpact) {
        this.feedbackImpact = impact.id;
        this.feedback.emit(
          impact.kind === 'hit' ? 'hit' : 'blocked',
          impact.x,
          impact.y,
          this.characterId,
          this.reducedMotion,
        );
      }
    this.signature.advance(this.abilityContext());
    if (this.signature.teleport) {
      const v = { x: body.velocity.x, y: body.velocity.y },
        p = this.signature.teleport;
      body.reset(p.x, p.y);
      if (Math.abs(p.x - this.cameras.main.midPoint.x) > this.cameras.main.worldView.width * 0.6)
        this.cameras.main.centerOn(p.x, p.y - 145);
      this.player.setVelocity(v.x, v.y);
      this.previousBody = undefined;
      this.signature.teleport = null;
    }
    this.updateSkillPreview();
    this.environment.observeCombat('practice', this.combat, this.signature, this.spellObstacles);
    this.sounds.practice(
      this.signature,
      this.mapId,
      this.environment.collisionState.states,
      this.combat.targets,
    );
    this.applyConcealment();
    this.renderAnimation(body, direction);
    this.renderCombat();
    this.renderLife();
    if (this.player.y > WORLD.height + 40 && this.life.damage(RULES.maxHealth) === 'dead')
      this.onDeath();
    if (Math.floor(this.elapsed * 30) !== this.lastHud) {
      this.lastHud = Math.floor(this.elapsed * 30);
      this.emitSnapshot();
    }
  }
}
export async function createArena(parent: HTMLDivElement, callbacks: Callbacks) {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    disableContextMenu: true,
    audio: { noAudio: true },
    parent,
    backgroundColor: '#294c54',
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth, height: parent.clientHeight },
    physics: {
      default: 'arcade',
      arcade: { gravity: { x: 0, y: WORLD.gravity }, fixedStep: true },
    },
    render: { antialias: false, powerPreference: 'high-performance' },
    scene: new Arena(callbacks),
    banner: false,
  });
  perf.attach(game, 'Training');
  game.canvas.setAttribute(
    'aria-label',
    'SORCERIFT Mage arena. Move A/D, double jump Space twice, aim mouse, click or F to cast. Touch: move and aim sticks, tap Jump twice and use Spell.',
  );
  game.canvas.tabIndex = 0;
  const observer = new ResizeObserver((entries) => {
    const { width, height } = entries[0].contentRect;
    if (
      width > 0 &&
      height > 0 &&
      (game.scale.width !== Math.round(width) || game.scale.height !== Math.round(height))
    )
      game.scale.resize(Math.round(width), Math.round(height));
  });
  observer.observe(parent);
  game.events.once(Phaser.Core.Events.DESTROY, () => observer.disconnect());
  return game;
}
