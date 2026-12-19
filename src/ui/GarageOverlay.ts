import { CAR_SPECS, CarId } from '../vehicle/VehicleModel';
import { CAR_HANDLING_CONFIGS, SELECTABLE_CAR_IDS } from '../vehicle/carConfigs';

export interface GarageOverlayCallbacks {
  onSelectCar: (carId: CarId) => void;
  onSelectColor: (hex: number) => void;
  onClose: () => void;
}

/**
 * Full-height side-docked translucent dark-glass Garage turntable screen
 * showcasing the 3 selectable Passo Sera sports cars with stat bars,
 * drivetrain/mass/power specs, and paint swatches while the camera orbits.
 */
export class GarageOverlay {
  private readonly root: HTMLDivElement;
  private readonly carButtons = new Map<CarId, HTMLButtonElement>();
  private readonly swatchRow: HTMLDivElement;
  private readonly specMetaEl: HTMLDivElement;
  private readonly statBars: Record<'topSpeed' | 'acceleration' | 'handling' | 'braking', HTMLDivElement>;
  private readonly callbacks: GarageOverlayCallbacks;

  private open = false;
  private activeCarId: CarId = 'bmw_m4';
  private activeColorHex: number = CAR_SPECS.bmw_m4.defaultColor;

  constructor(container: HTMLElement, callbacks: GarageOverlayCallbacks) {
    this.callbacks = callbacks;

    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: fixed',
      'inset: 0',
      'display: none',
      'align-items: center',
      'justify-content: flex-start',
      'padding: 32px',
      'pointer-events: none',
      'z-index: 30',
    ].join(';');

    const panel = document.createElement('div');
    panel.style.cssText = [
      'width: 310px',
      'display: flex',
      'flex-direction: column',
      'gap: 14px',
      'padding: 20px',
      'border-radius: 14px',
      'background: rgba(10, 14, 22, 0.78)',
      'border: 1px solid rgba(255, 203, 140, 0.28)',
      'backdrop-filter: blur(14px)',
      'pointer-events: auto',
      'color: #edf1f7',
      'font-family: system-ui, -apple-system, sans-serif',
      'box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45)',
    ].join(';');

    const header = document.createElement('div');
    header.innerHTML =
      '<div style="font-size:10px;letter-spacing:0.2em;color:#ffcb8c;font-weight:700;">GARAGE SHOWROOM</div><div style="font-size:20px;font-weight:700;letter-spacing:0.04em;margin-top:2px;">SELECT CAR</div>';
    panel.appendChild(header);

    const list = document.createElement('div');
    list.style.cssText = 'display: flex; flex-direction: column; gap: 6px;';
    for (const id of SELECTABLE_CAR_IDS) {
      const spec = CAR_SPECS[id];
      const cfg = CAR_HANDLING_CONFIGS[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.cssText = [
        'display: flex',
        'flex-direction: column',
        'align-items: flex-start',
        'gap: 2px',
        'padding: 10px 12px',
        'border-radius: 10px',
        'border: 1px solid rgba(255,255,255,0.1)',
        'background: rgba(255,255,255,0.04)',
        'color: #edf1f7',
        'cursor: pointer',
        'text-align: left',
        'font-family: inherit',
      ].join(';');
      btn.innerHTML = `<span style="font-size:13px;font-weight:700;">${spec.brand} ${spec.name}</span><span style="font-size:10px;color:rgba(255,255,255,0.58);">${cfg.category} · ${cfg.powerHp} HP · ${cfg.drivetrain}</span>`;
      btn.addEventListener('click', () => {
        this.activeCarId = id;
        this.activeColorHex = spec.defaultColor;
        this.refresh();
        this.callbacks.onSelectCar(id);
        btn.blur();
      });
      this.carButtons.set(id, btn);
      list.appendChild(btn);
    }
    panel.appendChild(list);

    this.specMetaEl = document.createElement('div');
    this.specMetaEl.style.cssText =
      'font-size: 11px; color: rgba(255,255,255,0.72); display: flex; justify-content: space-between; padding-top: 4px; border-top: 1px solid rgba(255,255,255,0.09);';
    panel.appendChild(this.specMetaEl);

    const statsWrap = document.createElement('div');
    statsWrap.style.cssText = 'display: flex; flex-direction: column; gap: 7px;';
    const makeStat = (label: string): HTMLDivElement => {
      const row = document.createElement('div');
      row.style.cssText = 'display: flex; flex-direction: column; gap: 3px;';
      const lbl = document.createElement('span');
      lbl.textContent = label;
      lbl.style.cssText = 'font-size: 10px; letter-spacing: 0.1em; color: rgba(255,255,255,0.55); text-transform: uppercase;';
      const track = document.createElement('div');
      track.style.cssText = 'height: 5px; border-radius: 99px; background: rgba(255,255,255,0.1); overflow: hidden;';
      const fill = document.createElement('div');
      fill.style.cssText = 'height: 100%; border-radius: 99px; background: linear-gradient(90deg, #ffbe6b, #ff6c3d); width: 50%; transition: width 220ms ease;';
      track.appendChild(fill);
      row.append(lbl, track);
      statsWrap.appendChild(row);
      return fill;
    };
    this.statBars = {
      topSpeed: makeStat('Top Speed'),
      acceleration: makeStat('Acceleration'),
      handling: makeStat('Handling'),
      braking: makeStat('Braking'),
    };
    panel.appendChild(statsWrap);

    const paintLbl = document.createElement('div');
    paintLbl.textContent = 'PAINT';
    paintLbl.style.cssText = 'font-size: 10px; letter-spacing: 0.14em; color: rgba(255,255,255,0.52); font-weight: 600;';
    this.swatchRow = document.createElement('div');
    this.swatchRow.style.cssText = 'display: flex; gap: 8px; flex-wrap: wrap;';
    panel.append(paintLbl, this.swatchRow);

    const driveBtn = document.createElement('button');
    driveBtn.type = 'button';
    driveBtn.textContent = 'DRIVE [G]';
    driveBtn.style.cssText = [
      'margin-top: 4px',
      'padding: 10px 14px',
      'border-radius: 10px',
      'border: none',
      'background: linear-gradient(90deg, #ffbe6b, #ff8f4a)',
      'color: #10141c',
      'font-size: 12px',
      'font-weight: 800',
      'letter-spacing: 0.16em',
      'cursor: pointer',
    ].join(';');
    driveBtn.addEventListener('click', () => {
      this.setOpen(false);
      this.callbacks.onClose();
      driveBtn.blur();
    });
    panel.appendChild(driveBtn);

    this.root.appendChild(panel);
    container.appendChild(this.root);
    this.refresh();
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setOpen(open: boolean): void {
    this.open = open;
    this.root.style.display = open ? 'flex' : 'none';
  }

  public toggle(): boolean {
    this.setOpen(!this.open);
    return this.open;
  }

  public syncActiveCar(carId: CarId, colorHex: number): void {
    this.activeCarId = carId;
    this.activeColorHex = colorHex;
    this.refresh();
  }

  private refresh(): void {
    for (const [id, btn] of this.carButtons.entries()) {
      const sel = id === this.activeCarId;
      btn.style.background = sel ? 'rgba(255, 203, 140, 0.18)' : 'rgba(255,255,255,0.04)';
      btn.style.borderColor = sel ? 'rgba(255, 203, 140, 0.55)' : 'rgba(255,255,255,0.1)';
    }

    const cfg = CAR_HANDLING_CONFIGS[this.activeCarId];
    const spec = CAR_SPECS[this.activeCarId];
    this.specMetaEl.innerHTML = `<span>${cfg.powerHp} HP · ${cfg.drivetrain}</span><span>${cfg.massKg} kg</span>`;
    this.statBars.topSpeed.style.width = `${cfg.stats.topSpeed}%`;
    this.statBars.acceleration.style.width = `${cfg.stats.acceleration}%`;
    this.statBars.handling.style.width = `${cfg.stats.handling}%`;
    this.statBars.braking.style.width = `${cfg.stats.braking}%`;

    while (this.swatchRow.firstChild) this.swatchRow.removeChild(this.swatchRow.firstChild);
    for (const sw of spec.swatches) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.title = sw.name;
      const cssHex = `#${sw.hex.toString(16).padStart(6, '0')}`;
      dot.style.cssText = [
        'width: 22px',
        'height: 22px',
        'border-radius: 50%',
        `background: ${cssHex}`,
        sw.hex === this.activeColorHex
          ? 'border: 2px solid #ffcb8c; transform: scale(1.12)'
          : 'border: 1.5px solid rgba(255,255,255,0.35)',
        'cursor: pointer',
        'padding: 0',
      ].join(';');
      dot.addEventListener('click', () => {
        this.activeColorHex = sw.hex;
        this.refresh();
        this.callbacks.onSelectColor(sw.hex);
        dot.blur();
      });
      this.swatchRow.appendChild(dot);
    }
  }

  public dispose(): void {
    this.root.remove();
  }
}
