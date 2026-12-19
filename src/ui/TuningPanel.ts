import { applyTuningPreset, TuningPresetName, VEHICLE_TUNING } from '../vehicle/tuning';

/**
 * Live vehicle physics tuning panel (toggle with F6) mutating VEHICLE_TUNING
 * directly while driving so steering lock, tyre grip, downforce, and ESC can
 * be tuned without reloading.
 */
export class TuningPanel {
  private readonly root: HTMLDivElement;
  private visible = false;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'sl-glass';
    this.root.style.cssText =
      'position:fixed;left:24px;top:110px;display:none;flex-direction:column;gap:8px;padding:14px;width:270px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#edf1f7;z-index:60;max-height:74vh;overflow-y:auto;';

    const title = document.createElement('div');
    title.textContent = 'PHYSICS TUNING [F6]';
    title.style.cssText =
      'font-size:11px;font-weight:700;letter-spacing:0.14em;color:#ffcb8c;';
    this.root.appendChild(title);

    const presetRow = document.createElement('div');
    presetRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;';
    for (const name of ['comfort', 'sport', 'grip'] as TuningPresetName[]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = name.toUpperCase();
      b.style.cssText =
        'padding:4px;border-radius:6px;border:1px solid rgba(255,203,140,0.35);background:rgba(255,255,255,0.06);color:#edf1f7;font-size:10px;font-weight:700;cursor:pointer;';
      b.onclick = () => applyTuningPreset(name);
      presetRow.appendChild(b);
    }
    this.root.appendChild(presetRow);

    const addSlider = (
      label: string,
      min: number,
      max: number,
      step: number,
      initial: number,
      onInput: (v: number) => void,
      fmt: (v: number) => string
    ) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;justify-content:space-between;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      const val = document.createElement('span');
      val.textContent = fmt(initial);
      val.style.color = '#ffdfb3';
      head.append(lbl, val);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(initial);
      input.style.cssText = 'width:100%;accent-color:#ffcb8c;';
      input.oninput = () => {
        const num = Number(input.value);
        val.textContent = fmt(num);
        onInput(num);
      };
      wrap.append(head, input);
      this.root.appendChild(wrap);
    };

    addSlider('Lock @ 180 km/h', 1.5, 8.0, 0.1, VEHICLE_TUNING.highSpeedLockDeg, (v) => {
      VEHICLE_TUNING.highSpeedLockDeg = v;
    }, (v) => `${v.toFixed(1)}°`);

    addSlider('Turn-In Ramp', 0.12, 0.50, 0.01, VEHICLE_TUNING.turnInTimeSec, (v) => {
      VEHICLE_TUNING.turnInTimeSec = v;
    }, (v) => `${v.toFixed(2)}s`);

    addSlider('Front Grip Bias', 0.75, 1.15, 0.01, VEHICLE_TUNING.frontGripBias, (v) => {
      VEHICLE_TUNING.frontGripBias = v;
    }, (v) => v.toFixed(2));

    addSlider('Rear Grip Bias', 0.85, 1.30, 0.01, VEHICLE_TUNING.rearGripBias, (v) => {
      VEHICLE_TUNING.rearGripBias = v;
    }, (v) => v.toFixed(2));

    addSlider('Downforce Coeff', 0.0, 1.2, 0.02, VEHICLE_TUNING.downforceCoeff, (v) => {
      VEHICLE_TUNING.downforceCoeff = v;
    }, (v) => v.toFixed(2));

    addSlider('Yaw Damping', 1.0, 8.0, 0.1, VEHICLE_TUNING.yawDamping, (v) => {
      VEHICLE_TUNING.yawDamping = v;
    }, (v) => v.toFixed(1));

    addSlider('ESC Strength', 0.0, 2.0, 0.05, VEHICLE_TUNING.escStrength, (v) => {
      VEHICLE_TUNING.escStrength = v;
    }, (v) => v.toFixed(2));

    // Assists ON/OFF quick toggle
    const escRow = document.createElement('label');
    escRow.style.cssText = 'display:flex;align-items:center;gap:8px;cursor:pointer;padding-top:4px;border-top:1px solid rgba(255,255,255,0.12);';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = VEHICLE_TUNING.escEnabled;
    cb.onchange = () => {
      VEHICLE_TUNING.escEnabled = cb.checked;
    };
    const escSpan = document.createElement('span');
    escSpan.textContent = 'ESC Stability Assist';
    escRow.append(cb, escSpan);
    this.root.appendChild(escRow);

    container.appendChild(this.root);
  }

  public toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'flex' : 'none';
  }

  public dispose(): void {
    this.root.remove();
  }
}
