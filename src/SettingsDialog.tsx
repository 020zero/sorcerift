import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { AIM_FIRE, aimSensitivity } from './aimFire';
import { AudioSettings } from './audio/AudioSettings';
import { controlPreferences, useControlPreferences } from './controlPreferences';
import { UIIcon, type UIIconName } from './UIIcon';
import './settings-dialog.css';

const categories = [
  { id: 'controls', label: 'Controls', icon: 'gamepad' },
  { id: 'assist', label: 'Aim Assist', icon: 'aim' },
  { id: 'audio', label: 'Audio', icon: 'sound' },
  { id: 'motion', label: 'Motion', icon: 'spark' },
] as const satisfies readonly { id: string; label: string; icon: UIIconName }[];

type Category = (typeof categories)[number]['id'];
type Props = {
  onClose: () => void;
  sensitivity: number;
  onSensitivity: (value: number) => void;
  reducedMotion?: { enabled: boolean; setEnabled: (value: boolean) => void };
  online?: boolean;
};

function Setting({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <label className="settings-field">
      <span>
        <strong>{label}</strong>
        {description && <small>{description}</small>}
      </span>
      {children}
    </label>
  );
}

export function SettingsDialog({
  onClose,
  sensitivity,
  onSensitivity,
  reducedMotion,
  online = false,
}: Props) {
  const [category, setCategory] = useState<Category>('controls');
  const pref = useControlPreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const available = categories.filter((tab) => !online || tab.id !== 'assist');
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const previous = document.activeElement;
    node.showModal();
    tabs.current?.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus();
    return () => {
      node.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [category]);

  const navigate = (event: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      tabs.current?.querySelectorAll<HTMLButtonElement>('[role=tab]') ?? [],
    );
    const index = available.findIndex((tab) => tab.id === category);
    let next = index;
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % available.length;
        break;
      case 'ArrowLeft':
        next = (index + available.length - 1) % available.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = available.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setCategory(available[next].id);
    buttons[next]?.focus();
  };
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby={id + '-title'}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <header className="settings-heading">
        <h2 id={id + '-title'}>Settings</h2>
        <button
          type="button"
          className="settings-close"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <UIIcon name="close" />
        </button>
      </header>
      <div
        ref={tabs}
        className="settings-tabs"
        role="tablist"
        aria-label="Settings categories"
        onKeyDown={navigate}
      >
        {available.map((tab) => (
          <button
            type="button"
            key={tab.id}
            role="tab"
            id={id + '-' + tab.id}
            aria-controls={id + '-panel-' + tab.id}
            aria-selected={category === tab.id}
            tabIndex={category === tab.id ? 0 : -1}
            onClick={() => setCategory(tab.id)}
          >
            <UIIcon name={tab.icon} />
            {tab.label}
          </button>
        ))}
      </div>
      {available.map((tab) => (
        <div
          key={tab.id}
          ref={tab.id === category ? panel : undefined}
          id={id + '-panel-' + tab.id}
          role="tabpanel"
          aria-labelledby={id + '-' + tab.id}
          className="settings-panel"
          hidden={tab.id !== category}
        >
          {tab.id === category &&
            (category === 'controls' ? (
              <div className="settings-fields">
                <Setting
                  label="Right-stick firing"
                  description="Fire while aiming or when you release."
                >
                  <select
                    aria-label="Right-stick firing"
                    value={pref.fireMode}
                    onChange={(e) =>
                      controlPreferences.set({
                        fireMode: e.currentTarget.value === 'release' ? 'release' : 'hold',
                      })
                    }
                  >
                    <option value="hold">Hold to fire</option>
                    <option value="release">Release to fire</option>
                  </select>
                </Setting>
                <Setting label="Aim/fire sensitivity">
                  <span className="settings-range">
                    <input
                      aria-label="Aim/fire sensitivity"
                      type="range"
                      min={AIM_FIRE.minSensitivity}
                      max={AIM_FIRE.maxSensitivity}
                      step="0.05"
                      value={sensitivity}
                      onChange={(e) => onSensitivity(aimSensitivity(Number(e.currentTarget.value)))}
                    />
                    <output aria-hidden="true">{sensitivity.toFixed(2)}×</output>
                  </span>
                </Setting>
                <Setting label="Floating joysticks" description="Turn off to use fixed positions.">
                  <input
                    aria-label="Floating joysticks"
                    type="checkbox"
                    checked={pref.floating}
                    onChange={(e) => controlPreferences.set({ floating: e.currentTarget.checked })}
                  />
                </Setting>
                <Setting
                  label="Movement sensitivity"
                  description="Adjust how far your thumb needs to move."
                >
                  <input
                    aria-label="Movement sensitivity"
                    type="range"
                    min="0.5"
                    max="1.75"
                    step="0.05"
                    value={pref.movementSensitivity}
                    onChange={(e) =>
                      controlPreferences.set({ movementSensitivity: Number(e.currentTarget.value) })
                    }
                  />
                </Setting>
                <Setting label="Stick height" description="Raise or lower the joysticks.">
                  <input
                    aria-label="Stick height"
                    type="range"
                    min="0.72"
                    max="0.82"
                    step="0.01"
                    value={pref.stickY}
                    onChange={(e) =>
                      controlPreferences.set({ stickY: Number(e.currentTarget.value) })
                    }
                  />
                </Setting>
              </div>
            ) : category === 'assist' ? (
              <div className="settings-fields">
                <Setting
                  label="Training aim help"
                  description="Light correction near a visible target."
                >
                  <input
                    aria-label="Training aim help"
                    type="checkbox"
                    checked={pref.trainingAssist}
                    onChange={(e) =>
                      controlPreferences.set({ trainingAssist: e.currentTarget.checked })
                    }
                  />
                </Setting>
                <Setting
                  label="Survival aim help"
                  description="Light correction without target lock."
                >
                  <input
                    aria-label="Survival aim help"
                    type="checkbox"
                    checked={pref.survivalAssist}
                    onChange={(e) =>
                      controlPreferences.set({ survivalAssist: e.currentTarget.checked })
                    }
                  />
                </Setting>
                <Setting
                  label="Estimated lead marker"
                  description="Shows where to aim ahead of a moving target in local modes."
                >
                  <input
                    aria-label="Estimated lead marker"
                    type="checkbox"
                    checked={pref.leadMarker}
                    onChange={(e) =>
                      controlPreferences.set({ leadMarker: e.currentTarget.checked })
                    }
                  />
                </Setting>
              </div>
            ) : category === 'audio' ? (
              <AudioSettings showHeading={false} />
            ) : (
              <div className="settings-fields">
                {reducedMotion && (
                  <Setting
                    label="Reduced motion"
                    description="Reduce background animation and camera movement."
                  >
                    <input
                      aria-label="Reduced motion"
                      type="checkbox"
                      checked={reducedMotion.enabled}
                      onChange={(e) => reducedMotion.setEnabled(e.currentTarget.checked)}
                    />
                  </Setting>
                )}
                <Setting label="Impact shake" description="Set to zero to turn off camera shake.">
                  <input
                    aria-label="Impact shake"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={pref.shake}
                    onChange={(e) =>
                      controlPreferences.set({ shake: Number(e.currentTarget.value) })
                    }
                  />
                </Setting>
              </div>
            ))}
        </div>
      ))}
    </dialog>
  );
}
