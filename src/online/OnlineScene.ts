import { ArenaSounds } from '../audio/arenaSounds';
import { gameAudio } from '../audio/gameAudio';
import { CastFeedback } from './castFeedback';
import { basicAim, guideEndpoint } from '../game/aimGuidance';
import { livingLayout } from '../game/livingState';
import { graphicsLifecycle } from '../performance/graphicsLifecycle';
import { InputCadence } from './inputBuffer';
import { perf } from '../performance/browser';
import { ArenaFeedback } from '../game/feedback';
import { controlPreferences } from '../controlPreferences';
import Phaser from 'phaser';
import { CHARACTERS, mageTexture } from '../game/characters';
import { queueMageSheets, registerMageAnimations } from '../game/mageAssets';
import { queueEnvironmentAssets, validateEnvironmentAssets } from '../game/environmentAssets';
import { queueTacticalAssets, validateTacticalAssets } from '../game/tacticalAssets';
import { makeWorld } from '../game/world';
import { makeTacticalScenery } from '../game/tacticalRenderer';
import { makePracticeTextures } from '../game/art';
import { makeSignatureVisuals, prisonFrame, prisonCaption } from '../game/signatureVisuals';
import { queueAbilityFx, makeAbilityFx } from '../game/abilityFx';
import { SPELL_VISUALS, spellEffectScale } from '../game/spellVisuals';
import { PROFILES, type CombatProfile } from '../game/combatProfiles';
import { CharacterCombat } from '../game/uniqueCombat';
import { Signatures } from '../game/signatures';
import { JumpController } from '../game/jump';
import { platformsFor, pickupBoxesFor, WORLD, EMPTY_TOUCH, type TouchInput } from '../game/config';
import { concealmentFor, coverPartsFor, tacticsFor, MAGE_VISIBILITY } from '../game/tactics';
import { TARGETING } from '../game/targetingConfig';
import { phaseBounds, phaseTouchPoint } from '../game/phaseShift';
import type { AimPreview } from '../game/targeting';
import { prisonContains, prisonRegion } from '../game/mysticPrison';
import type { SignatureInput } from '../game/signatureInput';
import type { Box } from '../game/geometry';
import {
  MovementPrediction,
  SnapshotTimeline,
  presentationFrame,
  continuousPlayer,
  projectilePose,
  mix,
  type ReceivedSnapshot,
} from './presentation';
import type { RoomSnapshot, InputFrame, PublicPlayer } from './protocol';
import type { OnlineConnection } from './client';
export interface OnlineBridge {
  touch: (input: TouchInput) => void;
  jump: () => void;
  ability: (input: SignatureInput) => void;
  suspend: (value: boolean) => void;
}
interface Callbacks {
  audioBossId?: () => string | undefined;
  graphics?: (lost: boolean) => void;
  label?: (player: PublicPlayer) => string;
  paused?: () => boolean;
  frame?: (scene: Phaser.Scene, delta: number) => void;
  styleActor?: (
    player: PublicPlayer,
    sprite: Phaser.GameObjects.Sprite,
    label: Phaser.GameObjects.Text,
  ) => void;
  profile?: (id: string) => Readonly<CombatProfile> | undefined;
  ready: (bridge: OnlineBridge) => void;
  targeting: (active: boolean) => void;
  error: (message: string) => void;
}
class OnlineScene extends Phaser.Scene {
  private feedback!: ArenaFeedback;
  private sounds = new ArenaSounds();
  private feedbackHits = new Set<string>();
  private landed = true;
  private state: RoomSnapshot | null = null;
  private snapshots: ReceivedSnapshot[] = [];
  private off: () => void = () => {};
  private environment!: ReturnType<typeof makeWorld>;
  private scenery!: ReturnType<typeof makeTacticalScenery>;
  private graphics!: Phaser.GameObjects.Graphics;
  private guide!: Phaser.GameObjects.Graphics;
  private signatureVisuals!: ReturnType<typeof makeSignatureVisuals>;
  private pickup!: Phaser.GameObjects.Image;
  private players = new Map<
    string,
    { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text }
  >();
  private effects = new Map<string, Phaser.GameObjects.Sprite>();
  private fx = new Map<string, { visual: ReturnType<typeof makeAbilityFx>; model: Signatures }>();
  private pickupExtras: Phaser.GameObjects.Image[] = [];
  private labels = new Map<string, Phaser.GameObjects.Text>();
  private touchInput: TouchInput = { ...EMPTY_TOUCH };
  private held = new Set<string>();
  private angle = 0;
  private rawAngle = 0;
  private leadPoint: { x: number; y: number } | null = null;
  private castFeedback = new CastFeedback();
  private source: 'mouse' | 'stick' | 'facing' = 'facing';
  private mouse = { x: 0, y: 0 };
  private mouseFire = false;
  private attack = false;
  private seq = 0;
  private jumps = 0;
  private abilityPoint: { x: number; y: number } | undefined;
  private prediction = new MovementPrediction();
  private timeline = new SnapshotTimeline();
  private predictedJump = 0;
  private wallsCache: readonly Box[] = [];
  private diagnosticAt = 0;
  private get body() {
    return this.prediction.body;
  }
  private skill: SignatureInput | null = null;
  private preview: AimPreview | null = null;
  private previewModel!: Signatures;
  private cadence = new InputCadence();
  private urgent = false;
  private suspended = false;
  private graphicsLost = false;
  private delayedBefore = false;
  private reduced = false;
  private wasDead = false;
  private followed = '';
  constructor(
    private connection: OnlineConnection,
    private cb: Callbacks,
  ) {
    super('online-arena');
  }
  preload() {
    queueMageSheets(this);
    queueEnvironmentAssets(this);
    queueTacticalAssets(this);
    queueAbilityFx(this);
    this.load.on('loaderror', (f: Phaser.Loader.File) =>
      this.cb.error('Artwork failed to load: ' + f.key),
    );
  }
  create() {
    if (perf.enabled)
      this.prediction.onCorrection = (n, snap) => {
        perf.sample('correctionPixels', n);
        if (n > 0.5) perf.count(snap ? 'snaps' : 'corrections');
      };
    this.feedback = new ArenaFeedback(this);
    registerMageAnimations(this);
    validateEnvironmentAssets(this);
    validateTacticalAssets(this);
    makePracticeTextures(this);
    const state = this.connection.state!;
    this.wallsCache = [...platformsFor(state.map), ...coverPartsFor(state.map)];
    this.environment = makeWorld(this, state.map);
    this.scenery = makeTacticalScenery(this, state.map);
    this.graphics = this.add.graphics().setDepth(14);
    this.guide = this.add.graphics().setDepth(15);
    this.signatureVisuals = makeSignatureVisuals(this);
    const packs = pickupBoxesFor(state.map);
    this.pickup = this.add
      .image(packs[0].x + 20, packs[0].y + 40, 'health-pickup')
      .setOrigin(0.5, 1)
      .setScale(2)
      .setDepth(8);
    for (const pack of packs.slice(1))
      this.pickupExtras.push(
        this.add
          .image(pack.x + 20, pack.y + 40, 'health-pickup')
          .setOrigin(0.5, 1)
          .setScale(2)
          .setDepth(8),
      );
    try {
      this.reduced =
        localStorage.getItem('strike.reduced') === 'true' ||
        matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {}
    this.accept();
    this.off = this.connection.subscribe(() => this.accept());
    const keydown = (e: KeyboardEvent) => {
      perf.input();
      if ((e.target as HTMLElement)?.matches('input,select,button')) return;
      if (['Space', 'KeyW', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
        e.preventDefault();
      this.held.add(e.code);
      if (e.repeat) return;
      if (
        ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyF', 'Space', 'KeyW', 'ArrowUp'].includes(
          e.code,
        )
      )
        this.urgent = true;
      if (['Space', 'KeyW', 'ArrowUp'].includes(e.code)) this.queueJump();
      if (e.code === 'KeyF') this.attack = true;
      if (e.code === 'KeyQ') this.ability({ phase: 'start', source: 'mouse', x: 0, y: 0 });
      if (e.code === 'Escape') this.cancelSkill();
    };
    const keyup = (e: KeyboardEvent) => {
      this.held.delete(e.code);
      if (['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'KeyF'].includes(e.code)) this.urgent = true;
      if (e.code === 'KeyQ') this.ability({ phase: 'release', source: 'mouse', x: 0, y: 0 });
    };
    const clear = () => this.clear(),
      hidden = () => {
        if (document.hidden) this.clear();
      };
    const release = () => {
      if (this.mouseFire) this.urgent = true;
      this.mouseFire = false;
    };
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch && p.event?.target === this.game.canvas) {
        this.mouse = { x: p.x, y: p.y };
        this.source = 'mouse';
      }
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.wasTouch || p.event?.target !== this.game.canvas) return;
      this.mouse = { x: p.x, y: p.y };
      this.source = 'mouse';
      if (p.rightButtonDown()) this.cancelSkill();
      else if (!this.skill) {
        this.mouseFire = true;
        this.attack = true;
        this.urgent = true;
      }
    });
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', clear);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    document.addEventListener('visibilitychange', hidden);
    this.scale.on('resize', this.resize, this);
    this.resize();
    // Game.destroy emits destroy even when a scene never receives shutdown.
    const detachInput = () => {
      this.off();
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', clear);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      document.removeEventListener('visibilitychange', hidden);
      this.scale.off('resize', this.resize, this);
    };
    this.events.once('shutdown', detachInput);
    this.events.once('destroy', detachInput);
    graphicsLifecycle(this.game, (lost) => {
      this.graphicsLost = lost;
      this.clear();
      this.cb.graphics?.(lost);
    });
    this.cb.ready({
      touch: (i) => {
        if (
          Math.sign(i.move) !== Math.sign(this.touchInput.move) ||
          i.attacking !== this.touchInput.attacking
        )
          this.urgent = true;
        if (i.fireOnce || (i.attacking && !this.touchInput.attacking)) {
          this.attack = true;
          this.urgent = true;
        }
        this.touchInput = { ...i };
        if (i.aiming) {
          this.rawAngle = Math.atan2(i.aimY, i.aimX);
          this.source = 'stick';
        } else if (this.source === 'facing' && i.move) this.rawAngle = i.move < 0 ? Math.PI : 0;
      },
      jump: () => this.queueJump(),
      ability: (i) => this.ability(i),
      suspend: (v) => {
        this.suspended = v;
        if (v) this.clear();
      },
    });
    this.game.canvas.focus({ preventScroll: true });
  }
  private self() {
    return this.state?.players.find((p) => p.id === this.connection.credentials?.id);
  }
  private walls() {
    return this.wallsCache;
  }
  private clear() {
    this.castFeedback.clear();
    this.cadence.reset();
    this.urgent = false;
    this.held.clear();
    this.touchInput = { ...EMPTY_TOUCH };
    this.mouseFire = false;
    this.attack = false;
    this.abilityPoint = undefined;
    this.cancelSkill();
    if (this.state?.phase === 'match' && this.connection.status === 'Connected')
      this.sendFrame(true);
  }
  private queueJump() {
    if (
      this.self()?.health &&
      !this.connection.delayed &&
      !this.graphicsLost &&
      !this.suspended &&
      !this.state?.countdownMs &&
      this.connection.status === 'Connected' &&
      this.state?.phase === 'match'
    ) {
      this.jumps++;
      this.urgent = true;
    }
  }
  private cancelSkill() {
    this.skill = null;
    this.preview = null;
    this.cb.targeting(false);
    this.guide?.clear();
    this.signatureVisuals?.clearPreview();
    const host = this.game?.canvas?.parentElement;
    if (host) host.dataset.phasePreview = 'null';
  }
  private accept() {
    const state = this.connection.state;
    if (!state || state === this.state) return;
    const old = this.self(),
      previous = this.state;
    this.state = state;
    this.environment?.useSnapshot(state.environment ?? [], state.now);
    if (this.environment)
      for (const c of state.combat) {
        for (const f of c.impacts)
          this.environment.react(f.x, f.y, c.owner + ':impact:' + f.id, c.mage);
        for (const f of c.effects)
          this.environment.react(f.x, f.y, c.owner + ':ability:' + f.id, c.mage);
      }
    const self = this.self();
    if (!self) return;
    if (old && self.x !== null && self.y !== null) {
      const predictedCast = this.castFeedback.reconcile(self.seq, self.shots, performance.now());
      if (self.shots > old.shots && !predictedCast)
        this.feedback.emit('cast', self.x, self.y, self.mage, this.reduced);
      if (self.health < old.health) this.castFeedback.clear();
      if (self.health < old.health)
        this.feedback.emit(
          'hurt',
          self.x + self.width / 2,
          self.y + self.height,
          self.mage,
          this.reduced,
        );
    }
    const live = new Set<string>();
    for (const c of state.combat)
      if (c.owner === self.id)
        for (const i of c.impacts) {
          const key = c.owner + ':' + i.id;
          live.add(key);
          if (!this.feedbackHits.has(key) && previous)
            this.feedback.emit(
              i.kind === 'hit' ? 'hit' : 'blocked',
              i.x,
              i.y,
              c.mage,
              this.reduced,
            );
        }
    this.feedbackHits = live;
    this.sounds.snapshot(
      state,
      self.id,
      !this.suspended && !this.graphicsLost && !this.connection.delayed,
      this.connection.local,
      this.cb.audioBossId?.(),
    );
    this.snapshots.push({ state, at: performance.now() });
    if (this.snapshots.length > 12) this.snapshots.shift();
    this.seq = Math.max(this.seq, self.seq);
    // Resume the server-owned event counter after reload; never relax replay validation.
    this.jumps = Math.max(this.jumps, self.jumpCounter ?? 0);
    this.predictedJump = Math.max(this.predictedJump, self.jumpCounter ?? 0);
    if (!this.previewModel || this.previewModel.combat.mage !== self.mage)
      this.previewModel = new Signatures(new CharacterCombat(self.mage));
    const phased =
      self.mage === 'wanderer' &&
      state.combat
        .find((c) => c.owner === self.id)
        ?.effects.some(
          (f) =>
            f.kind === 'spark' &&
            !previous?.combat.find((c) => c.owner === self.id)?.effects.some((v) => v.id === f.id),
        );
    const reset =
      phased ||
      !self.health ||
      old?.deaths !== self.deaths ||
      !old?.health ||
      this.connection.status !== 'Connected' ||
      state.phase !== 'match';
    if (self.x !== null && self.y !== null)
      this.prediction.reconcile(
        {
          x: self.x,
          y: self.y,
          width: self.width,
          height: self.height,
          vx: self.vx,
          vy: self.vy,
          grounded: self.grounded,
          jumps: Object.assign(new JumpController(), self.jumpState),
        },
        self.seq,
        this.walls(),
        reset,
      );
    if (!self.health || this.connection.status !== 'Connected' || state.phase !== 'match') {
      if (!this.wasDead || (!self.health && old?.health)) this.clear();
      this.wasDead = !self.health;
      this.prediction.reset();
      this.predictedJump = this.jumps;
    } else if (this.wasDead) {
      this.clear();
      this.wasDead = false;
      this.predictedJump = this.jumps;
    }
  }
  private slowFor(self: PublicPlayer) {
    if (this.state?.prisonSlows) return this.state.prisonSlows[self.id] ?? 0;
    if (!self.health || self.protectedMs || self.x === null || self.y === null) return 0;
    const { combat, now } = this.state!,
      walls = this.walls(),
      body = { ...self, x: self.x, y: self.y };
    let slow = 0;
    for (const cast of combat) {
      if (cast.owner === self.id || !cast.fields.length) continue;
      const profile = this.cb.profile?.(cast.owner) ?? PROFILES[cast.mage];
      for (const field of cast.fields) {
        if (
          now >= field.startsAt &&
          now < field.endsAt &&
          prisonContains(prisonRegion(field.point, profile, walls), body, walls)
        ) {
          slow = Math.max(slow, profile.slow);
        }
      }
    }
    return slow;
  }
  private movement() {
    const self = this.self();
    return this.suspended ||
      this.graphicsLost ||
      this.connection.delayed ||
      !self?.health ||
      !!this.state?.countdownMs
      ? 0
      : this.touchInput.move ||
          Number(this.held.has('KeyD') || this.held.has('ArrowRight')) -
            Number(this.held.has('KeyA') || this.held.has('ArrowLeft'));
  }
  private sendFrame(clear = false) {
    const self = this.self();
    if (
      !self ||
      (!clear && this.connection.delayed) ||
      this.state?.phase !== 'match' ||
      this.connection.status !== 'Connected'
    )
      return;
    const move = clear ? 0 : this.movement();
    if (this.source === 'facing' && move) this.rawAngle = move < 0 ? Math.PI : 0;
    const fire =
      !clear &&
      !this.graphicsLost &&
      !this.suspended &&
      !this.state?.countdownMs &&
      self.health > 0 &&
      !this.skill &&
      (this.mouseFire || this.attack || this.touchInput.attacking);
    const input: InputFrame = {
      seq: ++this.seq,
      move,
      angle: this.angle,
      fire,
      jump: this.jumps,
      ...(!clear && this.abilityPoint ? { ability: this.abilityPoint } : {}),
    };
    this.abilityPoint = undefined;
    this.attack = false;
    const now = performance.now(),
      age = Math.max(0, now - (this.snapshots.at(-1)?.at ?? now)),
      profile = PROFILES[self.mage];
    if (
      fire &&
      this.castFeedback.attempt(
        now,
        input.seq,
        self.shots,
        Math.max(0, self.attackMs - age),
        profile.intervalMs,
        self.clip !== 'hurt' && self.clip !== 'cast' && self.health > 0 && !this.connection.delayed,
        ((CHARACTERS[self.mage].animations.cast.end -
          CHARACTERS[self.mage].animations.cast.start +
          1) /
          CHARACTERS[self.mage].animations.cast.fps) *
          1000,
        self.casts,
      )
    ) {
      const b = this.body;
      if (b) this.feedback.emit('cast', b.x, b.y, self.mage, this.reduced);
    }
    this.connection.input(input);
    perf.consumeInput('eventToInputSend');
  }
  private aimWalls() {
    return [
      ...this.walls(),
      ...livingLayout(this.state!.map).filter(
        (p) =>
          p.limit > 0 && (this.state!.environment?.find((v) => v.id === p.id)?.hits ?? 0) < p.limit,
      ),
    ];
  }
  private resolveBasicAim() {
    const self = this.self(),
      b = this.body;
    if (!self || !b) return;
    if (this.source === 'facing' && this.movement())
      this.rawAngle = this.movement() < 0 ? Math.PI : 0;
    this.angle = this.rawAngle;
    this.leadPoint = null;
    if (!this.connection.local) return;
    const p = PROFILES[self.mage],
      spec = CHARACTERS[self.mage],
      prefs = controlPreferences.get(),
      from = {
        x: b.x + b.width / 2 + (Math.cos(this.rawAngle) < 0 ? -1 : 1) * spec.castOffset.x,
        y: b.y + b.height + spec.castOffset.y,
      };
    const targets = this.state!.players.filter(
      (t) => t.id !== self.id && t.x !== null && t.y !== null && t.protectedMs <= 0,
    ).map((t) => ({ ...t, x: t.x!, y: t.y! }));
    const result = basicAim(
      from,
      this.rawAngle,
      p.speed,
      p.range,
      targets,
      this.aimWalls(),
      this.phaseView(),
      prefs.survivalAssist,
      prefs.leadMarker,
      p.radius,
    );
    this.angle = result.angle;
    this.leadPoint = result.lead;
  }
  private phaseView() {
    const c = this.cameras.main,
      a = c.getWorldPoint(0, 0),
      b = c.getWorldPoint(c.width, c.height);
    return { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y };
  }
  private ability(input: SignatureInput) {
    const self = this.self();
    if (input.phase === 'cancel') {
      this.cancelSkill();
      return;
    }
    if (input.phase === 'start' && self?.health && self.cooldownMs && !this.suspended)
      gameAudio.play('unavailable', { volume: 0.22, priority: 2 });
    if (
      !self ||
      !self.health ||
      self.cooldownMs ||
      this.state?.countdownMs ||
      this.connection.delayed ||
      this.graphicsLost ||
      this.suspended ||
      this.connection.status !== 'Connected'
    )
      return;
    const changed =
      input.source === 'touch' &&
      !!this.skill &&
      (input.x !== this.skill.x || input.y !== this.skill.y);
    if (input.phase === 'start') {
      if (self.clip === 'cast' || self.clip === 'hurt') return;
      this.skill = { ...input };
      this.mouseFire = false;
      this.cb.targeting(true);
    } else if (!this.skill) return;
    else if (input.source === 'touch') this.skill = { ...input };
    if (self.mage !== 'wanderer' || input.phase !== 'release' || !this.preview || changed)
      this.updatePreview();
    if (input.phase === 'release') {
      if (this.preview?.valid) {
        this.abilityPoint = { ...this.preview.point };
        this.urgent = true;
      }
      this.cancelSkill();
    }
  }
  private updatePreview() {
    const self = this.self(),
      b = this.body,
      i = this.skill;
    if (!self || !b || !i) return;
    const profile = PROFILES[self.mage],
      feet = { x: b.x + b.width / 2, y: b.y + b.height };
    const point =
        i.source === 'mouse'
          ? this.cameras.main.getWorldPoint(this.mouse.x, this.mouse.y)
          : self.mage === 'wanderer'
            ? phaseTouchPoint(feet, i, phaseBounds(b, this.phaseView()))
            : { x: feet.x + i.x * profile.abilityRange, y: feet.y + i.y * profile.abilityRange },
      length = Math.hypot(i.x, i.y),
      free = self.mage === 'fire' || self.mage === 'wizard';
    this.previewModel.combat.targets = this.state!.players.filter(
      (p) =>
        p.id !== self.id && p.health > 0 && p.protectedMs === 0 && p.x !== null && p.y !== null,
    ).map((p) => ({
      id: p.id,
      x: p.x!,
      y: p.y!,
      width: p.width,
      height: p.height,
      health: p.health,
      resetAt: Infinity,
      vy: 0,
      slow: 0,
      floor: p.y!,
      direction: 1,
      escaped: 0,
    }));
    const cancelled = length > TARGETING.touchCancelRadius;
    if (i.source === 'touch' && (cancelled || (!free && length < TARGETING.touchDeadZone)))
      this.preview = {
        valid: false,
        point,
        reason: cancelled ? 'RELEASE TO CANCEL' : 'DRAG TO AIM',
        ids: [],
        cancelled,
      };
    else
      this.preview = this.previewModel.preview(
        point,
        { body: b, walls: this.walls(), viewport: this.phaseView(), canAct: true },
        this.preview ?? undefined,
      );
  }
  private resize() {
    this.cancelSkill();
    const c = this.cameras.main,
      { width, height } = this.scale,
      touch = matchMedia('(pointer: coarse)').matches || width <= 900,
      zoom = touch
        ? Phaser.Math.Clamp(Math.min(height / 700, width / 1100), 0.38, 1.2)
        : Phaser.Math.Clamp(height / 840, 0.45, 1.4);
    c.setBounds(0, 0, WORLD.width, WORLD.height).setZoom(
      Math.max(zoom, width / WORLD.width, height / WORLD.height),
    );
  }
  private sprite(key: string, texture: string) {
    let s = this.effects.get(key);
    if (!s) {
      s = this.add.sprite(0, 0, texture, 0).setDepth(14);
      this.effects.set(key, s);
    }
    return s;
  }
  update(_time: number, delta: number) {
    if (!this.environment || !this.state || !this.body || this.graphicsLost || this.cb.paused?.())
      return;
    const self = this.self();
    if (!self) return;
    const delayed = this.connection.delayed;
    if (delayed !== this.delayedBefore) {
      this.delayedBefore = delayed;
      this.clear();
      if (!delayed) this.prediction.reset();
    }
    if (delayed) return;
    const light = controlPreferences.get().lowEffects;
    this.feedback.update(delta, this.reduced || light);
    this.environment.animate(delta, this.reduced || light);
    this.scenery.animate(
      this.environment.windClock,
      this.reduced || light,
      this.environment.reaction,
    );
    this.graphics.clear();
    this.guide.clear();
    this.pickup.setVisible(this.state.pickup.available);
    for (let i = 0; i < this.pickupExtras.length; i++)
      this.pickupExtras[i].setVisible(this.state.pickups?.[i + 1]?.available ?? true);
    if (this.connection.status !== 'Connected') {
      this.clear();
      this.jumps = self.jumpCounter ?? this.jumps;
      this.predictedJump = this.jumps;
    }
    if (this.source === 'mouse') {
      const p = this.cameras.main.getWorldPoint(this.mouse.x, this.mouse.y);
      this.rawAngle = this.angle = Math.atan2(
        p.y - (this.body.y + this.body.height + CHARACTERS[self.mage].castOffset.y),
        p.x - (this.body.x + this.body.width / 2),
      );
    }
    this.resolveBasicAim();
    if (this.cadence.due(delta, this.urgent)) {
      this.sendFrame();
      this.urgent = false;
    }
    if (
      this.connection.status === 'Connected' &&
      this.state.phase === 'match' &&
      !this.state.countdownMs &&
      self.health
    ) {
      const jump = this.jumps > this.predictedJump;
      this.predictedJump = this.jumps;
      const remaining = this.body.jumps.remaining,
        landingSpeed = this.body.vy;
      this.prediction.advance(
        delta,
        this.seq,
        this.movement(),
        !this.suspended && jump,
        this.walls(),
        this.slowFor(self),
      );
      if (this.body.jumps.remaining < remaining)
        this.feedback.emit(
          this.body.jumps.remaining ? 'jump' : 'double',
          this.body.x + this.body.width / 2,
          this.body.y + this.body.height,
          self.mage,
          this.reduced,
        );
      if (this.body.grounded && !this.landed)
        this.feedback.emit(
          'land',
          this.body.x + this.body.width / 2,
          this.body.y + this.body.height,
          self.mage,
          this.reduced,
          landingSpeed,
        );
      this.landed = this.body.grounded;
      if (!this.suspended) this.sounds.move(this.body, this.state.map);
    }
    const frame = this.timeline.sample(this.snapshots, performance.now());
    this.updatePreview();
    this.renderPlayers(frame);
    this.renderCombat(frame);
    this.renderGuide();
    this.cb.frame?.(this, delta);
    this.cameras.main.setLerp(
      this.reduced ? 1 : 1 - Math.pow(0.88, Math.min(100, delta) / (1000 / 60)),
    );
    const host = this.game.canvas.parentElement;
    if (host && (this.skill || performance.now() >= this.diagnosticAt)) {
      this.diagnosticAt = performance.now() + 100;
      host.dataset.phasePreview = JSON.stringify(this.skill ? this.preview : null);
      host.dataset.viewX = String(this.cameras.main.worldView.x);
      host.dataset.viewY = String(this.cameras.main.worldView.y);
      host.dataset.zoom = String(this.cameras.main.zoom);
      host.dataset.visiblePlayers = String(
        [...this.players.values()].filter((p) => p.sprite.visible).length,
      );
      host.dataset.renderedProjectiles = String(
        [...this.effects.keys()].filter((k) => k.includes(':bolt:')).length,
      );
    }
  }
  private renderPlayers({ left, right, t, time }: ReturnType<typeof presentationFrame>) {
    let ownZone = '';
    for (const p of this.state!.players) {
      let render = this.players.get(p.id);
      const spec = CHARACTERS[p.mage];
      if (!render) {
        render = {
          sprite: this.add.sprite(0, 0, mageTexture('idle', p.mage), 0).setDepth(10),
          label: this.add
            .text(0, 0, '', {
              fontFamily: 'monospace',
              fontSize: '11px',
              backgroundColor: '#132433cc',
              color: '#eee0bb',
            })
            .setOrigin(0.5)
            .setDepth(12),
        };
        this.players.set(p.id, render);
      }
      const own = p.id === this.connection.credentials?.id,
        a = left.players.find((v) => v.id === p.id) ?? p,
        b = right.players.find((v) => v.id === p.id) ?? p;
      const predicted = own && this.body ? this.body : null;
      const pos = own ? this.prediction.position : null,
        phased =
          p.mage === 'wanderer' &&
          right.combat
            .find((c) => c.owner === p.id)
            ?.effects.some((f) => f.kind === 'spark' && f.bornAt > left.now),
        continuous = continuousPlayer(a, b) && !phased;
      const x = pos ? pos.x : continuous ? mix(a.x!, b.x!, t) : (p.x ?? 0),
        y = pos ? pos.y : continuous ? mix(a.y!, b.y!, t) : (p.y ?? 0);
      const conceal = own
        ? concealmentFor(
            predicted ?? { ...p, x, y },
            tacticsFor(this.state!.map).bushes,
            MAGE_VISIBILITY.characters[p.mage],
          )
        : { concealed: p.concealed, zoneId: '' };
      if (own) ownZone = conceal.zoneId;
      const sprite = render.sprite,
        px = x + p.width / 2,
        py = y + p.height;
      let clip = p.clip,
        frame = p.frame;
      const castAge = own ? this.castFeedback.visualAge(performance.now(), p.shots, p.casts) : null,
        castDuration =
          ((spec.animations.cast.end - spec.animations.cast.start + 1) / spec.animations.cast.fps) *
          1000;
      if (
        own &&
        predicted &&
        p.health &&
        (p.clip !== 'cast' || (castAge !== null && castAge >= castDuration)) &&
        p.clip !== 'hurt'
      ) {
        clip = !predicted.grounded
          ? predicted.vy < 0
            ? 'jump'
            : 'fall'
          : predicted.vx
            ? 'run'
            : 'idle';
        const anim = spec.animations[clip];
        frame =
          anim.start +
          (Math.floor(
            (Math.max(
              0,
              this.state!.now + Math.min(100, performance.now() - this.snapshots.at(-1)!.at),
            ) *
              anim.fps) /
              1000,
          ) %
            (anim.end - anim.start + 1));
      } else if (!own && continuous && a.clip === b.clip) {
        clip = a.clip;
        const anim = spec.animations[clip],
          count = anim.end - anim.start + 1;
        frame =
          anim.start +
          (anim.loop
            ? (a.frame - anim.start + Math.floor(((time - left.now) * anim.fps) / 1000)) % count
            : Math.min(
                count - 1,
                a.frame - anim.start + Math.floor(((time - left.now) * anim.fps) / 1000),
              ));
      }
      if (
        castAge !== null &&
        castAge < castDuration &&
        p.health &&
        p.clip !== 'hurt' &&
        !this.skill
      ) {
        clip = 'cast';
        const anim = spec.animations.cast;
        frame =
          anim.start + Math.min(anim.end - anim.start, Math.floor((castAge * anim.fps) / 1000));
      }
      sprite
        .setTexture(mageTexture(clip, p.mage), frame)
        .setOrigin(spec.art.origin.x / spec.art.width, spec.art.origin.y / spec.art.height)
        .setScale(spec.art.scale)
        .setPosition(px, py)
        .setFlipX(Math.cos(own ? this.angle : p.angle) < 0)
        .setVisible(!conceal.concealed && p.x !== null)
        .setAlpha(p.connected ? 1 : 0.45);
      const slowed = p.health > 0 && (this.state!.prisonSlows?.[p.id] ?? 0) > 0;
      if (
        p.health &&
        typeof p.hurtAt === 'number' &&
        Number.isFinite(p.hurtAt) &&
        this.state!.now >= p.hurtAt &&
        this.state!.now - p.hurtAt < 140
      )
        sprite.setTint(0xffc8a4);
      else if (slowed) sprite.setTint(0xbd9aff);
      else sprite.clearTint();
      const labelColor = own ? '#c1f5ef' : '#ffe1bb';
      if (render.label.style.color !== labelColor) render.label.setColor(labelColor);
      render.label
        .setPosition(px, py - 86)
        .setText(
          this.cb.label?.(p) ??
            `${own ? 'YOU / ' : 'OPPONENT / '}P${p.slot ?? ''} ${p.name}${p.health ? ` ${Math.ceil(p.health)}` : ' DOWN'}`,
        )
        .setVisible(!conceal.concealed && p.x !== null)
        .setFontSize(Math.round(9 / this.cameras.main.zoom));
      this.cb.styleActor?.(p, sprite, render.label);
      if (slowed && sprite.visible)
        this.graphics
          .lineStyle(2 / this.cameras.main.zoom, 0xcfadff, 0.82)
          .strokeEllipse(px, py - 3, 36, 10);
      if (p.protectedMs > 0 && !conceal.concealed)
        this.graphics.lineStyle(2, 0xb4dfbe, 0.7).strokeRect(px - 22, py - 76, 44, 76);
      if (
        own &&
        pos &&
        Math.abs(px - this.cameras.main.midPoint.x) > this.cameras.main.worldView.width * 0.7
      )
        this.cameras.main.centerOn(px, py - 145);
      if (own && this.followed !== p.id) {
        this.cameras.main.startFollow(
          sprite,
          false,
          this.reduced ? 1 : 0.12,
          this.reduced ? 1 : 0.12,
          0,
          145,
        );
        this.cameras.main.centerOn(px, py - 145);
        this.followed = p.id;
      }
    }
    this.scenery.setConcealedZone(ownZone);
    for (const [id, r] of this.players)
      if (!this.state!.players.some((p) => p.id === id)) {
        r.sprite.destroy();
        r.label.destroy();
        this.players.delete(id);
      }
  }
  private renderCombat({ left, right, t, time }: ReturnType<typeof presentationFrame>) {
    this.signatureVisuals.clearEvents();
    const reduced = this.reduced || controlPreferences.get().lowEffects;
    const active = new Set<string>(),
      labels = new Set<string>(),
      zoom = this.cameras.main.zoom,
      base = t >= 1 ? right : left;
    for (const delayedCombat of base.combat) {
      const own = delayedCombat.owner === this.connection.credentials?.id,
        combat = own
          ? (this.state!.combat.find((c) => c.owner === delayedCombat.owner) ?? delayedCombat)
          : delayedCombat,
        now = own ? this.state!.now : time,
        baseNow = own ? this.state!.now : base.now,
        next = own ? combat : right.combat.find((c) => c.owner === combat.owner),
        id = combat.owner,
        mage = combat.mage,
        spec = CHARACTERS[mage],
        profile = this.cb.profile?.(id) ?? PROFILES[mage],
        color = SPELL_VISUALS[mage].color,
        impacts = [
          ...new Map([...combat.impacts, ...(next?.impacts ?? [])].map((p) => [p.id, p])).values(),
        ].filter((p) => p.bornAt <= now);
      let fx = this.fx.get(id);
      if (!fx) {
        fx = { visual: makeAbilityFx(this), model: new Signatures(new CharacterCombat(mage)) };
        this.fx.set(id, fx);
      }
      fx.model.combat.timeMs = now;
      fx.model.effects = [
        ...new Map([...combat.effects, ...(next?.effects ?? [])].map((f) => [f.id, f])).values(),
      ].filter((f) => f.bornAt <= now && now < f.bornAt + f.duration);
      // Derive active fire effects from bounded snapshots, rather than retaining hit IDs forever.
      if (mage === 'fire')
        for (const p of impacts)
          if (now - p.bornAt < 500)
            fx.model.effects.push({
              id: 1000000 + p.id,
              kind: 'Fire-bomb',
              x: p.x,
              y: p.y,
              bornAt: p.bornAt,
              duration: 500,
              scale: 1.6,
              ground: false,
            });
      fx.visual.render(fx.model);
      this.signatureVisuals.confirmed(
        mage,
        profile,
        {
          effects: fx.model.effects,
          links: combat.links,
          meteors: combat.meteors,
          fields: combat.fields,
        },
        now,
        reduced,
      );
      for (const p of combat.projectiles) {
        const q = next?.projectiles.find((v) => v.id === p.id),
          point = projectilePose(
            p,
            q,
            impacts,
            baseNow,
            own ? baseNow : right.now,
            now,
            this.walls(),
            profile.radius,
            profile.range,
          );
        if (!point) continue;
        const { x, y } = point,
          key = id + ':bolt:' + p.id;
        active.add(key);
        const a = spec.animations.projectile,
          frame = a.start + (Math.floor(((now - p.bornAt) * a.fps) / 1000) % (a.end - a.start + 1)),
          o = a.origins![String(frame)];
        this.sprite(key, mageTexture('projectile', mage))
          .setPosition(x, y)
          .setFrame(frame)
          .setOrigin(o.x, o.y)
          .setRotation(p.angle)
          .setScale(
            spellEffectScale(mage, 'projectile', zoom) *
              Math.max(1, profile.radius / PROFILES[mage].radius),
          );
        for (let i = 1; i < p.history.length; i++) {
          const u = p.history[i - 1],
            v = p.history[i];
          this.graphics
            .lineStyle(
              mage === 'wizard' ? 5 : mage === 'fire' ? 4 : 2,
              color,
              (i / p.history.length) * 0.7,
            )
            .lineBetween(u.x, u.y, v.x, v.y + (mage === 'lightning' ? (i % 2 ? 4 : -4) : 0));
        }
        if (p.history.length) {
          const v = p.history.at(-1)!;
          this.graphics
            .lineStyle(mage === 'wizard' ? 5 : mage === 'fire' ? 4 : 2, color, 0.7)
            .lineBetween(v.x, v.y, x, y);
        }
      }
      for (const p of impacts) {
        const key = id + ':impact:' + p.id,
          a = spec.animations.impact,
          age = now - p.bornAt;
        if (age < 0 || age >= ((a.end - a.start + 1) / a.fps) * 1000) continue;
        active.add(key);
        const frame = Math.min(a.end, a.start + Math.floor((age * a.fps) / 1000)),
          o = a.origins![String(frame)];
        this.sprite(key, mageTexture('impact', mage))
          .setPosition(p.x, p.y)
          .setFrame(frame)
          .setOrigin(o.x, o.y)
          .setRotation(p.angle)
          .setScale(spellEffectScale(mage, 'impact', zoom));
      }
      for (const m of combat.meteors) {
        if (now < m.warningEnd || now >= m.impactAt) continue;
        const key = id + ':meteor:' + m.id,
          a = spec.animations.projectile;
        const frame = a.start + (Math.floor((now * a.fps) / 1000) % (a.end - a.start + 1));
        active.add(key);
        this.sprite(key, mageTexture('projectile', mage))
          .setPosition(
            m.point.x,
            m.point.y - ((m.point.y - m.fallStart.y) * (m.impactAt - now)) / profile.meteorFallMs,
          )
          .setRotation(Math.PI / 2)
          .setScale(3)
          .setFrame(frame);
      }
      for (const field of combat.fields) {
        const key = id + ':field:' + field.id,
          pose = prisonFrame(field, now, profile.warningMs);
        active.add(key);
        labels.add(key);
        this.sprite(key, 'rune-charge')
          .setTexture('rune-' + pose.phase, pose.frame)
          .setAlpha(pose.alpha)
          .setDepth(9)
          .setScale(2)
          .setOrigin(0.5, 1)
          .setPosition(field.point.x, field.point.y + 2);
        let label = this.labels.get(key);
        if (!label) {
          label = this.add
            .text(0, 0, '', {
              fontFamily: 'monospace',
              color: '#dfcaff',
              backgroundColor: '#132433',
            })
            .setOrigin(0.5)
            .setDepth(15);
          this.labels.set(key, label);
        }
        label
          .setFontSize(Math.round(9 / zoom))
          .setPosition(field.point.x, field.point.y - profile.fieldHeight - 20)
          .setText(prisonCaption(field, now, profile));
      }
    }
    for (const [key, s] of this.effects)
      if (!active.has(key)) {
        s.destroy();
        this.effects.delete(key);
      }
    for (const [key, s] of this.labels)
      if (!labels.has(key)) {
        s.destroy();
        this.labels.delete(key);
      }
    for (const [id, fx] of this.fx)
      if (!this.state!.combat.some((c) => c.owner === id)) {
        fx.visual.clear();
        this.fx.delete(id);
      }
  }
  private renderGuide() {
    const self = this.self(),
      b = this.body;
    if (!self || !b || !self.health) return;
    const profile = PROFILES[self.mage],
      c = SPELL_VISUALS[self.mage].color,
      feet = { x: b.x + b.width / 2, y: b.y + b.height },
      zoom = this.cameras.main.zoom;
    if (!this.skill) {
      if (!self.concealed) {
        const spec = CHARACTERS[self.mage],
          x = feet.x + (Math.cos(this.angle) < 0 ? -1 : 1) * spec.castOffset.x,
          y = feet.y + spec.castOffset.y;
        const end = guideEndpoint({ x, y }, this.angle, 140, this.aimWalls(), profile.radius),
          length = Math.hypot(end.x - x, end.y - y);
        for (const d of [28, 60, 96])
          if (d < length)
            this.guide
              .fillStyle(c, self.attackMs ? 0.3 : 0.6)
              .fillCircle(x + Math.cos(this.angle) * d, y + Math.sin(this.angle) * d, 1 / zoom);
        this.guide.lineStyle(1 / zoom, c, 0.7).strokeCircle(end.x, end.y, 3 / zoom);
        if (this.leadPoint)
          this.guide
            .lineStyle(1 / zoom, c, 0.45)
            .strokeCircle(this.leadPoint.x, this.leadPoint.y, 6 / zoom);
      }
      return;
    }
    if (this.preview)
      this.signatureVisuals.draw({
        mage: self.mage,
        aim: this.preview,
        body: b,
        profile,
        targets: this.previewModel.combat.targets,
        reduced: this.reduced || controlPreferences.get().lowEffects,
      });
  }
}
export function createOnlineArena(
  parent: HTMLDivElement,
  connection: OnlineConnection,
  callbacks: Callbacks,
) {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    disableContextMenu: true,
    audio: { noAudio: true },
    parent,
    backgroundColor: '#294c54',
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth, height: parent.clientHeight },
    render: { antialias: false, powerPreference: 'high-performance' },
    scene: new OnlineScene(connection, callbacks),
    banner: false,
  });
  perf.attach(game, 'Online / Survival');
  game.canvas.tabIndex = 0;
  game.canvas.setAttribute(
    'aria-label',
    'SORCERIFT Online arena. Move A/D, jump Space, aim mouse, click or F to cast. Hold Q to aim a signature; release to cast, Escape to cancel. Touch uses the existing move, aim/fire, Jump and signature controls.',
  );
  const observer = new ResizeObserver((entries) => {
    const { width, height } = entries[0].contentRect;
    if (width > 0 && height > 0) game.scale.resize(Math.round(width), Math.round(height));
  });
  observer.observe(parent);
  game.events.once(Phaser.Core.Events.DESTROY, () => observer.disconnect());
  return game;
}
