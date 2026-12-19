import { DriverAssists } from '../vehicle/VehiclePhysics';

export type ColorBlindMode = 'off' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export type SpeedUnit = 'kmh' | 'mph';

export interface GameSettings {
  units: SpeedUnit;
  fovBase: number;
  cameraShake: number; // 0..1
  masterVolume: number; // 0..1
  engineVolume: number; // 0..1
  effectsVolume: number; // 0..1
  ambienceVolume: number; // 0..1
  sfxVolume: number; // 0..1
  colorBlind: ColorBlindMode;
  assists: DriverAssists;
}

const SETTINGS_KEY = 'saltline_settings_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  units: 'kmh',
  fovBase: 58,
  cameraShake: 0.75,
  masterVolume: 0.8,
  engineVolume: 0.85,
  effectsVolume: 0.75,
  ambienceVolume: 0.65,
  sfxVolume: 0.7,
  colorBlind: 'off',
  assists: { abs: true, tcs: true, esc: true, steerAssist: true },
};

function sanitizeVolume(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0.001) return fallback;
  return Math.min(1, v);
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<GameSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...p,
        masterVolume: sanitizeVolume(p.masterVolume, DEFAULT_SETTINGS.masterVolume),
        engineVolume: sanitizeVolume(p.engineVolume, DEFAULT_SETTINGS.engineVolume),
        effectsVolume: sanitizeVolume(p.effectsVolume, DEFAULT_SETTINGS.effectsVolume),
        ambienceVolume: sanitizeVolume(p.ambienceVolume, DEFAULT_SETTINGS.ambienceVolume),
        sfxVolume: sanitizeVolume(p.sfxVolume, DEFAULT_SETTINGS.sfxVolume),
        assists: { ...DEFAULT_SETTINGS.assists, ...(p.assists ?? {}) },
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SETTINGS, assists: { ...DEFAULT_SETTINGS.assists } };
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function applyColorBlindClass(mode: ColorBlindMode): void {
  document.body.classList.remove('cb-deuteranopia', 'cb-protanopia', 'cb-tritanopia');
  if (mode !== 'off') document.body.classList.add(`cb-${mode}`);
}

export interface SettingsOverlayCallbacks {
  onChange: (settings: GameSettings) => void;
  onClose: () => void;
}

export class SettingsOverlay {
  private readonly root: HTMLDivElement;
  private readonly settings: GameSettings;
  private readonly callbacks: SettingsOverlayCallbacks;

  constructor(container: HTMLElement, initial: GameSettings, callbacks: SettingsOverlayCallbacks) {
    this.settings = initial;
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.style.cssText =
      'position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(9,13,22,0.68);z-index:50;padding:18px;';

    const card = document.createElement('div');
    card.className = 'sl-glass';
    card.style.cssText =
      'width:480px;max-width:94vw;max-height:88vh;overflow-y:auto;padding:22px;display:flex;flex-direction:column;gap:12px;color:#edf1f7;';

    card.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;"><span class="sl-display" style="font-size:26px;font-weight:700;color:var(--stage-accent);">SETTINGS</span></div>';

    // Units toggle
    card.appendChild(
      this.makeToggleRow('Units', this.settings.units === 'kmh' ? 'KM/H' : 'MPH', (btn) => {
        this.settings.units = this.settings.units === 'kmh' ? 'mph' : 'kmh';
        btn.textContent = this.settings.units === 'kmh' ? 'KM/H' : 'MPH';
        this.commit();
      })
    );

    // FOV slider
    card.appendChild(
      this.makeSliderRow('Base FOV', 50, 80, 1, this.settings.fovBase, (v) => {
        this.settings.fovBase = v;
        this.commit();
      }, (v) => `${v}°`)
    );

    // Camera shake slider
    card.appendChild(
      this.makeSliderRow('Camera Shake', 0, 100, 5, Math.round(this.settings.cameraShake * 100), (v) => {
        this.settings.cameraShake = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );

    // Volume sliders
    card.appendChild(
      this.makeSliderRow('Master Volume', 0, 100, 5, Math.round(this.settings.masterVolume * 100), (v) => {
        this.settings.masterVolume = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );
    card.appendChild(
      this.makeSliderRow('Engine Volume', 0, 100, 5, Math.round(this.settings.engineVolume * 100), (v) => {
        this.settings.engineVolume = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );
    card.appendChild(
      this.makeSliderRow('Effects Volume', 0, 100, 5, Math.round(this.settings.effectsVolume * 100), (v) => {
        this.settings.effectsVolume = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );
    card.appendChild(
      this.makeSliderRow('Ambience Volume', 0, 100, 5, Math.round(this.settings.ambienceVolume * 100), (v) => {
        this.settings.ambienceVolume = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );
    card.appendChild(
      this.makeSliderRow('UI Sound Vol', 0, 100, 5, Math.round(this.settings.sfxVolume * 100), (v) => {
        this.settings.sfxVolume = v / 100;
        this.commit();
      }, (v) => `${v}%`)
    );

    // Assists
    for (const key of ['abs', 'tcs', 'esc', 'steerAssist'] as (keyof DriverAssists)[]) {
      const label = key === 'steerAssist' ? 'Steering Assist' : key.toUpperCase();
      card.appendChild(
        this.makeToggleRow(label, this.settings.assists[key] ? 'ON' : 'OFF', (btn) => {
          this.settings.assists[key] = !this.settings.assists[key];
          btn.textContent = this.settings.assists[key] ? 'ON' : 'OFF';
          this.commit();
        })
      );
    }

    // Colour-blind mode
    const cbOrder: ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia'];
    card.appendChild(
      this.makeToggleRow('Colour-Blind Mode', this.settings.colorBlind.toUpperCase(), (btn) => {
        const next = cbOrder[(cbOrder.indexOf(this.settings.colorBlind) + 1) % cbOrder.length];
        this.settings.colorBlind = next;
        btn.textContent = next.toUpperCase();
        applyColorBlindClass(next);
        this.commit();
      })
    );

    // Controls hint reference
    const kb = document.createElement('div');
    kb.style.cssText = 'font-size:12px;color:var(--text-muted);padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);line-height:1.5;';
    kb.innerHTML = '<b>Controls:</b> WASD/Arrows Drive · Space Handbrake · Q/E Shift · T Manual/Auto · V Look Back · C Camera · G Garage · P Photo · F3 Debug · F6 Tuning · F7 Telemetry · F8 Audio · Esc Pause';
    card.appendChild(kb);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = 'DONE';
    closeBtn.style.cssText =
      'padding:10px 14px;border-radius:10px;border:none;background:var(--stage-accent);color:#10141c;font-weight:800;letter-spacing:0.14em;cursor:pointer;font-size:13px;';
    closeBtn.onclick = () => {
      this.setOpen(false);
      this.callbacks.onClose();
    };
    card.appendChild(closeBtn);

    this.root.appendChild(card);
    container.appendChild(this.root);
    applyColorBlindClass(this.settings.colorBlind);
  }

  public setOpen(open: boolean): void {
    this.root.style.display = open ? 'flex' : 'none';
  }

  private commit(): void {
    saveSettings(this.settings);
    this.callbacks.onChange(this.settings);
  }

  private makeToggleRow(label: string, initialText: string, onClick: (btn: HTMLButtonElement) => void): HTMLDivElement {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:13px;';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = initialText;
    btn.style.cssText =
      'min-width:110px;padding:6px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#edf1f7;font-weight:700;cursor:pointer;font-size:12px;';
    btn.onclick = () => onClick(btn);
    row.append(lbl, btn);
    return row;
  }

  private makeSliderRow(
    label: string,
    min: number,
    max: number,
    step: number,
    value: number,
    onChange: (v: number) => void,
    format: (v: number) => string
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-direction:column;gap:4px;font-size:13px;';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;';
    const lbl = document.createElement('span');
    lbl.textContent = label;
    const valEl = document.createElement('span');
    valEl.textContent = format(value);
    valEl.style.color = 'var(--stage-accent)';
    head.append(lbl, valEl);
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.style.cssText = 'width:100%;accent-color:var(--stage-accent);';
    input.oninput = () => {
      const v = Number(input.value);
      valEl.textContent = format(v);
      onChange(v);
    };
    row.append(head, input);
    return row;
  }

  public dispose(): void {
    this.root.remove();
  }
}
