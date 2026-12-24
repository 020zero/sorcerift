import { perf } from './performance/browser';
import { useControlPreferences } from './controlPreferences';
import { UIIcon, abilityIcon } from './UIIcon';
import { sampleAimStick, aimActive, releaseShot } from './aimFire';
import {
  FLOATING_JOYSTICKS,
  floatingLayout,
  clampStickOrigin,
  restingOrigin,
  inTouchZone,
  sampleMoveStick,
  type StickKind,
  type Point,
} from './floatingJoysticks';
import { TARGETING } from './game/targetingConfig';
import type { SignatureInput } from './game/signatureInput';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type CSSProperties,
} from 'react';
import { EMPTY_TOUCH, type TouchInput } from './game/config';
type Control = 'move' | 'aim' | 'jump';
type StickGesture = { id: number; anchor: Point; origin: Point; travel: number };
type SkillPointer = {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  requested: boolean;
  nextAttempt: number;
};
interface Props {
  onInput: (input: TouchInput) => void;
  onJump: () => void;
  jumpsRemaining: number;
  spellName: string;
  onAbility: (input: SignatureInput) => void;
  abilityName: string;
  cooldownMs: number;
  abilityTotalMs: number;
  canTarget: boolean;
  abilityAiming: boolean;
  sensitivity: number;
  attackMs?: number;
  attackTotalMs?: number;
}
export function TouchControls(props: Props) {
  const preferences = useControlPreferences(),
    preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const { onJump, jumpsRemaining, spellName, abilityName, cooldownMs, abilityTotalMs } = props;
  const callbacks = useRef(props);
  callbacks.current = props;
  const input = useRef<TouchInput>({ ...EMPTY_TOUCH }),
    pointers = useRef<Partial<Record<Control, number>>>({});
  const root = useRef<HTMLDivElement>(null),
    safeProbe = useRef<HTMLDivElement>(null),
    gestures = useRef<Partial<Record<StickKind, StickGesture>>>({});
  const [layout, setLayout] = useState(() =>
    floatingLayout({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }),
  );
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const resetRef = useRef<() => void>(() => {});
  const aimGesture = useRef({
    dx: 0,
    dy: 0,
    radius: 1,
    active: false,
    angle: null as number | null,
  });
  const skillPointer = useRef<SkillPointer | null>(null);
  const [move, setMove] = useState({ x: 0, y: 0 }),
    [aim, setAim] = useState({ x: 0, y: 0 }),
    [firing, setFiring] = useState(false),
    [skillOrigin, setSkillOrigin] = useState<{ x: number; y: number } | null>(null);
  const send = (fireOnce = false) => {
    input.current.attacking =
      preferencesRef.current.fireMode === 'hold' &&
      aimGesture.current.active &&
      !skillPointer.current;
    setFiring(input.current.attacking);
    callbacks.current.onInput({ ...input.current, ...(fireOnce ? { fireOnce: true } : {}) });
  };
  const beginSkill = (now: number) => {
    const p = skillPointer.current,
      c = callbacks.current;
    if (!p || c.abilityAiming || !c.canTarget || c.cooldownMs > 0 || now < p.nextAttempt) return;
    // Finish the already-committed basic wind-up before starting the existing
    // signature gesture. No spell cancellation, new cooldown or combat queue.
    p.nextAttempt = now + 50;
    p.requested = true;
    c.onAbility({ phase: 'start', source: 'touch', x: 0, y: 0 });
    c.onAbility({ phase: 'move', source: 'touch', x: p.dx, y: p.dy });
  };
  const skill = (phase: SignatureInput['phase'], event: PointerEvent<HTMLButtonElement>) => {
    perf.input();
    event.preventDefault();
    event.stopPropagation();
    if (phase === 'start') {
      if (skillPointer.current || callbacks.current.cooldownMs > 0) return;
      skillPointer.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dx: 0,
        dy: 0,
        requested: false,
        nextAttempt: 0,
      };
      setSkillOrigin({ x: event.clientX, y: event.clientY });
      event.currentTarget.setPointerCapture(event.pointerId);
      send();
      beginSkill(performance.now());
      return;
    }
    const p = skillPointer.current;
    if (!p || p.id !== event.pointerId) return;
    p.dx = (event.clientX - p.x) / TARGETING.touchFullRangePx;
    p.dy = (event.clientY - p.y) / TARGETING.touchFullRangePx;
    if (phase === 'release' || phase === 'cancel') {
      // A gesture released before its basic wind-up finishes is simply cancelled.
      callbacks.current.onAbility({
        phase: phase === 'release' && p.requested ? 'release' : 'cancel',
        source: 'touch',
        x: p.dx,
        y: p.dy,
      });
      skillPointer.current = null;
      setSkillOrigin(null);
      send();
    } else if (p.requested)
      callbacks.current.onAbility({ phase, source: 'touch', x: p.dx, y: p.dy });
  };
  useLayoutEffect(() => {
    const measure = () => {
      if (!root.current || !safeProbe.current) return;
      const rect = root.current.getBoundingClientRect(),
        style = getComputedStyle(safeProbe.current),
        viewport = window.visualViewport;
      const x = Math.max(rect.left, viewport?.offsetLeft ?? 0),
        y = Math.max(rect.top, viewport?.offsetTop ?? 0);
      const width =
          Math.min(rect.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth)) - x,
        height =
          Math.min(rect.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - y;
      const next = floatingLayout(
        { x, y, width, height },
        {
          left: parseFloat(style.paddingLeft) || 0,
          right: parseFloat(style.paddingRight) || 0,
          top: parseFloat(style.paddingTop) || 0,
          bottom: parseFloat(style.paddingBottom) || 0,
        },
      );
      if (JSON.stringify(next) === JSON.stringify(layoutRef.current)) return;
      resetRef.current();
      layoutRef.current = next;
      setLayout(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    window.visualViewport?.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('scroll', measure);
    };
  }, []);
  useEffect(() => {
    let frame = 0;
    const reset = (updateView = true) => {
      if (skillPointer.current)
        callbacks.current.onAbility({ phase: 'cancel', source: 'touch', x: 0, y: 0 });
      skillPointer.current = null;
      pointers.current = {};
      gestures.current = {};
      aimGesture.current = { dx: 0, dy: 0, radius: 1, active: false, angle: null };
      input.current = { ...EMPTY_TOUCH };
      root.current?.querySelectorAll('[data-pointer-id]').forEach((element) => {
        const id = Number((element as HTMLElement).dataset.pointerId);
        if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
      });
      if (updateView) {
        setMove({ x: 0, y: 0 });
        setAim({ x: 0, y: 0 });
        setFiring(false);
        setSkillOrigin(null);
      }
      callbacks.current.onInput({ ...EMPTY_TOUCH });
    };
    const clear = () => reset(),
      hidden = () => {
        if (document.hidden) reset();
      };
    resetRef.current = clear;
    const tick = (now: number) => {
      if (pointers.current.aim !== undefined) {
        const g = aimGesture.current,
          s = sampleAimStick(
            g.dx,
            g.dy,
            g.radius,
            callbacks.current.sensitivity,
            FLOATING_JOYSTICKS.deadZone,
          );
        if (g.active) {
          input.current.aimX = Math.cos(g.angle ?? s.angle);
          input.current.aimY = Math.sin(g.angle ?? s.angle);
        }
        input.current.aiming = g.active;
      }
      // Idle frames never send touch input, so desktop mouse aiming stays intact.
      if (Object.keys(pointers.current).length || skillPointer.current) {
        send();
        beginSkill(now);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', hidden);
      resetRef.current = () => {};
      reset(false);
    };
    // Mutable held input and callbacks are read through refs; snapshots do not restart gestures.
  }, []);
  const drag = (kind: 'move' | 'aim', event: PointerEvent<HTMLElement>) => {
    if (pointers.current[kind] !== event.pointerId) return;
    const gesture = gestures.current[kind];
    if (!gesture) return;
    const dx = event.clientX - gesture.anchor.x,
      dy = event.clientY - gesture.anchor.y;
    if (kind === 'move') {
      const s = sampleMoveStick(dx, dy, gesture.travel, preferencesRef.current.movementSensitivity);
      input.current.move = s.active ? s.x : 0;
      setMove({ x: s.x, y: s.y });
    } else {
      const g = aimGesture.current,
        s = sampleAimStick(
          dx,
          dy,
          gesture.travel,
          callbacks.current.sensitivity,
          FLOATING_JOYSTICKS.deadZone,
        );
      const active = aimActive(
        (Math.hypot(dx, dy) / gesture.travel) * callbacks.current.sensitivity,
        g.active,
      );
      if (active) g.angle = s.angle;
      g.dx = dx;
      g.dy = dy;
      g.radius = gesture.travel;
      g.active = active;
      input.current.aiming = active;
      if (active) {
        input.current.aimX = Math.cos(g.angle!);
        input.current.aimY = Math.sin(g.angle!);
      }
      setAim({ x: s.x, y: s.y });
    }
    send();
  };
  const start = (kind: Control, event: PointerEvent<HTMLElement>) => {
    perf.input();
    event.preventDefault();
    event.stopPropagation();
    if (pointers.current[kind] !== undefined) return;
    if (kind === 'move' || kind === 'aim') {
      const anchor = { x: event.clientX, y: event.clientY },
        current = layoutRef.current;
      if (!inTouchZone(anchor, current.zones[kind])) return;
      const origin = preferencesRef.current.floating
        ? clampStickOrigin(anchor, current)
        : restingOrigin(kind, current, preferencesRef.current.stickY);
      gestures.current[kind] = {
        id: event.pointerId,
        anchor: preferencesRef.current.floating ? anchor : origin,
        origin,
        travel: current.travel,
      };
    }
    pointers.current[kind] = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (kind === 'move' || kind === 'aim') drag(kind, event);
    else {
      input.current.jump = true;
      onJump();
      send();
    }
  };
  const end = (kind: Control, event: PointerEvent<HTMLElement>, cancelled = false) => {
    if (pointers.current[kind] !== event.pointerId) return;
    const once =
      kind === 'aim' &&
      releaseShot(
        preferencesRef.current.fireMode,
        aimGesture.current.active,
        cancelled,
        (callbacks.current.attackMs ?? 0) > 0,
        !!skillPointer.current,
      );
    delete pointers.current[kind];
    if (kind === 'move') {
      delete gestures.current.move;
      input.current.move = 0;
      setMove({ x: 0, y: 0 });
    }
    if (kind === 'aim') {
      delete gestures.current.aim;
      aimGesture.current.active = false;
      aimGesture.current.angle = null;
      input.current.aiming = false;
      setAim({ x: 0, y: 0 });
    }
    if (kind === 'jump') input.current.jump = false;
    send(once);
  };
  useLayoutEffect(() => {
    resetRef.current();
  }, [preferences.fireMode]);
  const controlsStyle = {
    '--floating-radius': `${layout.radius}px`,
    '--floating-knob': `${layout.knobDiameter}px`,
    '--floating-action-x': `${layout.safe.width < layout.safe.height ? layout.safe.x + layout.safe.width / 2 : layout.zones.aim.x + Math.min(36, layout.safe.width * 0.04)}px`,
  } as CSSProperties;
  return (
    <div
      ref={root}
      className="touch-controls floating-controls"
      aria-label="Touch game controls"
      style={controlsStyle}
      data-fire-mode={preferences.fireMode}
      data-joystick-mode={preferences.floating ? 'floating' : 'fixed'}
    >
      <div className="touch-safe-probe" ref={safeProbe} aria-hidden="true" />
      {skillOrigin && (
        <div
          className="skill-drag-guide"
          aria-hidden="true"
          style={{
            left: skillOrigin.x,
            top: skillOrigin.y,
            width: TARGETING.touchFullRangePx * TARGETING.touchCancelRadius * 2,
            height: TARGETING.touchFullRangePx * TARGETING.touchCancelRadius * 2,
          }}
        >
          <small>CANCEL OUTSIDE</small>
        </div>
      )}
      {(['move', 'aim'] as const).map((kind) => {
        const value = kind === 'move' ? move : aim,
          gesture = gestures.current[kind],
          origin = gesture?.origin ?? restingOrigin(kind, layout, preferences.stickY),
          zone = layout.zones[kind];
        return (
          <div key={kind} className={`floating-${kind}`}>
            <div
              className={`touch-zone ${kind}-zone`}
              role="group"
              aria-label={kind === 'move' ? 'Movement touch zone' : 'Aim and fire touch zone'}
              aria-description={
                kind === 'aim'
                  ? `${spellName}. ${preferences.fireMode === 'release' ? 'Drag to aim; release for one spell. Return to centre to cancel.' : 'Drag to aim and fire; release to stop.'}`
                  : 'Touch anywhere in this zone, then drag to move.'
              }
              style={{
                left: zone.x - layout.bounds.x,
                top: zone.y - layout.bounds.y,
                width: zone.width,
                height: zone.height,
              }}
              data-pointer-id={pointers.current[kind]}
              onPointerDown={(e) => start(kind, e)}
              onPointerMove={(e) => drag(kind, e)}
              onPointerUp={(e) => end(kind, e)}
              onPointerCancel={(e) => end(kind, e, true)}
              onLostPointerCapture={(e) => end(kind, e, true)}
            />
            <div
              className={`touch-stick ${kind}-stick ${gesture ? 'is-active' : 'is-resting'} ${kind === 'aim' && firing ? 'is-firing' : ''}`}
              aria-hidden="true"
              data-active={!!gesture}
              data-origin-x={origin.x}
              data-origin-y={origin.y}
              data-anchor-x={gesture?.anchor.x}
              data-anchor-y={gesture?.anchor.y}
              data-input-x={value.x}
              data-input-y={value.y}
              data-firing={kind === 'aim' ? firing : undefined}
              data-ready={kind === 'aim' ? (props.attackMs ?? 0) <= 0 : undefined}
              style={{
                left: origin.x - layout.bounds.x - layout.radius,
                top: origin.y - layout.bounds.y - layout.radius,
              }}
            >
              {kind === 'aim' && (props.attackMs ?? 0) > 0 && (
                <svg className="basic-cooldown-ring" viewBox="0 0 100 100" aria-hidden="true">
                  <circle
                    cx="50"
                    cy="50"
                    r="45"
                    pathLength="100"
                    strokeDasharray={`${Math.min(1, (props.attackMs ?? 0) / (props.attackTotalMs ?? 1)) * 100} 100`}
                  />
                </svg>
              )}
              <span
                className="stick-thumb"
                style={{
                  transform: `translate(${value.x * layout.visualTravel}px,${value.y * layout.visualTravel}px)`,
                }}
              >
                <UIIcon name={kind} />
              </span>
              <span className="stick-label">
                {kind === 'move'
                  ? 'MOVE'
                  : (props.attackMs ?? 0) > 0
                    ? `${((props.attackMs ?? 0) / 1000).toFixed(1)}s`
                    : preferences.fireMode === 'release'
                      ? aimGesture.current.active
                        ? 'RELEASE TO FIRE'
                        : 'AIM · RELEASE'
                      : firing
                        ? 'FIRING'
                        : 'AIM + FIRE'}
              </span>
            </div>
          </div>
        );
      })}
      <button
        className="touch-jump"
        aria-label="Jump"
        data-pointer-id={pointers.current.jump}
        onPointerDown={(e) => start('jump', e)}
        onPointerUp={(e) => end('jump', e)}
        onPointerCancel={(e) => end('jump', e)}
        onLostPointerCapture={(e) => end('jump', e)}
        onClick={(e) => {
          if (e.detail === 0) onJump();
        }}
      >
        <span className="control-symbol">
          <UIIcon name="jump" />
        </span>
        <small>JUMP {jumpsRemaining}/2</small>
      </button>
      <button
        className="touch-ability"
        aria-label={abilityName}
        data-pointer-id={skillPointer.current?.id}
        disabled={cooldownMs > 0}
        style={{
          background: `conic-gradient(#31434ddd ${(cooldownMs / abilityTotalMs) * 360}deg,#60517ddd 0deg)`,
        }}
        onPointerDown={(e) => skill('start', e)}
        onPointerMove={(e) => skill('move', e)}
        onPointerUp={(e) => skill('release', e)}
        onPointerCancel={(e) => skill('cancel', e)}
        onLostPointerCapture={(e) => skill('cancel', e)}
      >
        <span>
          {cooldownMs > 0 ? (
            (cooldownMs / 1000).toFixed(1)
          ) : (
            <UIIcon name={abilityIcon(abilityName)} />
          )}
        </span>
        <small>{abilityName.toUpperCase()}</small>
      </button>
    </div>
  );
}
